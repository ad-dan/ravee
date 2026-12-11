'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type RwaCategory,
} from '@ravee/shared';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  AlertTriangle,
  Loader2,
  ExternalLink,
  Clock,
  Zap,
  ShieldCheck,
  Share2,
  Trash2,
  Terminal,
  X,
} from 'lucide-react';
import {
  createDcaOrder,
  createSwapOrder,
  deleteCustomBasket,
  executeDcaOrder,
  executeSwapOrder,
  fetchBasketChart,
  fetchBasketDetail,
  fetchBasketNews,
  fetchBasketPredictions,
  fetchBasketTechnicals,
} from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatPercent,
  formatPrice,
  sanitizeDecimalInput,
} from '@/lib/format';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { LiquidityMeter } from './LiquidityMeter';
import { PredictionMarketCard } from './PredictionMarketCard';
import {
  ScrubbablePriceChart,
  type ChartRange,
  type ScrubPoint,
} from './ScrubbablePriceChart';
import { ChangePill, HardwareEmptyState, ModalDialog } from './ui/Primitives';
import { ShareBlinkModal } from './ShareBlinkModal';

type BasketMode = 'buy' | 'dca';

const RANGE_LABELS: Record<ChartRange, string> = {
  '1': 'today',
  '7': 'past week',
  '30': 'past month',
  '90': 'past 3 months',
};

