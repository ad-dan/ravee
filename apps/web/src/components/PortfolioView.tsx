'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type DcaOrder,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import {
  Wallet,
  Search,
  Star,
  X,
  ArrowUpRight,
  Terminal,
  Eye,
  Clock,
  Loader2,
} from 'lucide-react';
import {
  cancelDcaOrder,
  executeDcaOrder,
  fetchAssets,
  fetchDcaOrders,
} from '@/lib/api';
import {
  CATEGORY_META,
  formatNumber,
  formatPercent,
  formatPrice,
  shortAddress,
} from '@/lib/format';
import { useWatchlist } from '@/hooks/useWatchlist';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';
import { ScrubbablePriceChart, type ScrubPoint } from './ScrubbablePriceChart';
import { ChangePill, HardwareEmptyState } from './ui/Primitives';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

const CATEGORY_COLORS: Record<RwaCategory, string> = {
  stocks: '#FF4F00',
  etfs: '#F5F2EB',
  treasuries: '#00DC82',
  commodities: '#F5B800',
};

interface HoldingRow {
  asset: RwaAsset;
  balance: number;
  valueUsd: number;
}

async function fetchSolanaSplBalances(
  connection: ReturnType<typeof useConnection>['connection'],
  ownerAddress: string
): Promise<Map<string, number>> {
  const owner = new PublicKey(ownerAddress);
  const [legacyAccounts, token2022Accounts] = await Promise.all([
    connection
      .getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID })
      .catch(() => ({ value: [] })),
    connection
      .getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID })
      .catch(() => ({ value: [] })),
  ]);

  const balances = new Map<string, number>();
  for (const acc of [...legacyAccounts.value, ...token2022Accounts.value]) {
    const info = acc.account.data?.parsed?.info;
    const mint = info?.mint as string | undefined;
    const uiAmount = Number(info?.tokenAmount?.uiAmount ?? 0);
    if (mint && Number.isFinite(uiAmount) && uiAmount > 0) {
      balances.set(mint, (balances.get(mint) ?? 0) + uiAmount);
    }
  }
  return balances;
}

