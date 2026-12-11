'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type EnrichedBasket,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import {
  Layers,
  Plus,
  Trash2,
  ArrowUpRight,
  Check,
  AlertTriangle,
  Loader2,
  ExternalLink,
  Search,
  X,
  Clock,
  Zap,
  ShieldCheck,
} from 'lucide-react';
import {
  createCustomBasket,
  createDcaOrder,
  createSwapOrder,
  deleteCustomBasket,
  executeDcaOrder,
  executeSwapOrder,
  fetchAssets,
  fetchBaskets,
} from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatPrice,
} from '@/lib/format';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';
import { ChangePill, HardwareEmptyState, ModalDialog } from './ui/Primitives';

type BasketMode = 'buy' | 'dca';
type BasketFilter = 'all' | 'curated' | 'custom';

const CATEGORY_COLORS: Record<RwaCategory, string> = {
  stocks: '#FF4F00',
  etfs: '#F5F2EB',
  treasuries: '#00DC82',
  commodities: '#F5B800',
};

const BUY_PRESETS = ['100', '250', '500', '1000'];
const DCA_PRESETS = ['500', '1000', '2000', '5000'];

const DCA_FREQUENCIES = [
  { id: 'daily', label: 'Daily', seconds: 86_400, unit: 'day' },
  { id: 'weekly', label: 'Weekly', seconds: 604_800, unit: 'wk' },
  { id: 'monthly', label: 'Monthly', seconds: 2_592_000, unit: 'mo' },
] as const;

const DCA_ORDER_COUNTS = [2, 4, 8, 12];
const MIN_DCA_PER_LEG_USDC = 100;