const CATEGORY_COLORS: Record<RwaCategory, string> = {
  stocks: '#FF7A00',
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

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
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

export function BasketDetailView({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { publicKey, connected, signTransaction, signAllTransactions } = useWallet();
  const { openWalletModal, openCopilot } = useUI();

  const walletAddress = connected && publicKey ? publicKey.toBase58() : undefined;

  const [range, setRange] = useState<ChartRange>('7');
  const [scrubPoint, setScrubPoint] = useState<ScrubPoint | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileTradeOpen, setMobileTradeOpen] = useState(false);

  const [mode, setMode] = useState<BasketMode>('buy');
  const [amountInput, setAmountInput] = useState('500');
  const [dcaFreqIdx, setDcaFreqIdx] = useState(1); // Weekly
  const [dcaOrders, setDcaOrders] = useState(4);

  const [executing, setExecuting] = useState(false);
  const [legStatuses, setLegStatuses] = useState<LegExecutionStatus[]>([]);
  const [execError, setExecError] = useState<string | null>(null);

  const {
    data: basket,
    isLoading,
    isError,
    refetch: refetchBasket,
  } = useQuery({
    queryKey: ['ravee-basket-detail', id],
    queryFn: () => fetchBasketDetail(id),
    staleTime: 60_000,
  });

  const { data: chartData, isLoading: chartLoading } = useQuery({
    queryKey: ['ravee-basket-chart', id, range],
    queryFn: () =>
      fetchBasketChart(id, range, basket?.sparkline_7d),
    staleTime: 180_000,
  });

  const { data: technicals, isLoading: technicalsLoading } = useQuery({
    queryKey: ['ravee-basket-technicals', id],
    queryFn: () => fetchBasketTechnicals(id),
    staleTime: 600_000,
  });

  const { data: predictions = [], isLoading: predictionsLoading } = useQuery({
    queryKey: ['ravee-basket-predictions', id],
    queryFn: () => fetchBasketPredictions(id),
    staleTime: 600_000,
  });

  const { data: newsItems = [], isLoading: newsLoading } = useQuery({
    queryKey: ['ravee-basket-news', id],
    queryFn: () => fetchBasketNews(id),
    staleTime: 600_000,
  });

  const prices = chartData?.prices ?? [];

  const displayStats = useMemo(() => {
    const baseVal = prices.length > 0 ? prices[0][1] : 100;
    const latestVal =
      scrubPoint?.price ?? (prices.length > 0 ? prices[prices.length - 1][1] : 100);
    const deltaPct =
      prices.length >= 2 && baseVal > 0
        ? ((latestVal - baseVal) / baseVal) * 100
        : (basket?.change_7d ?? basket?.change_24h ?? 0);

    const timeLabel = scrubPoint
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(scrubPoint.timestamp))
      : RANGE_LABELS[range];

    return {
      indexValue: latestVal,
      deltaPct,
      timeLabel,
      isUp: deltaPct >= 0,
    };
  }, [prices, scrubPoint, basket?.change_7d, basket?.change_24h, range]);

  const liveSignals = useMemo(() => {
    if (!basket || !technicals) return null;

    let score = 0;
    if (technicals.trend_positive === true) score += 1;
    else if (technicals.trend_positive === false) score -= 1;

    const mom = technicals.return_30d ?? basket.change_7d ?? 0;
    if (mom > 2) score += 1;
    else if (mom < -2) score -= 1;

    if (technicals.range_52w_pct !== null) {
      if (technicals.range_52w_pct >= 65) score += 1;
      else if (technicals.range_52w_pct <= 35) score -= 1;
    }

    type VerdictTone = 'bullish' | 'bearish' | 'oversold' | 'neutral';
    let verdict = 'NEUTRAL';
    let tone: VerdictTone = 'neutral';

    if (technicals.rsi_14 !== null && technicals.rsi_14 <= 32) {
      verdict = 'OVERSOLD';
      tone = 'oversold';
    } else if (score >= 1) {
      verdict = 'BULLISH';
      tone = 'bullish';
    } else if (score <= -1) {
      verdict = 'BEARISH';
      tone = 'bearish';
    }

    const strength =
      tone === 'oversold' ? 4 : Math.max(1, Math.min(5, Math.abs(score) + 2));

    const chips: Array<{ label: string; tone: 'up' | 'down' | 'accent' | 'neutral' }> = [];

    if (technicals.trend_label) {
      chips.push({
        label: technicals.trend_label,
        tone: technicals.trend_positive ? 'up' : 'down',
      });
    }
    if (technicals.rsi_14 !== null) {
      chips.push({
        label: `RSI ${technicals.rsi_14.toFixed(1)}`,
        tone:
          technicals.rsi_14 <= 32
            ? 'up'
            : technicals.rsi_14 >= 68
              ? 'accent'
              : 'neutral',
      });
    }
    if (technicals.volatility_30d !== null && technicals.volatility_label) {
      chips.push({
        label: `${technicals.volatility_label} vol ${technicals.volatility_30d.toFixed(0)}%`,
        tone: technicals.volatility_label === 'Low' ? 'up' : 'neutral',
      });
    }

    return { verdict, tone, strength, chips: chips.slice(0, 3) };
  }, [basket, technicals]);

  const combinedVolume24h = useMemo(() => {
    if (!basket) return 0;
    return basket.legs.reduce((sum, l) => sum + (l.asset.volume_24h ?? 0), 0);
  }, [basket]);

  const { topDriverId, biggestDragId } = useMemo(() => {
    if (!basket || basket.legs.length < 2) {
      return { topDriverId: null as string | null, biggestDragId: null as string | null };
    }
    const scored = basket.legs
      .filter((l) => typeof l.asset.price_change_24h === 'number')
      .map((l) => ({
        id: l.coingecko_id,
        contrib: ((l.asset.price_change_24h ?? 0) * l.weight_pct) / 100,
      }))
      .sort((a, b) => b.contrib - a.contrib);

    if (scored.length < 2) return { topDriverId: null, biggestDragId: null };
    return {
      topDriverId: scored[0].contrib > 0 ? scored[0].id : null,
      biggestDragId: scored[scored.length - 1].contrib < 0 ? scored[scored.length - 1].id : null,
    };
  }, [basket]);

  const parsedAmount = Number(amountInput.replace(/[^0-9.]/g, ''));
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const activeFreq = DCA_FREQUENCIES[dcaFreqIdx] ?? DCA_FREQUENCIES[1];

  const legBreakdown = useMemo(() => {
    if (!basket) return [];
    return basket.legs.map((leg) => {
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
  }, [basket, validAmount, dcaOrders]);

  const dcaMinTotalRequired = useMemo(() => {
    if (!basket || basket.legs.length === 0) return MIN_DCA_PER_LEG_USDC;
    const minWeight = Math.min(...basket.legs.map((l) => l.weight_pct));
    if (minWeight <= 0) return MIN_DCA_PER_LEG_USDC * basket.legs.length;
    return Math.ceil((MIN_DCA_PER_LEG_USDC / minWeight) * 100);
  }, [basket]);

  const dcaBelowMin =
    mode === 'dca' &&
    validAmount > 0 &&
    legBreakdown.some((l) => l.allocUsd < MIN_DCA_PER_LEG_USDC);

  const handleSwitchMode = (next: BasketMode) => {
    setMode(next);
    setLegStatuses([]);
    setExecError(null);
    if (next === 'dca' && validAmount < dcaMinTotalRequired) {
      setAmountInput(String(Math.max(500, dcaMinTotalRequired)));
    }
  };

  const handleShare = () => {
    if (!basket) return;
    setShareOpen(true);
  };

  const handleDelete = async () => {
    if (!basket || basket.kind !== 'custom' || !walletAddress) return;
    await deleteCustomBasket(basket.id, walletAddress);
    await queryClient.invalidateQueries({ queryKey: ['ravee-baskets'] });
    router.push('/baskets');
  };

  const handleExecuteBasket = async () => {
    if (!basket) return;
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
                throw new Error(order.error ?? 'Not enough USDC or no route found');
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
                throw new Error(order.error ?? 'Could not set up recurring buy');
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

      const minLegUsd = Math.min(...legBreakdown.map((l) => l.allocUsd));
      if (minLegUsd < 0.5) {
        setExecError('Enter a slightly larger amount so each asset receives at least $0.50 USDC.');
        return;
      }

      if (builtLegs.length < legBreakdown.length) {
        setExecError(
          builtLegs.length === 0
            ? 'Could not prepare this basket. Check your USDC balance and try again.'
            : 'One or more assets could not be quoted. Cancelled so you do not get a partial basket.'
        );
        setLegStatuses((prev) =>
          prev.map((s) => (s.state === 'signing' ? { ...s, state: 'error', error: 'Cancelled' } : s))
        );
        return;
      }

      builtLegs.sort((a, b) => a.idx - b.idx);

      let signedTxs: VersionedTransaction[] = [];
      if (signAllTransactions) {
        signedTxs = await signAllTransactions(builtLegs.map((b) => b.tx));
      } else if (signTransaction) {
        for (const leg of builtLegs) {
          signedTxs.push(await signTransaction(leg.tx));
        }
      }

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
                error: res.error ?? "Swap didn't go through",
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
                error: res.error ?? "Auto-buy didn't go through",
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
      const msg =
        err instanceof Error && /reject|cancel/i.test(err.message)
          ? 'Cancelled in wallet.'
          : err instanceof Error
            ? err.message
            : 'Basket order cancelled.';
      setExecError(msg);
      setLegStatuses((prev) =>
        prev.map((s) =>
          s.state === 'signing' || s.state === 'quoting'
            ? { ...s, state: 'error', error: 'Cancelled' }
            : s
        )
      );
    } finally {
      setExecuting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="p-5 sm:p-8 space-y-6">
        <div className="h-7 w-44 ravee-skeleton" />
        <div className="h-14 w-72 ravee-skeleton" />
        <div className="h-[300px] w-full ravee-skeleton" />
      </div>
    );
  }

  if (isError || !basket) {
    return (
      <div className="px-6 py-20">
        <HardwareEmptyState
          variant={isError ? 'signal' : 'search'}
          title={isError ? 'Could not load basket' : 'Basket not found'}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              {isError && (
                <button
                  type="button"
                  onClick={() => void refetchBasket()}
                  className="te-btn-orange inline-flex items-center gap-2 px-5 py-3 text-[14px] font-bold cursor-pointer"
                >
                  Try again
                </button>
              )}
              <Link
                href="/baskets"
                className={`${
                  isError ? 'te-btn-outline' : 'te-btn-orange'
                } inline-flex items-center gap-2 px-5 py-3 text-[14px] font-bold`}
              >
                <ArrowLeft className="w-4 h-4" /> Back to baskets
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const isOwnerCustom =
    basket.kind === 'custom' && walletAddress && basket.wallet_address === walletAddress;

  const basketSummaryPrompt = `Review the "${basket.name}" basket (${basket.legs
    .map((l) => `${getCleanAssetDisplay(l.asset).displaySymbol} ${l.weight_pct.toFixed(0)}%`)
    .join(', ')}). How is its balance, liquidity, and recent performance?`;

  const renderTradeTicket = () => (
    <div>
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
                ? 'bg-[#FF7A00] text-[#060607]'
                : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Buy</span>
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
            <span>DCA</span>
          </button>
        </div>

        <span className="text-[12px] text-[#A1A7B3] tabular-nums">
          Jupiter
        </span>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        {/* Amount Input */}
        <div className="te-dashed-slot p-4">
          <div className="flex items-center justify-between text-[12px] text-[#7C8391] mb-1.5">
            <label htmlFor="basket-detail-amount-input">
              {mode === 'dca' ? 'Total (USDC)' : 'Amount (USDC)'}
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-pixel text-[26px] text-[#7C8391]">$</span>
            <input
              id="basket-detail-amount-input"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(sanitizeDecimalInput(e.target.value))}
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
                <span>Number of buys</span>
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

        {/* Order Split Preview */}
        <div className="border border-white/[0.11] bg-[#08090B] divide-y divide-white/[0.08]">
          <div className="px-3.5 py-2 flex items-center justify-between text-[11.5px] text-[#7C8391]">
            <span>Split</span>
            <span>{mode === 'dca' ? 'Each buy' : 'Est. shares'}</span>
          </div>
          {legBreakdown.map((leg) => {
            const clean = getCleanAssetDisplay(leg.asset);
            const status = legStatuses.find((s) => s.coingecko_id === leg.coingecko_id);
            return (
              <div
                key={leg.coingecko_id}
                className="px-3.5 py-2 flex items-center justify-between gap-2 text-[12.5px] tabular-nums"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-[#F5F5F7]">{clean.displaySymbol}</span>
                  <span className="text-[#7C8391] text-[11.5px]">
                    {leg.weight_pct.toFixed(0)}%
                  </span>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-semibold text-[#F5F5F7]">${leg.allocUsd.toFixed(2)}</div>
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
                        <span className="text-[#FF3B5C]" title={status.error}>
                          Failed
                        </span>
                      ) : (
                        <span className="text-[#FF7A00] inline-flex items-center gap-1 capitalize">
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
          <div className="px-3.5 py-2.5 border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 flex items-start gap-2 text-[12px] text-[#FF3B5C]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Min ${dcaMinTotalRequired.toLocaleString('en-US')} USDC (${MIN_DCA_PER_LEG_USDC}/asset).
            </span>
          </div>
        )}

        {execError && (
          <div className="px-3.5 py-2.5 border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 text-[12px] text-[#FF3B5C]">
            {execError}
          </div>
        )}

        <div className="flex items-center gap-2 text-[12px] text-[#7C8391]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#00DC82] shrink-0" />
          <span>0% fee · Via Jupiter</span>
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
              <span>Buying {basket.legs.length} assets...</span>
            </>
          ) : !connected ? (
            <span>Connect wallet to {mode === 'dca' ? 'start auto-buy' : 'buy basket'}</span>
          ) : mode === 'dca' ? (
            <>
              <span>Start Auto-Buy · ${validAmount.toLocaleString('en-US')}</span>
              <ArrowUpRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <span>Buy Basket · ${validAmount.toLocaleString('en-US')}</span>
              <ArrowUpRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full pb-20 lg:pb-0">
      {/* Top Breadcrumb Bar (Asset Page Parity) */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-4 sm:px-8 h-[56px] flex items-center justify-between gap-2">
        <Link
          href="/baskets"
          className="inline-flex items-center gap-1.5 sm:gap-2 text-[13.5px] text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors min-w-0 shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Baskets</span>
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              openCopilot({
                activeAssetId: basket.legs[0]?.coingecko_id,
                suggestedPrompts: [basketSummaryPrompt],
              })
            }
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#FF7A00]" />
            <span className="hidden sm:inline">Ask Ravee</span>
          </button>

          {isOwnerCustom && (
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-[#FF3B5C] border-[#FF3B5C]/35 hover:border-[#FF3B5C] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleShare}
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-[#A1A7B3]" />
            <span className="hidden sm:inline">Share</span>
          </button>
        </div>
      </div>

      {/* Main 12-Column Architectural Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left Column: Chart + Technicals + Composition */}
        <div className="lg:col-span-8 min-w-0 divide-y divide-white/[0.11]">
          {/* Composite Index Header + Multi-Timeframe Chart */}
          <div className="p-5 sm:p-8 bg-[#060607]">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 mb-7">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <span
                    className={`px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider border ${
                      basket.kind === 'custom'
                        ? 'border-[#00DC82]/40 bg-[#00DC82]/10 text-[#00DC82]'
                        : 'border-[#FF7A00]/40 bg-[#FF7A00]/10 text-[#FF7A00]'
                    }`}
                  >
                    {basket.kind === 'custom' ? 'Custom Basket' : 'Curated Basket'}
                  </span>
                  <span className="text-[12px] text-[#7C8391] tabular-nums">
                    {basket.legs.length} assets
                  </span>
                </div>

                <h1 className="font-pixel text-[26px] sm:text-[32px] font-bold tracking-[-0.02em] leading-[1.1] text-[#F5F5F7]">
                  {basket.name}
                </h1>
                {basket.description && (
                  <p className="text-[13.5px] text-[#A1A7B3] mt-1.5 max-w-[60ch] leading-relaxed">
                    {basket.description}
                  </p>
                )}
              </div>

              <div className="sm:text-right tabular-nums shrink-0">
                <div className="font-pixel text-[40px] sm:text-[52px] font-bold tracking-[-0.03em] leading-none text-[#F5F5F7]">
                  {displayStats.indexValue.toFixed(2)}
                </div>
                <div className="mt-2.5 flex sm:justify-end items-center gap-2 text-[14.5px]">
                  <span
                    className={`font-semibold inline-flex items-center gap-1 ${
                      displayStats.isUp ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                    }`}
                  >
                    <span aria-hidden="true" className="text-[9px]">
                      {displayStats.isUp ? '▲' : '▼'}
                    </span>
                    {formatPercent(displayStats.deltaPct)}
                  </span>
                  <span className="text-[#7C8391]">{displayStats.timeLabel}</span>
                </div>
              </div>
            </div>

            <ScrubbablePriceChart
              prices={prices}
              loading={chartLoading && prices.length < 2}
              range={range}
              onRangeChange={(r) => {
                setRange(r);
                setScrubPoint(null);
              }}
              onScrub={setScrubPoint}
              showRangeBar
            />
          </div>

          {/* Key Numbers & Technicals (Asset Page Parity) */}
          <section>
            <div className="px-5 sm:px-8 py-4 te-panel-header flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-4 flex-wrap">
                <h2 className="font-pixel text-[15px] font-bold text-[#F5F5F7]">
                  Key numbers &amp; technicals
                </h2>
                {liveSignals && (
                  <div className="inline-flex items-center gap-2.5 pl-4 border-l border-white/[0.14]">
                    <span
                      className={`font-pixel text-[13px] font-bold ${
                        liveSignals.tone === 'bullish'
                          ? 'text-[#00DC82]'
                          : liveSignals.tone === 'bearish'
                            ? 'text-[#FF3B5C]'
                            : liveSignals.tone === 'oversold'
                              ? 'text-[#FF7A00]'
                              : 'text-[#F5F5F7]'
                      }`}
                    >
                      {liveSignals.verdict}
                    </span>
                    <div className="inline-flex items-center gap-[3px]" aria-hidden="true">
                      {Array.from({ length: 5 }).map((_, i) => {
                        const active = i < liveSignals.strength;
                        const barColor =
                          liveSignals.tone === 'bullish'
                            ? 'bg-[#00DC82]'
                            : liveSignals.tone === 'bearish'
                              ? 'bg-[#FF3B5C]'
                              : liveSignals.tone === 'oversold'
                                ? 'bg-[#FF7A00]'
                                : 'bg-[#F5F5F7]';
                        return (
                          <span
                            key={i}
                            className={`w-[3px] h-[11px] ${
                              active ? barColor : 'bg-white/[0.14]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {liveSignals && liveSignals.chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {liveSignals.chips.map((chip) => {
                    const toneClasses =
                      chip.tone === 'up'
                        ? 'border-[#00DC82]/35 bg-[#00DC82]/10 text-[#00DC82]'
                        : chip.tone === 'down'
                          ? 'border-[#FF3B5C]/35 bg-[#FF3B5C]/10 text-[#FF3B5C]'
                          : chip.tone === 'accent'
                            ? 'border-[#FF7A00]/45 bg-[#FF7A00]/10 text-[#FF7A00]'
                            : 'border-white/[0.16] text-[#A1A7B3]';

                    return (
                      <span
                        key={chip.label}
                        className={`px-2.5 py-0.5 border text-[12px] font-semibold ${toneClasses}`}
                      >
                        {chip.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Row 1 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-white/[0.11]">
              <div className="p-5 sm:px-8">
                <div className="text-[12.5px] text-[#7C8391] mb-2">90D index range</div>
                {technicalsLoading ? (
                  <div className="h-6 w-28 ravee-skeleton" />
                ) : technicals?.low_52w != null && technicals?.high_52w != null ? (
                  <div>
                    <div className="flex items-center justify-between text-[13px] tabular-nums text-[#F5F5F7] font-semibold mb-2">
                      <span>{technicals.low_52w.toFixed(1)}</span>
                      <span>{technicals.high_52w.toFixed(1)}</span>
                    </div>
                    <div className="relative h-[4px] w-full bg-white/[0.12]">
                      {technicals.range_52w_pct !== null && (
                        <>
                          <div
                            className="h-full bg-[#F5F2EB]"
                            style={{ width: `${Math.min(100, Math.max(0, technicals.range_52w_pct))}%` }}
                          />
                          <span
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[6px] h-[12px] bg-[#FF7A00]"
                            style={{ left: `${Math.min(100, Math.max(0, technicals.range_52w_pct))}%` }}
                          />
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-2">Weighted RSI (14)</div>
                {technicalsLoading ? (
                  <div className="h-6 w-20 ravee-skeleton" />
                ) : technicals?.rsi_14 != null ? (
                  <div>
                    <div className="flex items-baseline gap-2 tabular-nums mb-2">
                      <span className="text-[18px] font-semibold text-[#F5F5F7]">
                        {technicals.rsi_14.toFixed(1)}
                      </span>
                      {technicals.rsi_signal && (
                        <span
                          className={`text-[12px] font-semibold ${
                            technicals.rsi_signal === 'Oversold'
                              ? 'text-[#00DC82]'
                              : technicals.rsi_signal === 'Overbought'
                                ? 'text-[#FF7A00]'
                                : 'text-[#A1A7B3]'
                          }`}
                        >
                          {technicals.rsi_signal}
                        </span>
                      )}
                    </div>
                    <div className="relative h-[4px] w-full bg-white/[0.12]">
                      <div
                        className="absolute inset-y-0 left-[30%] right-[30%] bg-white/[0.18]"
                        aria-hidden="true"
                      />
                      <span
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[5px] h-[10px] bg-[#FF7A00]"
                        style={{ left: `${Math.min(100, Math.max(0, technicals.rsi_14))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-2">Trend</div>
                {technicalsLoading ? (
                  <div className="h-6 w-24 ravee-skeleton" />
                ) : technicals?.trend_label ? (
                  <div
                    className={`text-[15px] font-semibold ${
                      technicals.trend_positive ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                    }`}
                  >
                    {technicals.trend_label}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-2">Volatility (30D)</div>
                {technicalsLoading ? (
                  <div className="h-6 w-20 ravee-skeleton" />
                ) : technicals?.volatility_30d != null ? (
                  <div className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-[18px] font-semibold text-[#F5F5F7]">
                      {technicals.volatility_30d.toFixed(0)}%
                    </span>
                    {technicals.volatility_label && (
                      <span
                        className={`text-[12px] font-semibold ${
                          technicals.volatility_label === 'High'
                            ? 'text-[#FF7A00]'
                            : technicals.volatility_label === 'Low'
                              ? 'text-[#00DC82]'
                              : 'text-[#A1A7B3]'
                        }`}
                      >
                        {technicals.volatility_label}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>
            </div>

            {/* Row 2 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-white/[0.11] divide-y sm:divide-y-0 divide-x divide-white/[0.11]">
              <div className="p-5 sm:px-8">
                <div className="text-[12.5px] text-[#7C8391] mb-1">1Y return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    technicals?.return_1y == null
                      ? 'text-[#7C8391]'
                      : technicals.return_1y >= 0
                        ? 'text-[#00DC82]'
                        : 'text-[#FF3B5C]'
                  }`}
                >
                  {technicalsLoading ? '…' : formatPercent(technicals?.return_1y)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-1">30D return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    technicals?.return_30d == null
                      ? 'text-[#7C8391]'
                      : technicals.return_30d >= 0
                        ? 'text-[#00DC82]'
                        : 'text-[#FF3B5C]'
                  }`}
                >
                  {technicalsLoading ? '…' : formatPercent(technicals?.return_30d)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-1">7D return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    (basket.change_7d ?? 0) >= 0 ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                  }`}
                >
                  {formatPercent(basket.change_7d)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-1">24h volume</div>
                <div className="text-[15px] font-semibold tabular-nums text-[#F5F5F7]">
                  {formatCompactUsd(combinedVolume24h)}
                </div>
              </div>
            </div>
          </section>

          {/* Basket Composition (ONLY shown on this individual basket page) */}
          <section aria-label="Basket composition">
            <div className="px-5 sm:px-8 py-4 te-panel-header flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-pixel text-[15px] font-bold text-[#F5F5F7]">
                  Inside this basket
                </h2>
              </div>

              <div className="flex items-center gap-3 flex-wrap text-[12px] tabular-nums">
                {basket.category_breakdown.map((seg) => (
                  <span
                    key={seg.category}
                    className="inline-flex items-center gap-1.5 text-[#A1A7B3]"
                  >
                    <span
                      className="w-2 h-2 shrink-0"
                      style={{ backgroundColor: CATEGORY_COLORS[seg.category] }}
                    />
                    <span>{CATEGORY_META[seg.category].label}</span>
                    <span className="text-[#F5F5F7] font-semibold">{seg.weight_pct}%</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Category Bar */}
            <div className="h-1.5 w-full flex overflow-hidden bg-white/[0.08]">
              {basket.category_breakdown.map((seg) => (
                <div
                  key={seg.category}
                  style={{
                    width: `${seg.weight_pct}%`,
                    backgroundColor: CATEGORY_COLORS[seg.category],
                  }}
                />
              ))}
            </div>

            {/* Constituents Table */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.11] bg-[#08090B] text-[12px] text-[#7C8391]">
                    <th className="py-3 px-5 sm:px-8 text-left font-medium">Asset</th>
                    <th className="py-3 px-3 text-right font-medium">Weight</th>
                    <th className="py-3 px-3 text-right font-medium">Price</th>
                    <th className="py-3 px-3 text-right font-medium">24h</th>
                    <th className="py-3 px-5 sm:px-8 text-right font-medium hidden sm:table-cell">
                      Liquidity
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {basket.legs.map((leg) => {
                    const clean = getCleanAssetDisplay(leg.asset);
                    const isTopDriver = topDriverId === leg.coingecko_id;
                    const isBiggestDrag = biggestDragId === leg.coingecko_id;

                    return (
                      <tr
                        key={leg.coingecko_id}
                        onClick={() => router.push(`/asset/${getAssetRouteSlug(leg.asset)}`)}
                        className="group hover:bg-[#0B0C0E] transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-5 sm:px-8">
                          <div className="flex items-center gap-3">
                            <AssetAvatar
                              src={leg.asset.image_url}
                              symbol={clean.displaySymbol}
                              name={clean.displayName}
                              size={32}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[14.5px] font-semibold text-[#F5F5F7] group-hover:text-[#FF7A00] transition-colors truncate">
                                  {clean.displayName}
                                </span>
                                {isTopDriver && (
                                  <span className="px-1.5 py-0.5 bg-[#00DC82]/12 border border-[#00DC82]/35 text-[#00DC82] text-[10.5px] font-semibold">
                                    Top driver
                                  </span>
                                )}
                                {isBiggestDrag && (
                                  <span className="px-1.5 py-0.5 bg-[#FF3B5C]/12 border border-[#FF3B5C]/35 text-[#FF3B5C] text-[10.5px] font-semibold">
                                    Biggest drag
                                  </span>
                                )}
                              </div>
                              <div className="text-[12px] text-[#7C8391] truncate">
                                {clean.displaySymbol} · {clean.providerShort}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums">
                          <span className="font-pixel text-[14px] font-bold text-[#FF7A00]">
                            {leg.weight_pct.toFixed(0)}%
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums text-[14px] font-semibold text-[#F5F5F7]">
                          {formatPrice(leg.asset.price_usd)}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <ChangePill value={leg.asset.price_change_24h} size="sm" />
                        </td>
                        <td className="py-3.5 px-5 sm:px-8 text-right hidden sm:table-cell">
                          <div className="inline-flex justify-end">
                            <LiquidityMeter liquidityUsd={leg.asset.dex_liquidity_usd} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right Column: Desktop Trade Ticket, Prediction Markets & Latest News */}
        <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/[0.11] bg-[#060607]">
          <div className="hidden lg:block border-b border-white/[0.11]">
            {renderTradeTicket()}
          </div>

          {/* Prediction Markets */}
          <div className="border-b border-white/[0.11]">
            <div className="px-5 sm:px-6 py-3.5 te-panel-header flex items-center justify-between">
              <h3 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                Prediction markets
              </h3>
              <span className="text-[12px] text-[#7C8391]">
                {predictions[0]?.match_type === 'macro' ? 'Macro' : 'Live'}
              </span>
            </div>

            {predictionsLoading ? (
              <div className="p-6 space-y-4">
                <div className="h-14 ravee-skeleton" />
                <div className="h-14 ravee-skeleton" />
              </div>
            ) : predictions.length === 0 ? (
              <div className="px-6 py-7 text-[13px] text-[#7C8391]">
                None live.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {predictions.map((pm) => (
                  <PredictionMarketCard key={pm.market_id} market={pm} />
                ))}
              </div>
            )}
          </div>

          {/* Latest News */}
          <div>
              <div className="px-5 sm:px-6 py-3.5 te-panel-header flex items-center justify-between">
                <h3 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                  Latest news
                </h3>
              </div>

              {newsLoading ? (
                <div className="p-6 space-y-4">
                  <div className="h-12 ravee-skeleton" />
                  <div className="h-12 ravee-skeleton" />
                </div>
              ) : newsItems.length === 0 ? (
                <div className="px-6 py-7 text-[13px] text-[#7C8391]">
                  No recent news.
                </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {newsItems.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block px-5 sm:px-6 py-4 hover:bg-[#0B0C0E] transition-colors group"
                  >
                    <div className="text-[14px] font-medium text-[#F5F5F7] group-hover:text-[#FF7A00] leading-snug transition-colors mb-2 line-clamp-3">
                      {item.title}
                    </div>
                    <div className="flex items-center justify-between text-[12px] text-[#7C8391]">
                      <span className="truncate max-w-[180px]">{item.source}</span>
                      <span className="inline-flex items-center gap-1 shrink-0 tabular-nums group-hover:text-[#F5F5F7] transition-colors">
                        {formatRelativeTime(item.published_at)}
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Sticky Trade Bar above Bottom Nav */}
      <div
        style={{ bottom: 'calc(54px + env(safe-area-inset-bottom, 0px))' }}
        className="lg:hidden fixed inset-x-0 z-30 bg-[#0B0C0E]/96 backdrop-blur-md border-t border-white/[0.14] px-4 py-2.5 flex items-center justify-between gap-3"
      >
        <div className="min-w-0 tabular-nums">
          <div className="text-[12px] text-[#7C8391] truncate">
            {basket.name} · {basket.legs.length} assets
          </div>
          <div className="flex items-center gap-2">
            <span className="font-pixel text-[17px] font-bold text-[#F5F5F7]">
              {displayStats.indexValue.toFixed(2)}
            </span>
            <span
              className={`text-[12px] font-semibold ${
                (basket.change_24h ?? 0) >= 0 ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
              }`}
            >
              {formatPercent(basket.change_24h)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMobileTradeOpen(true)}
          className="te-btn-orange min-h-[42px] px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <span>Invest</span>
          <ArrowUpRight className="w-4 h-4" />
        </button>
      </div>

      {/* Mobile Trade Sheet */}
      <ModalDialog
        open={mobileTradeOpen}
        onClose={() => setMobileTradeOpen(false)}
        ariaLabel={`Invest in ${basket.name}`}
        variant="sheet"
        maxWidthClass="max-w-[480px]"
      >
        <div className="w-full bg-[#060607] border border-white/[0.22] shadow-2xl overflow-hidden max-h-[88dvh] overflow-y-auto">
          <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.11] bg-[#08090B]">
            <span className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
              Invest in {basket.name}
            </span>
            <button
              type="button"
              onClick={() => setMobileTradeOpen(false)}
              aria-label="Close trade sheet"
              className="p-1.5 text-[#A1A7B3] hover:text-[#F5F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {renderTradeTicket()}
        </div>
      </ModalDialog>

      <ShareBlinkModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        target={{
          kind: 'basket',
          actionId: basket.slug || basket.id,
          pagePath: `/baskets/${encodeURIComponent(basket.slug || basket.id)}`,
          title: `Buy ${basket.name}`,
          subtitle: `${basket.legs
            .slice(0, 4)
            .map((l) => `${Math.round(l.weight_pct)}% ${l.asset?.symbol.toUpperCase() ?? ''}`)
            .join(' · ')}`,
          shareText: `Buy ${basket.name} (${basket.legs.length} assets) on Solana with USDC or SOL:`,
        }}
      />
    </div>
  );
}