function formatDcaInterval(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.round(seconds / 86400)}d`;
  if (seconds < 2_592_000) return `${Math.round(seconds / 604800)}w`;
  return `${Math.round(seconds / 2_592_000)}mo`;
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

export function PortfolioView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { connection } = useConnection();
  const { publicKey, connected, signTransaction } = useWallet();
  const { openWalletModal, openCopilot, openCommandPalette } = useUI();
  const { ids: watchlistIds } = useWatchlist();

  const [watchInput, setWatchInput] = useState('');
  const [watchAddress, setWatchAddress] = useState<string | null>(null);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [sampleMode, setSampleMode] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<RwaCategory | 'all'>('all');
  const [sortBy, setSortBy] = useState<'value' | 'change'>('value');
  const [portfolioScrub, setPortfolioScrub] = useState<ScrubPoint | null>(null);
  const [cancellingOrderKey, setCancellingOrderKey] = useState<string | null>(null);
  const [dcaCancelError, setDcaCancelError] = useState<string | null>(null);

  const activeAddress = sampleMode
    ? null
    : watchAddress ?? (connected && publicKey ? publicKey.toBase58() : null);

  const { data: allAssets = [], isLoading: assetsLoading } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 60_000,
  });

  const {
    data: onchainBalances,
    isLoading: balancesLoading,
    isError: balancesError,
  } = useQuery({
    queryKey: ['ravee-spl-balances', activeAddress],
    queryFn: () => fetchSolanaSplBalances(connection, activeAddress!),
    enabled: Boolean(activeAddress),
    staleTime: 30_000,
    retry: 1,
  });

  const { data: activeDcaOrders = [], isLoading: dcaLoading } = useQuery<DcaOrder[]>({
    queryKey: ['ravee-dca-orders', activeAddress],
    queryFn: () => fetchDcaOrders(activeAddress!, 'active'),
    enabled: Boolean(activeAddress),
    staleTime: 30_000,
  });

  const canCancelDca =
    Boolean(connected && publicKey && signTransaction) &&
    activeAddress === publicKey?.toBase58();

  const handleCancelDca = async (orderKey: string) => {
    if (!connected || !publicKey || !signTransaction) {
      openWalletModal();
      return;
    }
    setCancellingOrderKey(orderKey);
    setDcaCancelError(null);
    try {
      const res = await cancelDcaOrder({
        user: publicKey.toBase58(),
        order: orderKey,
      });
      if (!res.transaction || !res.requestId) {
        throw new Error(res.error ?? 'Unable to build cancel transaction.');
      }
      const tx = VersionedTransaction.deserialize(base64ToBytes(res.transaction));
      const signed = await signTransaction(tx);
      const exec = await executeDcaOrder({
        signedTransaction: bytesToBase64(signed.serialize()),
        requestId: res.requestId,
      });
      if (exec.status !== 'Success') {
        throw new Error(exec.error ?? 'Cancel transaction failed.');
      }
      void queryClient.invalidateQueries({ queryKey: ['ravee-dca-orders', activeAddress] });
    } catch (err) {
      setDcaCancelError(err instanceof Error ? err.message : 'Failed to cancel DCA order.');
    } finally {
      setCancellingOrderKey(null);
    }
  };

  const holdings = useMemo<HoldingRow[]>(() => {
    if (sampleMode && allAssets.length > 0) {
      const targets: Array<{ category: RwaCategory; targetUsd: number }> = [
        { category: 'stocks', targetUsd: 12400 },
        { category: 'etfs', targetUsd: 8900 },
        { category: 'treasuries', targetUsd: 15000 },
        { category: 'commodities', targetUsd: 5600 },
      ];
      const rows: HoldingRow[] = [];
      for (const t of targets) {
        const match = allAssets.find(
          (a) =>
            a.category === t.category &&
            a.price_usd &&
            a.price_usd > 0 &&
            Array.isArray(a.sparkline_7d) &&
            a.sparkline_7d.length > 5
        ) ?? allAssets.find((a) => a.category === t.category && a.price_usd && a.price_usd > 0);
        if (match && match.price_usd) {
          const bal = t.targetUsd / match.price_usd;
          rows.push({
            asset: match,
            balance: bal,
            valueUsd: bal * match.price_usd,
          });
        }
      }
      return rows.sort((a, b) => b.valueUsd - a.valueUsd);
    }

    if (!onchainBalances || allAssets.length === 0) return [];
    const byMint = new Map(allAssets.map((a) => [a.solana_mint, a]));
    const rows: HoldingRow[] = [];

    for (const [mint, bal] of onchainBalances.entries()) {
      const asset = byMint.get(mint);
      if (asset) {
        rows.push({
          asset,
          balance: bal,
          valueUsd: bal * (asset.price_usd ?? 0),
        });
      }
    }
    return rows.sort((a, b) => b.valueUsd - a.valueUsd);
  }, [sampleMode, onchainBalances, allAssets]);

  const totalValue = useMemo(
    () => holdings.reduce((sum, h) => sum + h.valueUsd, 0),
    [holdings]
  );

  const weightedChange24h = useMemo(() => {
    if (totalValue <= 0) return 0;
    return holdings.reduce(
      (sum, h) => sum + (h.valueUsd / totalValue) * (h.asset.price_change_24h ?? 0),
      0
    );
  }, [holdings, totalValue]);

  const dollarChange24h = useMemo(() => {
    if (totalValue <= 0) return 0;
    const prevValue = totalValue / (1 + weightedChange24h / 100);
    return totalValue - prevValue;
  }, [totalValue, weightedChange24h]);

  // Deterministic 7D portfolio value curve built strictly from real asset sparklines
  const portfolioSeries = useMemo<[number, number][]>(() => {
    if (holdings.length === 0 || totalValue <= 0) return [];
    const validHoldings = holdings.filter(
      (h) => Array.isArray(h.asset.sparkline_7d) && h.asset.sparkline_7d.length >= 2
    );
    if (validHoldings.length === 0) return [];

    const steps = 40;
    const now = Date.now();
    const spanMs = 7 * 24 * 60 * 60 * 1000;
    const missingValue = holdings
      .filter((h) => !validHoldings.includes(h))
      .reduce((sum, h) => sum + h.valueUsd, 0);

    const series: [number, number][] = [];
    for (let i = 0; i < steps; i++) {
      const ratio = i / (steps - 1);
      let sum = missingValue;
      for (const h of validHoldings) {
        const sp = h.asset.sparkline_7d;
        const idx = Math.min(sp.length - 1, Math.round(ratio * (sp.length - 1)));
        const priceAtIdx = sp[idx];
        if (typeof priceAtIdx === 'number' && Number.isFinite(priceAtIdx)) {
          sum += h.balance * priceAtIdx;
        } else {
          sum += h.valueUsd;
        }
      }
      series.push([Math.round(now - spanMs + ratio * spanMs), sum]);
    }
    return series;
  }, [holdings, totalValue]);

  const allocation = useMemo(() => {
    const totals: Record<RwaCategory, number> = {
      stocks: 0,
      etfs: 0,
      treasuries: 0,
      commodities: 0,
    };
    for (const h of holdings) {
      totals[h.asset.category] += h.valueUsd;
    }
    return (Object.keys(totals) as RwaCategory[])
      .map((cat) => ({
        category: cat,
        value: totals[cat],
        pct: totalValue > 0 ? (totals[cat] / totalValue) * 100 : 0,
      }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [holdings, totalValue]);

  const filteredHoldings = useMemo(() => {
    const base =
      categoryFilter === 'all'
        ? holdings
        : holdings.filter((h) => h.asset.category === categoryFilter);
    return [...base].sort((a, b) =>
      sortBy === 'value'
        ? b.valueUsd - a.valueUsd
        : (b.asset.price_change_24h ?? -999) - (a.asset.price_change_24h ?? -999)
    );
  }, [holdings, categoryFilter, sortBy]);

  const bestPerformer = useMemo(() => {
    if (holdings.length === 0) return null;
    return [...holdings].sort(
      (a, b) => (b.asset.price_change_24h ?? -999) - (a.asset.price_change_24h ?? -999)
    )[0];
  }, [holdings]);

  const watchedAssets = useMemo(() => {
    const map = new Map(allAssets.map((a) => [a.coingecko_id, a]));
    return watchlistIds
      .map((id) => map.get(id))
      .filter((a): a is RwaAsset => Boolean(a));
  }, [allAssets, watchlistIds]);

  const handleInspectAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = watchInput.trim();
    if (!trimmed) return;
    try {
      new PublicKey(trimmed);
      setWatchAddress(trimmed);
      setSampleMode(false);
      setCategoryFilter('all');
      setWatchError(null);
    } catch {
      setWatchError('Please enter a valid Solana wallet address.');
    }
  };

  const showPortfolioView = Boolean(activeAddress) || sampleMode;
  const displayedHeroValue = portfolioScrub?.price ?? totalValue;

  return (
    <div className="w-full min-w-0">
      {/* Header Strip */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-5 sm:px-8 py-6 sm:py-7 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap mb-2">
            {showPortfolioView ? (
              sampleMode ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#FF4F00] text-[#060607] text-[12px] font-bold">
                  Simulated demo · Live market prices
                </span>
              ) : watchAddress ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 border border-[#F5B800]/45 bg-[#F5B800]/10 text-[#F5B800] text-[12px] font-semibold tabular-nums">
                  <Eye className="w-3.5 h-3.5" />
                  Watch-only · {shortAddress(watchAddress, 5)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 border border-[#00DC82]/40 bg-[#00DC82]/10 text-[#00DC82] text-[12px] font-semibold tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-[#00DC82]" />
                  Live Solana wallet · {shortAddress(activeAddress!, 5)}
                </span>
              )
            ) : (
              <span className="text-[12.5px] font-semibold text-[#FF4F00]">
                Solana RWA Portfolio
              </span>
            )}
          </div>

          <h1 className="font-pixel text-[36px] sm:text-[50px] font-bold tracking-[-0.03em] leading-none text-[#F5F5F7]">
            {showPortfolioView ? formatPrice(displayedHeroValue) : 'Your portfolio'}
          </h1>

          {showPortfolioView ? (
            <div className="mt-3 flex items-center gap-3 flex-wrap text-[14.5px] tabular-nums">
              {portfolioScrub ? (
                <span className="text-[#A1A7B3]">
                  Estimated value on{' '}
                  <span className="text-[#F5F5F7] font-semibold">
                    {new Intl.DateTimeFormat('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    }).format(new Date(portfolioScrub.timestamp))}
                  </span>
                </span>
              ) : totalValue > 0 ? (
                <span
                  className={`font-semibold inline-flex items-center gap-1 ${
                    weightedChange24h >= 0 ? 'text-[#00DC82]' : 'text-[#FF453A]'
                  }`}
                >
                  <span aria-hidden="true" className="text-[9px]">
                    {weightedChange24h >= 0 ? '▲' : '▼'}
                  </span>
                  {dollarChange24h >= 0 ? '+' : '-'}
                  {formatPrice(Math.abs(dollarChange24h))} ({formatPercent(weightedChange24h)}) today
                </span>
              ) : (
                <span className="text-[#7C8391]">No RWA balances detected yet</span>
              )}
            </div>
          ) : (
            <p className="mt-2.5 text-[15px] text-[#A1A7B3] max-w-[54ch]">
              Track your tokenized US stocks, ETFs, treasuries, and gold on Solana in real time.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {showPortfolioView && holdings.length > 0 && (
            <button
              type="button"
              onClick={() =>
                openCopilot({
                  initialPrompt:
                    'Analyze my portfolio allocation across Solana RWAs — highlight concentration risks, liquidity depth, and any better-priced issuers.',
                })
              }
              className="te-btn-outline inline-flex items-center gap-2 px-4 py-2 text-[13px] font-semibold cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-[#FF4F00]" />
              <span>Analyze with Copilot</span>
            </button>
          )}

          {(sampleMode || watchAddress) && (
            <button
              type="button"
              onClick={() => {
                setSampleMode(false);
                setWatchAddress(null);
                setWatchInput('');
                setCategoryFilter('all');
              }}
              className="te-btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold cursor-pointer"
            >
              <X className="w-4 h-4" /> Exit preview
            </button>
          )}

          {!connected && showPortfolioView && (
            <button
              type="button"
              onClick={openWalletModal}
              className="te-btn-orange inline-flex items-center gap-2 px-5 py-2 text-[13.5px] font-bold cursor-pointer"
            >
              <Wallet className="w-4 h-4" /> Connect wallet
            </button>
          )}
        </div>
      </div>

      {/* Disconnected Entry Grid */}
      {!showPortfolioView ? (
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 p-6 sm:p-10 bg-[#060607]">
            {/* Custom Geometric Hardware Illustration */}
            <div className="mb-6 inline-flex items-center gap-3 p-3 border border-dashed border-white/[0.2] bg-[#08090B]">
              <svg width="42" height="32" viewBox="0 0 42 32" fill="none" aria-hidden="true">
                <rect x="2" y="4" width="38" height="24" stroke="#F5F5F7" strokeWidth="1.5" />
                <rect x="27" y="12" width="13" height="8" fill="#FF4F00" />
                <circle cx="32" cy="16" r="1.5" fill="#060607" />
                <path d="M8 20L14 14L18 17L23 11" stroke="#00DC82" strokeWidth="1.6" />
              </svg>
              <div className="text-[12.5px] text-[#A1A7B3]">
                Non-custodial Solana SPL &amp; Token-2022 balance reader
              </div>
            </div>

            <h2 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-[#F5F5F7] mb-3 leading-snug">
              Connect your Solana wallet to track your RWA holdings.
            </h2>
            <p className="text-[15px] text-[#A1A7B3] leading-relaxed mb-8 max-w-[52ch]">
              Ravee reads your on-chain token accounts directly from Solana and values every position using live CoinGecko market feeds.
            </p>

            <div className="flex flex-wrap items-center gap-4 mb-10">
              <button
                type="button"
                onClick={openWalletModal}
                className="te-btn-orange inline-flex items-center gap-2 px-6 py-3.5 text-[14.5px] font-bold cursor-pointer"
              >
                <Wallet className="w-4 h-4" /> Connect wallet
              </button>

              <button
                type="button"
                onClick={() => setSampleMode(true)}
                className="te-btn-outline inline-flex items-center gap-2 px-5 py-3.5 text-[14.5px] font-semibold cursor-pointer"
              >
                Explore demo portfolio
                <ArrowUpRight className="w-4 h-4 text-[#FF4F00]" />
              </button>
            </div>

            <form
              onSubmit={handleInspectAddress}
              className="pt-8 border-t border-white/[0.11]"
            >
              <label
                htmlFor="watch-wallet-input"
                className="block text-[13px] font-medium text-[#A1A7B3] mb-3"
              >
                Or inspect any Solana wallet address (watch-only)
              </label>
              <div className="flex flex-col sm:flex-row gap-2 sm:gap-0">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#7C8391] absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    id="watch-wallet-input"
                    type="text"
                    value={watchInput}
                    onChange={(e) => {
                      setWatchInput(e.target.value);
                      if (watchError) setWatchError(null);
                    }}
                    placeholder="Paste a Solana wallet address..."
                    className="w-full min-h-[46px] pl-11 pr-4 py-3 te-dashed-slot text-[14.5px] text-[#F5F5F7] placeholder:text-[#7C8391] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="te-btn-white min-h-[46px] px-6 py-3 text-[14px] font-bold cursor-pointer"
                >
                  Inspect
                </button>
              </div>
              {watchError && (
                <p className="mt-2 text-[13px] text-[#FF4F00]">{watchError}</p>
              )}
            </form>
          </div>

          {/* Saved Watchlist Column */}
          <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-white/[0.11] bg-[#060607]">
            <div className="px-6 py-4 te-panel-header flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 fill-[#FF4F00] text-[#FF4F00]" />
                <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                  Your watchlist
                </h2>
              </div>
              <span className="text-[12.5px] text-[#7C8391] tabular-nums">
                {watchedAssets.length} saved
              </span>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {watchedAssets.length === 0 ? (
                <HardwareEmptyState
                  variant="watchlist"
                  title="No watched assets yet"
                  description="Star assets from Markets or Search to monitor them alongside your wallet."
                  action={
                    <Link
                      href="/"
                      className="te-btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold"
                    >
                      Browse markets <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
              ) : (
                watchedAssets.map((a) => {
                  const clean = getCleanAssetDisplay(a);
                  const up = (a.price_change_24h ?? 0) >= 0;
                  return (
                    <Link
                      key={a.coingecko_id}
                      href={`/asset/${getAssetRouteSlug(a)}`}
                      className="px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#0B0C0E] transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AssetAvatar
                          src={a.image_url}
                          symbol={clean.displaySymbol}
                          name={clean.displayName}
                          size={30}
                        />
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors truncate">
                            {clean.displayName}
                          </div>
                          <div className="text-[12px] text-[#7C8391] truncate">
                            {clean.displaySymbol} · {clean.providerShort}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="hidden sm:block">
                          <Sparkline
                            data={a.sparkline_7d}
                            positive={up}
                            width={46}
                            height={18}
                            showFill={false}
                          />
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-[14.5px] font-semibold text-[#F5F5F7]">
                            {formatPrice(a.price_usd)}
                          </div>
                          <div
                            className={`text-[12px] font-semibold ${
                              up ? 'text-[#00DC82]' : 'text-[#FF453A]'
                            }`}
                          >
                            {formatPercent(a.price_change_24h)}
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-white/[0.11]">
          {/* Overview Curve + Allocation Grid */}
          {holdings.length > 0 && (
            <section className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left 8 cols: 7D Portfolio Curve */}
              <div className="lg:col-span-8 p-5 sm:p-8 bg-[#060607]">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                    7-day portfolio performance
                  </h2>
                  <span className="text-[12px] text-[#7C8391]">
                    Estimated from live asset history
                  </span>
                </div>

                <ScrubbablePriceChart
                  prices={portfolioSeries}
                  range="7"
                  onRangeChange={() => {}}
                  onScrub={setPortfolioScrub}
                  showRangeBar={false}
                  heightClass="h-[200px] sm:h-[235px]"
                />

                <p className="mt-3 text-[12px] text-[#7C8391]">
                  Estimated 7-day curve derived from current token balances and live 7-day price series.
                </p>
              </div>

              {/* Right 4 cols: KPIs & Interactive Category Allocation */}
              <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/[0.11] bg-[#08090B] flex flex-col justify-between divide-y divide-white/[0.11]">
                {/* Quick KPI Strip */}
                <div className="grid grid-cols-2 divide-x divide-white/[0.11]">
                  <div className="p-5">
                    <div className="text-[12px] text-[#7C8391]">Positions</div>
                    <div className="font-pixel text-[24px] font-bold text-[#F5F5F7] mt-1 tabular-nums">
                      {holdings.length}
                    </div>
                  </div>
                  <div className="p-5">
                    <div className="text-[12px] text-[#7C8391]">Top mover today</div>
                    {bestPerformer ? (
                      <div className="mt-1">
                        <div className="text-[14px] font-semibold text-[#F5F5F7] truncate">
                          {getCleanAssetDisplay(bestPerformer.asset).displaySymbol}
                        </div>
                        <div
                          className={`text-[12.5px] font-semibold tabular-nums ${
                            (bestPerformer.asset.price_change_24h ?? 0) >= 0
                              ? 'text-[#00DC82]'
                              : 'text-[#FF453A]'
                          }`}
                        >
                          {formatPercent(bestPerformer.asset.price_change_24h)}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[14px] text-[#7C8391] mt-1">—</div>
                    )}
                  </div>
                </div>

                {/* Allocation Bars & Clickable Filters */}
                <div className="p-5 sm:p-6 flex-1">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                      Allocation
                    </h2>
                    {categoryFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('all')}
                        className="text-[12px] font-semibold text-[#FF4F00] hover:underline cursor-pointer"
                      >
                        Show all
                      </button>
                    )}
                  </div>

                  <div className="h-[10px] w-full bg-white/[0.08] flex gap-[2px] mb-4">
                    {allocation.map((item) => (
                      <button
                        key={item.category}
                        type="button"
                        onClick={() =>
                          setCategoryFilter((prev) =>
                            prev === item.category ? 'all' : item.category
                          )
                        }
                        style={{
                          width: `${item.pct}%`,
                          backgroundColor: CATEGORY_COLORS[item.category],
                        }}
                        className="h-full cursor-pointer transition-opacity hover:opacity-85"
                        title={`Filter ${CATEGORY_META[item.category].label}: ${item.pct.toFixed(1)}%`}
                        aria-label={`Filter by ${CATEGORY_META[item.category].label}`}
                      />
                    ))}
                  </div>

                  <div className="space-y-2">
                    {allocation.map((item) => {
                      const active = categoryFilter === item.category;
                      return (
                        <button
                          key={item.category}
                          type="button"
                          onClick={() =>
                            setCategoryFilter((prev) =>
                              prev === item.category ? 'all' : item.category
                            )
                          }
                          className={`w-full px-3 py-2 flex items-center justify-between text-[13px] border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#FF4F00] bg-[#111317]'
                              : 'border-white/[0.08] bg-[#0B0C0E] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-2.5 h-2.5 shrink-0"
                              style={{ backgroundColor: CATEGORY_COLORS[item.category] }}
                            />
                            <span className="text-[#F5F5F7] font-semibold">
                              {CATEGORY_META[item.category].label}
                            </span>
                          </div>
                          <div className="tabular-nums flex items-center gap-3">
                            <span className="text-[#A1A7B3]">
                              {formatPrice(item.value)}
                            </span>
                            <span className="text-[#F5F5F7] font-semibold w-12 text-right">
                              {item.pct.toFixed(1)}%
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Holdings Table / Mobile Rows */}
          <section>
            <div className="px-5 sm:px-8 py-4 te-panel-header flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="font-pixel text-[15px] font-bold text-[#F5F5F7]">
                  Holdings
                </h2>
                {categoryFilter !== 'all' && (
                  <span className="px-2 py-0.5 bg-[#FF4F00]/15 border border-[#FF4F00]/40 text-[#FF4F00] text-[12px] font-semibold">
                    {CATEGORY_META[categoryFilter].label}
                  </span>
                )}
              </div>

              {holdings.length > 1 && (
                <div
                  role="group"
                  aria-label="Sort holdings"
                  className="inline-flex border border-white/[0.16] divide-x divide-white/[0.16]"
                >
                  <button
                    type="button"
                    onClick={() => setSortBy('value')}
                    className={`px-3 py-1 text-[12px] font-semibold cursor-pointer transition-colors ${
                      sortBy === 'value'
                        ? 'bg-[#F5F2EB] text-[#060607]'
                        : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                    }`}
                  >
                    By value
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortBy('change')}
                    className={`px-3 py-1 text-[12px] font-semibold cursor-pointer transition-colors ${
                      sortBy === 'change'
                        ? 'bg-[#F5F2EB] text-[#060607]'
                        : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                    }`}
                  >
                    By 24h %
                  </button>
                </div>
              )}
            </div>

            {balancesLoading || assetsLoading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-14 ravee-skeleton" />
                ))}
              </div>
            ) : balancesError ? (
              <HardwareEmptyState
                variant="wallet"
                title="Unable to reach Solana RPC"
                description="Solana token accounts could not be loaded right now. Try again shortly or explore the live demo portfolio."
                action={
                  <button
                    type="button"
                    onClick={() => setSampleMode(true)}
                    className="te-btn-orange px-5 py-2.5 text-[13px] font-bold cursor-pointer"
                  >
                    Try demo portfolio
                  </button>
                }
              />
            ) : holdings.length === 0 ? (
              <HardwareEmptyState
                variant="wallet"
                title="No Solana RWA tokens in this wallet"
                description="Browse live US stocks, ETFs, treasuries, and gold on Ravee or inspect the simulated demo portfolio."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <Link
                      href="/"
                      className="te-btn-orange inline-flex items-center gap-1.5 px-5 py-2.5 text-[13.5px] font-bold"
                    >
                      Browse markets <ArrowUpRight className="w-4 h-4" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setSampleMode(true)}
                      className="te-btn-outline px-4 py-2.5 text-[13.5px] font-semibold cursor-pointer"
                    >
                      Try demo portfolio
                    </button>
                  </div>
                }
              />
            ) : (
              <>
                {/* Desktop Holdings Table */}
                <div className="hidden md:block overflow-x-auto" tabIndex={0} role="region" aria-label="Portfolio holdings table">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b border-white/[0.11] bg-[#08090B] text-[12px] text-[#7C8391]">
                        <th className="py-3.5 px-5 sm:px-8 text-left font-medium">Asset</th>
                        <th className="py-3.5 px-4 text-right font-medium">Shares</th>
                        <th className="py-3.5 px-4 text-right font-medium">Price</th>
                        <th className="py-3.5 px-4 text-right font-medium">7D Trend</th>
                        <th className="py-3.5 px-4 text-right font-medium">24h</th>
                        <th className="py-3.5 px-4 text-right font-medium">Weight</th>
                        <th className="py-3.5 px-5 sm:px-8 text-right font-medium">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {filteredHoldings.map(({ asset, balance, valueUsd }) => {
                        const clean = getCleanAssetDisplay(asset);
                        const up = (asset.price_change_24h ?? 0) >= 0;
                        const weight = totalValue > 0 ? (valueUsd / totalValue) * 100 : 0;
                        return (
                          <tr
                            key={asset.coingecko_id}
                            onClick={() =>
                              router.push(
                                `/asset/${getAssetRouteSlug(asset)}?provider=${encodeURIComponent(asset.coingecko_id)}`
                              )
                            }
                            className="group hover:bg-[#0B0C0E] transition-colors cursor-pointer"
                          >
                            <td className="py-4 px-5 sm:px-8">
                              <div className="flex items-center gap-3">
                                <AssetAvatar
                                  src={asset.image_url}
                                  symbol={clean.displaySymbol}
                                  name={clean.displayName}
                                  size={34}
                                />
                                <div>
                                  <div className="text-[15px] font-semibold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors">
                                    {clean.displayName}
                                  </div>
                                  <div className="text-[12px] text-[#7C8391]">
                                    {clean.displaySymbol} · {clean.providerShort}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-4 text-right tabular-nums text-[14.5px] text-[#A1A7B3]">
                              {formatNumber(balance)}
                            </td>
                            <td className="py-4 px-4 text-right tabular-nums text-[14.5px] text-[#F5F5F7]">
                              {formatPrice(asset.price_usd)}
                            </td>
                            <td className="py-4 px-4 text-right">
                              <div className="inline-flex justify-end">
                                <Sparkline
                                  data={asset.sparkline_7d}
                                  positive={up}
                                  width={72}
                                  height={22}
                                />
                              </div>
                            </td>
                            <td className="py-4 px-4 text-right">
                              <ChangePill value={asset.price_change_24h} />
                            </td>
                            <td className="py-4 px-4 text-right tabular-nums text-[13.5px] text-[#A1A7B3]">
                              {weight.toFixed(1)}%
                            </td>
                            <td className="py-4 px-5 sm:px-8 text-right tabular-nums text-[15px] font-semibold text-[#F5F5F7]">
                              {formatPrice(valueUsd)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Holdings Rows */}
                <div className="md:hidden divide-y divide-white/[0.08]">
                  {filteredHoldings.map(({ asset, balance, valueUsd }) => {
                    const clean = getCleanAssetDisplay(asset);
                    const weight = totalValue > 0 ? (valueUsd / totalValue) * 100 : 0;
                    return (
                      <Link
                        key={asset.coingecko_id}
                        href={`/asset/${getAssetRouteSlug(asset)}?provider=${encodeURIComponent(asset.coingecko_id)}`}
                        className="px-4 py-3.5 flex items-center justify-between gap-3 active:bg-[#111317]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <AssetAvatar
                            src={asset.image_url}
                            symbol={clean.displaySymbol}
                            name={clean.displayName}
                            size={34}
                          />
                          <div className="min-w-0">
                            <div className="text-[14.5px] font-semibold text-[#F5F5F7] truncate">
                              {clean.displayName}
                            </div>
                            <div className="text-[12px] text-[#7C8391] tabular-nums">
                              {formatNumber(balance)} {clean.displaySymbol} · {weight.toFixed(1)}%
                            </div>
                          </div>
                        </div>
                        <div className="text-right tabular-nums shrink-0">
                          <div className="text-[14.5px] font-semibold text-[#F5F5F7]">
                            {formatPrice(valueUsd)}
                          </div>
                          <div className="mt-0.5">
                            <ChangePill value={asset.price_change_24h} size="sm" />
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Active DCA Plans (Jupiter Recurring) */}
          {activeAddress && (dcaLoading || activeDcaOrders.length > 0) && (
            <section>
              <div className="px-5 sm:px-8 py-4 te-panel-header flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#00DC82]" />
                  <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                    Active DCA plans
                  </h2>
                  <span className="text-[12px] text-[#7C8391] tabular-nums">
                    ({activeDcaOrders.length})
                  </span>
                </div>
                <Link
                  href="/baskets"
                  className="text-[12.5px] font-semibold text-[#FF4F00] hover:underline"
                >
                  + New DCA
                </Link>
              </div>

              {dcaCancelError && (
                <div className="px-5 sm:px-8 py-2.5 bg-[#FF453A]/10 border-b border-[#FF453A]/35 text-[12.5px] text-[#FF453A]">
                  {dcaCancelError}
                </div>
              )}

              {dcaLoading ? (
                <div className="p-5 sm:px-8 space-y-2.5">
                  <div className="h-14 ravee-skeleton" />
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08] border-b border-white/[0.11]">
                  {activeDcaOrders.map((ord) => {
                    const pct =
                      ord.totalOrders > 0
                        ? Math.min(100, Math.round((ord.completedOrders / ord.totalOrders) * 100))
                        : 0;
                    const cancelling = cancellingOrderKey === ord.orderKey;
                    return (
                      <div
                        key={ord.orderKey}
                        className="px-5 sm:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#060607] hover:bg-[#0B0C0E] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <AssetAvatar
                            src={ord.asset?.image_url ?? null}
                            symbol={ord.asset?.symbol ?? 'RWA'}
                            name={ord.asset?.name ?? shortAddress(ord.outputMint, 4)}
                            size={34}
                          />
                          <div className="min-w-0">
                            <div className="text-[14.5px] font-semibold text-[#F5F5F7] truncate">
                              {ord.asset ? ord.asset.name : shortAddress(ord.outputMint, 5)}
                            </div>
                            <div className="text-[12px] text-[#7C8391] tabular-nums">
                              ${ord.inAmountPerCycleUi.toFixed(2)} USDC every{' '}
                              {formatDcaInterval(ord.cycleFrequencySeconds)} ·{' '}
                              {ord.completedOrders}/{ord.totalOrders} filled
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 sm:gap-6 shrink-0">
                          <div className="w-28 hidden sm:block">
                            <div className="h-1.5 w-full bg-white/[0.1] overflow-hidden">
                              <div
                                className="h-full bg-[#00DC82]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="mt-1 text-[11px] text-[#7C8391] tabular-nums text-right">
                              ${ord.inLeftUi.toFixed(2)} left
                            </div>
                          </div>

                          {canCancelDca && (
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => void handleCancelDca(ord.orderKey)}
                              className="te-btn-outline px-3 py-1.5 text-[12px] font-semibold text-[#FF453A] border-[#FF453A]/35 hover:border-[#FF453A] cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              {cancelling ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  <span>Cancelling...</span>
                                </>
                              ) : (
                                <span>Cancel</span>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Saved Watchlist Grid below Holdings */}
          {watchedAssets.length > 0 && (
            <section>
              <div className="px-5 sm:px-8 py-4 te-panel-header flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Star className="w-4 h-4 fill-[#FF4F00] text-[#FF4F00]" />
                  <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                    Saved watchlist
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={openCommandPalette}
                  className="text-[12.5px] font-semibold text-[#FF4F00] hover:underline cursor-pointer"
                >
                  + Add asset
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] border-b border-white/[0.11]">
                {watchedAssets.slice(0, 6).map((a) => {
                  const clean = getCleanAssetDisplay(a);
                  const up = (a.price_change_24h ?? 0) >= 0;
                  return (
                    <Link
                      key={a.coingecko_id}
                      href={`/asset/${getAssetRouteSlug(a)}`}
                      className="px-5 sm:px-6 py-4 flex items-center justify-between gap-3 hover:bg-[#0B0C0E] transition-colors border-b border-white/[0.08]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AssetAvatar
                          src={a.image_url}
                          symbol={clean.displaySymbol}
                          name={clean.displayName}
                          size={28}
                        />
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#F5F5F7] truncate">
                            {clean.displayName}
                          </div>
                          <div className="text-[12px] text-[#7C8391] truncate">
                            {clean.displaySymbol} · {clean.providerShort}
                          </div>
                        </div>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <div className="text-[14px] font-semibold text-[#F5F5F7]">
                          {formatPrice(a.price_usd)}
                        </div>
                        <div
                          className={`text-[12px] font-semibold ${
                            up ? 'text-[#00DC82]' : 'text-[#FF453A]'
                          }`}
                        >
                          {formatPercent(a.price_change_24h)}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