interface LegExecutionStatus {
  coingecko_id: string;
  symbol: string;
  allocationUsd: number;
  state: 'pending' | 'quoting' | 'signing' | 'submitting' | 'confirmed' | 'error';
  signature?: string | null;
  error?: string;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

export function BasketsView() {
  const queryClient = useQueryClient();
  const { publicKey, connected, signTransaction, signAllTransactions } = useWallet();
  const { openWalletModal } = useUI();

  const walletAddress = connected && publicKey ? publicKey.toBase58() : undefined;

  const [filter, setFilter] = useState<BasketFilter>('all');
  const [selectedBasketId, setSelectedBasketId] = useState<string | null>(null);
  const [mode, setMode] = useState<BasketMode>('buy');
  const [amountInput, setAmountInput] = useState('500');
  const [dcaFreqIdx, setDcaFreqIdx] = useState(1); // Weekly
  const [dcaOrders, setDcaOrders] = useState(4);

  // Execution state
  const [executing, setExecuting] = useState(false);
  const [legStatuses, setLegStatuses] = useState<LegExecutionStatus[]>([]);
  const [execError, setExecError] = useState<string | null>(null);

  // Builder modal state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderName, setBuilderName] = useState('');
  const [builderDesc, setBuilderDesc] = useState('');
  const [builderSearch, setBuilderSearch] = useState('');
  const [builderLegs, setBuilderLegs] = useState<Array<{ asset: RwaAsset; weight: number }>>([]);
  const [builderSaving, setBuilderSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const { data: baskets = [], isLoading: basketsLoading } = useQuery({
    queryKey: ['ravee-baskets', walletAddress ?? 'anon'],
    queryFn: () => fetchBaskets(walletAddress),
    staleTime: 60_000,
  });

  const { data: allAssets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 60_000,
    enabled: builderOpen,
  });

  const filteredBaskets = useMemo(() => {
    if (filter === 'all') return baskets;
    return baskets.filter((b) => b.kind === filter);
  }, [baskets, filter]);

  const activeBasket: EnrichedBasket | null = useMemo(() => {
    if (filteredBaskets.length === 0) return baskets[0] ?? null;
    if (selectedBasketId) {
      const found = baskets.find((b) => b.id === selectedBasketId || b.slug === selectedBasketId);
      if (found) return found;
    }
    return filteredBaskets[0] ?? null;
  }, [baskets, filteredBaskets, selectedBasketId]);

  const parsedAmount = Number(amountInput.replace(/[^0-9.]/g, ''));
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  const activeFreq = DCA_FREQUENCIES[dcaFreqIdx] ?? DCA_FREQUENCIES[1];

  const legBreakdown = useMemo(() => {
    if (!activeBasket) return [];
    return activeBasket.legs.map((leg) => {
      const allocUsd = (validAmount * leg.weight_pct) / 100;
      const estShares =
        leg.asset.price_usd && leg.asset.price_usd > 0 ? allocUsd / leg.asset.price_usd : 0;
      return {
        ...leg,
        allocUsd,
        estShares,
        perOrderUsd: dcaOrders > 0 ? allocUsd / dcaOrders : 0,
      };
    });
  }, [activeBasket, validAmount, dcaOrders]);

  const dcaMinTotalRequired = useMemo(() => {
    if (!activeBasket || activeBasket.legs.length === 0) return MIN_DCA_PER_LEG_USDC;
    const minWeight = Math.min(...activeBasket.legs.map((l) => l.weight_pct));
    if (minWeight <= 0) return MIN_DCA_PER_LEG_USDC * activeBasket.legs.length;
    return Math.ceil((MIN_DCA_PER_LEG_USDC / minWeight) * 100);
  }, [activeBasket]);

  const dcaBelowMin =
    mode === 'dca' &&
    validAmount > 0 &&
    legBreakdown.some((l) => l.allocUsd < MIN_DCA_PER_LEG_USDC);

  const handleSelectBasket = (b: EnrichedBasket) => {
    setSelectedBasketId(b.id);
    setLegStatuses([]);
    setExecError(null);
  };

  const handleSwitchMode = (next: BasketMode) => {
    setMode(next);
    setLegStatuses([]);
    setExecError(null);
    if (next === 'dca' && validAmount < dcaMinTotalRequired) {
      setAmountInput(String(Math.max(500, dcaMinTotalRequired)));
    }
  };

  const handleExecuteBasket = async () => {
    if (!activeBasket) return;
    if (!connected || !publicKey || (!signAllTransactions && !signTransaction)) {
      openWalletModal();
      return;
    }
    if (validAmount <= 0 || dcaBelowMin) return;

    const owner = publicKey.toBase58();
    setExecuting(true);
    setExecError(null);

    const initialStatuses: LegExecutionStatus[] = legBreakdown.map((l) => ({
      coingecko_id: l.coingecko_id,
      symbol: getCleanAssetDisplay(l.asset).rawSymbol,
      allocationUsd: l.allocUsd,
      state: 'quoting',
    }));
    setLegStatuses(initialStatuses);

    const updateLeg = (idx: number, patch: Partial<LegExecutionStatus>) => {
      setLegStatuses((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
      );
    };

    try {
      // 1. Build all unsigned transactions in parallel
      interface BuiltLeg {
        idx: number;
        tx: VersionedTransaction;
        requestId: string;
        lastValidBlockHeight?: string | number | null;
      }

      const builtLegs: BuiltLeg[] = [];

      await Promise.all(
        legBreakdown.map(async (leg, idx) => {
          try {
            if (mode === 'buy') {
              const order = await createSwapOrder({
                side: 'buy',
                assetMint: leg.asset.solana_mint,
                amountUi: Number(leg.allocUsd.toFixed(2)),
                taker: owner,
              });
              if (!order.transaction || !order.requestId) {
                throw new Error(order.error ?? 'Insufficient USDC or route unavailable');
              }
              builtLegs.push({
                idx,
                tx: VersionedTransaction.deserialize(base64ToBytes(order.transaction)),
                requestId: order.requestId,
                lastValidBlockHeight: order.lastValidBlockHeight,
              });
              updateLeg(idx, { state: 'signing' });
            } else {
              const order = await createDcaOrder({
                user: owner,
                assetMint: leg.asset.solana_mint,
                totalUsdcUi: Number(leg.allocUsd.toFixed(2)),
                numberOfOrders: dcaOrders,
                intervalSeconds: activeFreq.seconds,
              });
              if (!order.transaction || !order.requestId) {
                throw new Error(order.error ?? 'Unable to build recurring order');
              }
              builtLegs.push({
                idx,
                tx: VersionedTransaction.deserialize(base64ToBytes(order.transaction)),
                requestId: order.requestId,
              });
              updateLeg(idx, { state: 'signing' });
            }
          } catch (err) {
            updateLeg(idx, {
              state: 'error',
              error: err instanceof Error ? err.message : 'Quote failed',
            });
          }
        })
      );

      if (builtLegs.length === 0) {
        setExecError(
          'Could not prepare any basket legs. Check your wallet USDC balance and try again.'
        );
        return;
      }

      // Sort by original leg order for predictable wallet review
      builtLegs.sort((a, b) => a.idx - b.idx);

      // 2. Sign all legs in a single batch prompt if supported, otherwise sequentially
      let signedTxs: VersionedTransaction[] = [];
      if (signAllTransactions) {
        signedTxs = await signAllTransactions(builtLegs.map((b) => b.tx));
      } else if (signTransaction) {
        for (const leg of builtLegs) {
          signedTxs.push(await signTransaction(leg.tx));
        }
      }

      // 3. Submit signed transactions sequentially to avoid RPC/nonce collisions
      for (let i = 0; i < builtLegs.length; i++) {
        const leg = builtLegs[i];
        const signed = signedTxs[i];
        if (!signed) continue;

        updateLeg(leg.idx, { state: 'submitting' });
        try {
          const signedBase64 = bytesToBase64(signed.serialize());
          if (mode === 'buy') {
            const res = await executeSwapOrder({
              signedTransaction: signedBase64,
              requestId: leg.requestId,
              lastValidBlockHeight: leg.lastValidBlockHeight,
            });
            if (res.status === 'Success' && res.signature) {
              updateLeg(leg.idx, { state: 'confirmed', signature: res.signature });
            } else {
              updateLeg(leg.idx, {
                state: 'error',
                error: res.error ?? 'Swap failed to land',
              });
            }
          } else {
            const res = await executeDcaOrder({
              signedTransaction: signedBase64,
              requestId: leg.requestId,
            });
            if (res.status === 'Success' && res.signature) {
              updateLeg(leg.idx, { state: 'confirmed', signature: res.signature });
            } else {
              updateLeg(leg.idx, {
                state: 'error',
                error: res.error ?? 'DCA failed to land',
              });
            }
          }
        } catch (err) {
          updateLeg(leg.idx, {
            state: 'error',
            error: err instanceof Error ? err.message : 'Execution failed',
          });
        }
      }

      if (mode === 'dca') {
        void queryClient.invalidateQueries({ queryKey: ['ravee-dca-orders', owner] });
      }
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Basket execution cancelled or failed.');
    } finally {
      setExecuting(false);
    }
  };

  // Builder helpers
  const builderWeightSum = useMemo(
    () => builderLegs.reduce((sum, l) => sum + l.weight, 0),
    [builderLegs]
  );

  const builderCandidates = useMemo(() => {
    const selectedIds = new Set(builderLegs.map((l) => l.asset.coingecko_id));
    const q = builderSearch.trim().toLowerCase();
    return allAssets
      .filter((a) => {
        if (selectedIds.has(a.coingecko_id)) return false;
        if (!a.price_usd || a.price_usd <= 0) return false;
        if (!q) return true;
        return (
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          (a.underlying_ticker?.toLowerCase().includes(q) ?? false) ||
          a.issuer.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
      .slice(0, 24);
  }, [allAssets, builderLegs, builderSearch]);

  const addBuilderAsset = (asset: RwaAsset) => {
    if (builderLegs.length >= 8) return;
    setBuilderLegs((prev) => {
      const next = [...prev, { asset, weight: 0 }];
      const equal = Math.floor(100 / next.length);
      const rem = 100 - equal * next.length;
      return next.map((item, idx) => ({
        ...item,
        weight: equal + (idx === 0 ? rem : 0),
      }));
    });
  };

  const removeBuilderAsset = (coingeckoId: string) => {
    setBuilderLegs((prev) => prev.filter((l) => l.asset.coingecko_id !== coingeckoId));
  };

  const equalWeightBuilder = () => {
    setBuilderLegs((prev) => {
      if (prev.length === 0) return prev;
      const equal = Math.floor(100 / prev.length);
      const rem = 100 - equal * prev.length;
      return prev.map((item, idx) => ({
        ...item,
        weight: equal + (idx === 0 ? rem : 0),
      }));
    });
  };

  const handleSaveBasket = async () => {
    if (!connected || !publicKey) {
      openWalletModal();
      return;
    }
    if (!builderName.trim()) {
      setBuilderError('Give your basket a name.');
      return;
    }
    if (builderLegs.length < 2) {
      setBuilderError('Select at least 2 RWA assets.');
      return;
    }
    if (Math.abs(builderWeightSum - 100) > 0.5) {
      setBuilderError(`Weights must total 100% (currently ${builderWeightSum}%).`);
      return;
    }

    setBuilderSaving(true);
    setBuilderError(null);
    try {
      const created = await createCustomBasket({
        wallet_address: publicKey.toBase58(),
        name: builderName.trim(),
        description: builderDesc.trim(),
        legs: builderLegs.map((l) => ({
          coingecko_id: l.asset.coingecko_id,
          weight_pct: l.weight,
        })),
      });
      await queryClient.invalidateQueries({
        queryKey: ['ravee-baskets', publicKey.toBase58()],
      });
      setSelectedBasketId(created.id);
      setBuilderOpen(false);
      setBuilderName('');
      setBuilderDesc('');
      setBuilderLegs([]);
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'Failed to save basket.');
    } finally {
      setBuilderSaving(false);
    }
  };

  const handleDeleteBasket = async (basket: EnrichedBasket) => {
    if (!walletAddress || basket.kind !== 'custom') return;
    await deleteCustomBasket(basket.id, walletAddress);
    await queryClient.invalidateQueries({ queryKey: ['ravee-baskets', walletAddress] });
    if (selectedBasketId === basket.id) {
      setSelectedBasketId(null);
    }
  };

  return (
    <div className="w-full pb-20 lg:pb-8">
      {/* Top Header Strip */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-5 sm:px-8 py-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#FF4F00] mb-1.5">
            <Layers className="w-3.5 h-3.5" />
            <span>Solana RWA Baskets</span>
          </div>
          <h1 className="font-pixel text-[26px] sm:text-[34px] font-bold tracking-[-0.02em] leading-none text-[#F5F5F7]">
            Multi-Asset Baskets
          </h1>
          <p className="text-[13.5px] text-[#A1A7B3] mt-2 max-w-[60ch]">
            Invest in curated real-world themes or build your own weighted RWA basket. Self-custodial SPL tokens settled in one batch via Jupiter.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex border border-white/[0.14] divide-x divide-white/[0.14]">
            {(['all', 'curated', 'custom'] as BasketFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-2 text-[12.5px] font-semibold capitalize cursor-pointer transition-colors ${
                  filter === tab
                    ? 'bg-[#F5F2EB] text-[#060607]'
                    : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                {tab === 'custom' ? 'My Baskets' : tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!connected) {
                openWalletModal();
                return;
              }
              setBuilderError(null);
              setBuilderOpen(true);
            }}
            className="te-btn-orange px-4 py-2 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Basket</span>
          </button>
        </div>
      </div>

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Basket Cards Grid */}
        <div className="lg:col-span-7 xl:col-span-8 border-b lg:border-b-0 lg:border-r border-white/[0.11] divide-y divide-white/[0.11]">
          {basketsLoading ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-36 ravee-skeleton" />
              ))}
            </div>
          ) : filteredBaskets.length === 0 ? (
            <HardwareEmptyState
              variant="watchlist"
              title={filter === 'custom' ? 'No custom baskets yet' : 'No baskets available'}
              description={
                filter === 'custom'
                  ? 'Build a custom weighted basket of tokenized stocks, ETFs, treasuries, and gold.'
                  : 'Waiting for live Solana RWA market data to load.'
              }
              action={
                <button
                  type="button"
                  onClick={() => {
                    if (!connected) openWalletModal();
                    else setBuilderOpen(true);
                  }}
                  className="te-btn-orange px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Create custom basket
                </button>
              }
            />
          ) : (
            filteredBaskets.map((basket) => {
              const selected = activeBasket?.id === basket.id;

              return (
                <div
                  key={basket.id}
                  onClick={() => handleSelectBasket(basket)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectBasket(basket);
                    }
                  }}
                  className={`relative p-5 sm:p-6 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#111317]'
                      : 'bg-[#060607] hover:bg-[#0B0C0E]'
                  }`}
                >
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-[3px] bg-[#FF4F00]"
                    />
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span
                          className={`px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider border ${
                            basket.kind === 'custom'
                              ? 'border-[#00DC82]/40 bg-[#00DC82]/10 text-[#00DC82]'
                              : 'border-[#FF4F00]/40 bg-[#FF4F00]/10 text-[#FF4F00]'
                          }`}
                        >
                          {basket.kind === 'custom' ? 'Custom' : 'Curated'}
                        </span>
                        <span className="text-[12px] text-[#7C8391] tabular-nums">
                          {basket.legs.length} assets · Min pool {formatCompactUsd(basket.min_liquidity_usd)}
                        </span>
                      </div>

                      <h2 className="font-pixel text-[20px] font-bold text-[#F5F5F7] leading-tight">
                        {basket.name}
                      </h2>
                      <p className="text-[13px] text-[#A1A7B3] mt-1 leading-relaxed">
                        {basket.description}
                      </p>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-2">
                        <ChangePill value={basket.change_24h} />
                        {basket.kind === 'custom' && walletAddress && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteBasket(basket);
                            }}
                            title="Delete custom basket"
                            aria-label={`Delete ${basket.name}`}
                            className="p-1.5 text-[#7C8391] hover:text-[#FF453A] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      {basket.sparkline_7d.length >= 2 && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-[#7C8391] tabular-nums">7D</span>
                          <Sparkline
                            data={basket.sparkline_7d}
                            positive={(basket.change_7d ?? basket.change_24h ?? 0) >= 0}
                            width={84}
                            height={24}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Category Allocation Bar */}
                  <div className="mt-4 h-1.5 w-full flex overflow-hidden bg-white/[0.08]">
                    {basket.category_breakdown.map((seg) => (
                      <div
                        key={seg.category}
                        style={{
                          width: `${seg.weight_pct}%`,
                          backgroundColor: CATEGORY_COLORS[seg.category],
                        }}
                        title={`${CATEGORY_META[seg.category].label}: ${seg.weight_pct}%`}
                      />
                    ))}
                  </div>

                  {/* Constituent Pills */}
                  <div className="mt-3.5 flex items-center gap-2 flex-wrap">
                    {basket.legs.map((leg) => {
                      const clean = getCleanAssetDisplay(leg.asset);
                      return (
                        <span
                          key={leg.coingecko_id}
                          className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#08090B] border border-white/[0.1] text-[12px] tabular-nums"
                        >
                          <AssetAvatar
                            src={leg.asset.image_url}
                            symbol={clean.displaySymbol}
                            name={clean.displayName}
                            size={16}
                          />
                          <span className="font-semibold text-[#F5F5F7]">
                            {clean.displaySymbol}
                          </span>
                          <span className="text-[#7C8391]">{leg.weight_pct.toFixed(0)}%</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Sticky Basket Execution Panel */}
        <div className="lg:col-span-5 xl:col-span-4 bg-[#060607]">
          <div className="lg:sticky lg:top-0">
            {activeBasket ? (
              <div>
                {/* Mode Header */}
                <div className="px-5 py-4 bg-[#0B0C0E] border-b border-white/[0.11] flex items-center justify-between gap-3">
                  <div
                    role="group"
                    aria-label="Basket investment mode"
                    className="inline-flex border border-white/[0.18] divide-x divide-white/[0.18]"
                  >
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('buy')}
                      className={`px-3.5 py-1.5 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        mode === 'buy'
                          ? 'bg-[#FF4F00] text-[#060607]'
                          : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>One-Click Buy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('dca')}
                      className={`px-3.5 py-1.5 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        mode === 'dca'
                          ? 'bg-[#00DC82] text-[#060607]'
                          : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>DCA Basket</span>
                    </button>
                  </div>
                </div>

                <div className="p-5 sm:p-6 space-y-4">
                  <div>
                    <div className="text-[11.5px] uppercase tracking-wider text-[#7C8391]">
                      Selected basket
                    </div>
                    <div className="font-pixel text-[20px] font-bold text-[#F5F5F7] mt-0.5">
                      {activeBasket.name}
                    </div>
                  </div>

                  {/* Amount Input */}
                  <div className="te-dashed-slot p-4">
                    <div className="flex items-center justify-between text-[12px] text-[#7C8391] mb-1.5">
                      <label htmlFor="basket-amount-input">
                        {mode === 'dca' ? 'Total DCA deposit (USDC)' : 'Total invest amount (USDC)'}
                      </label>
                      <span className="tabular-nums text-[#A1A7B3]">
                        {activeBasket.legs.length} legs
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="font-pixel text-[26px] text-[#7C8391]">$</span>
                      <input
                        id="basket-amount-input"
                        type="text"
                        inputMode="decimal"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9.]/g, ''))}
                        placeholder="0"
                        className="w-full bg-transparent font-pixel text-[32px] font-bold text-[#F5F5F7] focus:outline-none"
                      />
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex items-center gap-1.5 flex-wrap">
                      {(mode === 'dca' ? DCA_PRESETS : BUY_PRESETS).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAmountInput(preset)}
                          className={`px-2.5 py-1 text-[12px] font-semibold tabular-nums border transition-colors cursor-pointer ${
                            amountInput === preset
                              ? 'bg-[#F5F2EB] text-[#060607] border-[#F5F2EB]'
                              : 'bg-[#0B0C0E] text-[#A1A7B3] border-white/[0.14] hover:border-white/35 hover:text-[#F5F5F7]'
                          }`}
                        >
                          ${preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* DCA Schedule Controls */}
                  {mode === 'dca' && (
                    <div className="p-3.5 bg-[#08090B] border border-white/[0.11] space-y-3">
                      <div>
                        <div className="text-[11.5px] text-[#7C8391] mb-1.5">Frequency</div>
                        <div className="grid grid-cols-3 border border-white/[0.14] divide-x divide-white/[0.14]">
                          {DCA_FREQUENCIES.map((freq, idx) => (
                            <button
                              key={freq.id}
                              type="button"
                              onClick={() => setDcaFreqIdx(idx)}
                              className={`py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                                dcaFreqIdx === idx
                                  ? 'bg-[#F5F2EB] text-[#060607]'
                                  : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                              }`}
                            >
                              {freq.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11.5px] text-[#7C8391] mb-1.5">
                          <span>Orders per asset</span>
                          <span className="tabular-nums text-[#F5F5F7] font-semibold">
                            {dcaOrders} × {activeFreq.label.toLowerCase()}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 border border-white/[0.14] divide-x divide-white/[0.14]">
                          {DCA_ORDER_COUNTS.map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => setDcaOrders(cnt)}
                              className={`py-1.5 text-[12px] font-semibold tabular-nums cursor-pointer transition-colors ${
                                dcaOrders === cnt
                                  ? 'bg-[#00DC82] text-[#060607]'
                                  : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                              }`}
                            >
                              {cnt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Per-Leg Breakdown */}
                  <div className="border border-white/[0.11] bg-[#08090B] divide-y divide-white/[0.08]">
                    <div className="px-3.5 py-2.5 flex items-center justify-between text-[11.5px] text-[#7C8391]">
                      <span>Allocation breakdown</span>
                      <span>
                        {mode === 'dca' ? 'Total / Per cycle' : 'Est. shares'}
                      </span>
                    </div>
                    {legBreakdown.map((leg) => {
                      const clean = getCleanAssetDisplay(leg.asset);
                      const status = legStatuses.find(
                        (s) => s.coingecko_id === leg.coingecko_id
                      );
                      return (
                        <div
                          key={leg.coingecko_id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] tabular-nums"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <AssetAvatar
                              src={leg.asset.image_url}
                              symbol={clean.displaySymbol}
                              name={clean.displayName}
                              size={22}
                            />
                            <div className="min-w-0">
                              <Link
                                href={`/asset/${getAssetRouteSlug(leg.asset)}`}
                                className="font-semibold text-[#F5F5F7] hover:text-[#FF4F00] truncate block"
                              >
                                {clean.displaySymbol}{' '}
                                <span className="text-[#7C8391] font-normal">
                                  ({leg.weight_pct.toFixed(0)}%)
                                </span>
                              </Link>
                              <div className="text-[11px] text-[#7C8391] truncate">
                                {clean.providerShort}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-semibold text-[#F5F5F7]">
                              ${leg.allocUsd.toFixed(2)}
                            </div>
                            {status ? (
                              <div className="text-[11px]">
                                {status.state === 'confirmed' && status.signature ? (
                                  <a
                                    href={`https://solscan.io/tx/${status.signature}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#00DC82] inline-flex items-center gap-1 hover:underline"
                                  >
                                    <Check className="w-3 h-3" /> Confirmed
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                ) : status.state === 'error' ? (
                                  <span className="text-[#FF453A]" title={status.error}>
                                    Failed
                                  </span>
                                ) : (
                                  <span className="text-[#FF4F00] inline-flex items-center gap-1 capitalize">
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                    {status.state}...
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-[#7C8391]">
                                {mode === 'dca'
                                  ? `$${leg.perOrderUsd.toFixed(2)}/${activeFreq.unit}`
                                  : `~${leg.estShares.toFixed(leg.estShares >= 1 ? 3 : 5)} ${clean.rawSymbol}`}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {dcaBelowMin && (
                    <div className="px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 flex items-start gap-2 text-[12px] text-[#FF453A]">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Each DCA leg needs at least ${MIN_DCA_PER_LEG_USDC} USDC on Jupiter Recurring. Minimum total for this basket: ${dcaMinTotalRequired.toLocaleString('en-US')}.
                      </span>
                    </div>
                  )}

                  {execError && (
                    <div className="px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 text-[12px] text-[#FF453A]">
                      {execError}
                    </div>
                  )}

                  <div className="flex items-start gap-2 text-[12px] text-[#A1A7B3] leading-relaxed">
                    <ShieldCheck className="w-4 h-4 text-[#00DC82] shrink-0 mt-0.5" />
                    <span>
                      0% Ravee fee. Tokens land directly in your wallet via{' '}
                      {signAllTransactions ? 'single batch approval' : 'Jupiter on Solana'}.
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={executing || validAmount <= 0 || dcaBelowMin}
                    onClick={() => void handleExecuteBasket()}
                    className="te-btn-orange w-full min-h-[46px] py-3.5 px-5 text-[14.5px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {executing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Executing {activeBasket.legs.length} Legs...</span>
                      </>
                    ) : !connected ? (
                      <span>Connect Wallet to {mode === 'dca' ? 'DCA Basket' : 'Buy Basket'}</span>
                    ) : mode === 'dca' ? (
                      <>
                        <span>
                          Start Basket DCA · ${validAmount.toLocaleString('en-US')}
                        </span>
                        <ArrowUpRight className="w-4 h-4" />
                      </>
                    ) : (
                      <>
                        <span>
                          Buy Basket · ${validAmount.toLocaleString('en-US')}
                        </span>
                        <ArrowUpRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Custom Basket Builder Modal */}
      <ModalDialog
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        ariaLabel="Create custom RWA basket"
        maxWidthClass="max-w-[600px]"
      >
        <div className="w-full bg-[#060607] border border-white/[0.22] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
          <div className="px-5 py-4 bg-[#FF4F00] text-[#060607] flex items-center justify-between">
            <h2 className="font-pixel text-[15px] font-bold">Create Custom RWA Basket</h2>
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              aria-label="Close builder"
              className="p-1 hover:bg-black/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[#A1A7B3] mb-1">Basket name</label>
                <input
                  type="text"
                  maxLength={64}
                  value={builderName}
                  onChange={(e) => setBuilderName(e.target.value)}
                  placeholder="e.g. Tech & Gold Barbell"
                  className="w-full px-3 py-2 bg-[#0B0C0E] border border-white/[0.16] text-[13.5px] text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[#A1A7B3] mb-1">
                  Thesis (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={builderDesc}
                  onChange={(e) => setBuilderDesc(e.target.value)}
                  placeholder="e.g. 60% AI leaders + 40% gold"
                  className="w-full px-3 py-2 bg-[#0B0C0E] border border-white/[0.16] text-[13.5px] text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                />
              </div>
            </div>

            {/* Selected Legs */}
            <div className="border border-white/[0.12] bg-[#08090B]">
              <div className="px-3.5 py-2.5 border-b border-white/[0.1] flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#F5F5F7]">
                  Constituents ({builderLegs.length}/8)
                </span>
                <div className="flex items-center gap-3">
                  {builderLegs.length >= 2 && (
                    <button
                      type="button"
                      onClick={equalWeightBuilder}
                      className="text-[11.5px] font-semibold text-[#FF4F00] hover:underline cursor-pointer"
                    >
                      Equal weight
                    </button>
                  )}
                  <span
                    className={`text-[12px] font-bold tabular-nums ${
                      Math.abs(builderWeightSum - 100) <= 0.5
                        ? 'text-[#00DC82]'
                        : 'text-[#F5B800]'
                    }`}
                  >
                    Total: {builderWeightSum}%
                  </span>
                </div>
              </div>

              {builderLegs.length === 0 ? (
                <div className="px-4 py-6 text-center text-[12.5px] text-[#7C8391]">
                  Pick 2–8 Solana RWAs below to build your basket.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08]">
                  {builderLegs.map((leg, idx) => {
                    const clean = getCleanAssetDisplay(leg.asset);
                    return (
                      <div
                        key={leg.asset.coingecko_id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AssetAvatar
                            src={leg.asset.image_url}
                            symbol={clean.displaySymbol}
                            name={clean.displayName}
                            size={24}
                          />
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[#F5F5F7] truncate">
                              {clean.displayName}
                            </div>
                            <div className="text-[11px] text-[#7C8391]">
                              {clean.displaySymbol} · {clean.providerShort}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={leg.weight}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setBuilderLegs((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, weight: val } : item))
                              );
                            }}
                            className="w-16 px-2 py-1 bg-[#0B0C0E] border border-white/[0.16] text-right text-[13px] font-semibold tabular-nums text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                          />
                          <span className="text-[12px] text-[#7C8391]">%</span>
                          <button
                            type="button"
                            onClick={() => removeBuilderAsset(leg.asset.coingecko_id)}
                            aria-label={`Remove ${clean.displaySymbol}`}
                            className="p-1 text-[#7C8391] hover:text-[#FF453A] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Search & Add Assets */}
            <div>
              <div className="relative mb-2">
                <Search className="w-3.5 h-3.5 text-[#7C8391] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={builderSearch}
                  onChange={(e) => setBuilderSearch(e.target.value)}
                  placeholder="Search stocks, ETFs, treasuries, gold..."
                  className="w-full pl-8 pr-3 py-2 bg-[#0B0C0E] border border-white/[0.14] text-[13px] text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                />
              </div>

              <div className="max-h-48 overflow-y-auto border border-white/[0.1] divide-y divide-white/[0.06] bg-[#08090B]">
                {builderCandidates.map((asset) => {
                  const clean = getCleanAssetDisplay(asset);
                  return (
                    <button
                      key={asset.coingecko_id}
                      type="button"
                      disabled={builderLegs.length >= 8}
                      onClick={() => addBuilderAsset(asset)}
                      className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#111317] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AssetAvatar
                          src={asset.image_url}
                          symbol={clean.displaySymbol}
                          name={clean.displayName}
                          size={22}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-[#F5F5F7] truncate">
                            {clean.displayName}{' '}
                            <span className="text-[#7C8391] font-normal">
                              {clean.displaySymbol}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#7C8391] truncate">
                            {clean.providerShort} · Pool {formatCompactUsd(asset.dex_liquidity_usd)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-[12.5px] text-[#A1A7B3]">
                          {formatPrice(asset.price_usd)}
                        </span>
                        <Plus className="w-3.5 h-3.5 text-[#FF4F00]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {builderError && (
              <div className="px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 text-[12.5px] text-[#FF453A]">
                {builderError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="te-btn-outline px-4 py-2.5 text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={builderSaving || builderLegs.length < 2}
                onClick={() => void handleSaveBasket()}
                className="te-btn-orange px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
              >
                {builderSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Basket</span>
                )}
              </button>
            </div>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
