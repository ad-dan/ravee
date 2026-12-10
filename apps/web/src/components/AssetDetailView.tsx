'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Star,
  Share2,
  Check,
  Copy,
  ExternalLink,
  ArrowUpRight,
  Terminal,
} from 'lucide-react';
import { getCleanAssetDisplay } from '@ravee/shared';
import {
  fetchAssetChart,
  fetchAssetDetail,
  fetchAssetNews,
  fetchAssetPredictions,
  fetchAssetTechnicals,
} from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatDexName,
  formatNumber,
  formatPercent,
  formatPrice,
  shortAddress,
} from '@/lib/format';
import { useWatchlist } from '@/hooks/useWatchlist';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { LiquidityMeter } from './LiquidityMeter';
import { PredictionMarketCard } from './PredictionMarketCard';
import {
  ScrubbablePriceChart,
  type ChartRange,
  type ScrubPoint,
} from './ScrubbablePriceChart';

interface AssetDetailViewProps {
  id: string;
}

const RANGE_LABELS: Record<ChartRange, string> = {
  '1': 'today',
  '7': 'past week',
  '30': 'past month',
  '90': 'past 3 months',
};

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

export function AssetDetailView({ id }: AssetDetailViewProps) {
  const [range, setRange] = useState<ChartRange>('7');
  const [scrubPoint, setScrubPoint] = useState<ScrubPoint | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [usdInput, setUsdInput] = useState('250');
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);

  const { isWatched, toggle: toggleWatch } = useWatchlist();
  const { openCopilot } = useUI();

  const {
    data: detail,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['ravee-asset', id],
    queryFn: () => fetchAssetDetail(id),
    staleTime: 30_000,
  });

  // Honor optional ?provider=<coingecko_id> query param on initial load
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const providerParam = params.get('provider');
    if (providerParam) {
      setSelectedVariantId(providerParam);
    } else {
      setSelectedVariantId(null);
    }
  }, [id]);

  const allVariants = useMemo(
    () => (detail?.asset ? [detail.asset, ...(detail.peers ?? [])] : []),
    [detail]
  );

  const asset = useMemo(() => {
    if (!detail?.asset) return undefined;
    if (!selectedVariantId) return detail.asset;
    return (
      allVariants.find((v) => v.coingecko_id === selectedVariantId) ?? detail.asset
    );
  }, [detail?.asset, allVariants, selectedVariantId]);

  const peers = useMemo(
    () => (asset ? allVariants.filter((v) => v.coingecko_id !== asset.coingecko_id) : []),
    [allVariants, asset]
  );

  const canonicalId = detail?.asset?.coingecko_id ?? id;

  const handleSelectVariant = (coingeckoId: string) => {
    setSelectedVariantId(coingeckoId);
    setScrubPoint(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (coingeckoId === detail?.asset?.coingecko_id) {
        url.searchParams.delete('provider');
      } else {
        url.searchParams.set('provider', coingeckoId);
      }
      window.history.replaceState({}, '', url.toString());
    }
  };

  const { data: chartData, isLoading: chartLoading } = useQuery({
    queryKey: ['ravee-chart', asset?.coingecko_id ?? id, range],
    queryFn: () =>
      fetchAssetChart(asset?.coingecko_id ?? id, range, asset?.sparkline_7d),
    enabled: Boolean(asset),
    staleTime: 60_000,
  });

  const { data: predictions = [], isLoading: predictionsLoading } = useQuery({
    queryKey: ['ravee-predictions', canonicalId],
    queryFn: () => fetchAssetPredictions(canonicalId),
    enabled: Boolean(detail?.asset),
    staleTime: 300_000,
  });

  const { data: newsItems = [], isLoading: newsLoading } = useQuery({
    queryKey: ['ravee-asset-news', canonicalId],
    queryFn: () => fetchAssetNews(canonicalId),
    enabled: Boolean(detail?.asset),
    staleTime: 300_000,
  });

  const { data: technicals, isLoading: technicalsLoading } = useQuery({
    queryKey: ['ravee-technicals', asset?.coingecko_id ?? id],
    queryFn: () => fetchAssetTechnicals(asset?.coingecko_id ?? id),
    enabled: Boolean(asset),
    staleTime: 300_000,
  });

  const prices = chartData?.prices ?? [];

  const displayStats = useMemo(() => {
    const basePrice = prices.length > 0 ? prices[0][1] : null;
    const currentPrice = scrubPoint?.price ?? asset?.price_usd ?? null;

    let deltaUsd: number | null = null;
    let deltaPct: number | null = null;

    if (currentPrice !== null && basePrice !== null && basePrice > 0) {
      deltaUsd = currentPrice - basePrice;
      deltaPct = ((currentPrice - basePrice) / basePrice) * 100;
    } else if (
      !scrubPoint &&
      asset?.price_change_24h !== null &&
      asset?.price_change_24h !== undefined
    ) {
      deltaPct = asset.price_change_24h;
    }

    const timeLabel = scrubPoint
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(scrubPoint.timestamp))
      : RANGE_LABELS[range];

    return {
      price: currentPrice,
      deltaUsd,
      deltaPct,
      timeLabel,
      isUp: (deltaPct ?? 0) >= 0,
    };
  }, [prices, scrubPoint, asset, range]);

  const providerComparison = useMemo(() => {
    if (!asset || peers.length === 0) return [];
    const all = [asset, ...peers].filter((a) => a.price_usd !== null && a.price_usd > 0);
    if (all.length < 2) return [];
    const liquid = all.filter((a) => (a.dex_liquidity_usd ?? 0) >= 25_000);
    const bestLiquidPrice =
      liquid.length > 0 ? Math.min(...liquid.map((a) => a.price_usd ?? Infinity)) : null;
    const maxLiq = Math.max(...all.map((a) => a.dex_liquidity_usd ?? 0));
    const basePrice = asset.price_usd ?? bestLiquidPrice ?? 0;

    return all
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
      .map((item) => {
        const diffPct =
          basePrice > 0 && item.price_usd !== null
            ? ((item.price_usd - basePrice) / basePrice) * 100
            : 0;
        const isLiquid = (item.dex_liquidity_usd ?? 0) >= 25_000;
        return {
          item,
          isCurrent: item.coingecko_id === asset.coingecko_id,
          isBestPrice:
            isLiquid && bestLiquidPrice !== null && item.price_usd === bestLiquidPrice,
          isDeepestLiq: maxLiq > 0 && item.dex_liquidity_usd === maxLiq,
          diffPct,
        };
      });
  }, [asset, peers]);

  // Check if a liquid sibling provider is meaningfully cheaper (>= 0.25%)
  const cheaperPeer = useMemo(() => {
    if (!asset?.price_usd || asset.price_usd <= 0 || peers.length === 0) return null;
    let best: { peer: (typeof peers)[number]; savePct: number } | null = null;
    for (const peer of peers) {
      if (
        peer.price_usd &&
        peer.price_usd > 0 &&
        (peer.dex_liquidity_usd ?? 0) >= 25_000 &&
        peer.price_usd < asset.price_usd
      ) {
        const savePct = ((asset.price_usd - peer.price_usd) / asset.price_usd) * 100;
        if (savePct >= 0.25 && savePct < 15 && (!best || savePct > best.savePct)) {
          best = { peer, savePct };
        }
      }
    }
    return best;
  }, [asset?.price_usd, peers]);

  // Synthesize deterministic technical signals strictly from price action & indicators
  const liveSignals = useMemo(() => {
    if (!asset || !technicals) return null;

    let score = 0;
    if (technicals.trend_positive === true) score += 1;
    else if (technicals.trend_positive === false) score -= 1;

    const mom = technicals.return_30d ?? asset.price_change_7d ?? 0;
    if (mom > 2) score += 1;
    else if (mom < -2) score -= 1;

    if (technicals.range_52w_pct !== null) {
      if (technicals.range_52w_pct >= 65) score += 1;
      else if (technicals.range_52w_pct <= 35) score -= 1;
    }

    type VerdictTone = 'bullish' | 'bearish' | 'oversold' | 'neutral';
    let verdict: string = 'NEUTRAL';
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
      tone === 'oversold'
        ? 4
        : Math.max(1, Math.min(5, Math.abs(score) + 2));

    const chips: Array<{
      label: string;
      tone: 'up' | 'down' | 'accent' | 'neutral';
    }> = [];

    if (technicals.trend_label) {
      chips.push({
        label: technicals.trend_label,
        tone: technicals.trend_positive ? 'up' : 'down',
      });
    }

    if (technicals.rsi_14 !== null && technicals.rsi_14 <= 32) {
      chips.push({ label: `Oversold · RSI ${technicals.rsi_14.toFixed(1)}`, tone: 'up' });
    } else if (technicals.rsi_14 !== null && technicals.rsi_14 >= 68) {
      chips.push({ label: `Overbought · RSI ${technicals.rsi_14.toFixed(1)}`, tone: 'accent' });
    } else if (technicals.rsi_14 !== null) {
      chips.push({ label: `RSI ${technicals.rsi_14.toFixed(1)}`, tone: 'neutral' });
    }

    if (technicals.range_52w_pct !== null && technicals.range_52w_pct >= 85) {
      chips.push({ label: `Near 52W high`, tone: 'up' });
    } else if (technicals.range_52w_pct !== null && technicals.range_52w_pct <= 20) {
      chips.push({ label: `Near 52W low`, tone: 'accent' });
    } else if (technicals.volatility_30d !== null && technicals.volatility_30d >= 40) {
      chips.push({
        label: `High vol ${technicals.volatility_30d.toFixed(0)}%`,
        tone: 'neutral',
      });
    }

    return {
      verdict,
      tone,
      strength,
      chips: chips.slice(0, 3),
    };
  }, [asset, technicals]);

  if (isLoading) {
    return (
      <div className="p-8">
        <div className="h-6 w-40 bg-white/[0.06] animate-pulse mb-8" />
        <div className="h-[360px] bg-white/[0.04] animate-pulse" />
      </div>
    );
  }

  if (isError || !asset) {
    return (
      <div className="px-8 pt-20 text-center">
        <h1 className="text-[30px] font-semibold text-white mb-3">
          We could not find this asset.
        </h1>
        <p className="text-[15px] text-[#a8adb8] mb-7">
          It may have been delisted or moved to a different ticker.
        </p>
        <Link
          href="/"
          className="te-btn-orange inline-flex items-center gap-2 px-5 py-3 text-[15px] font-bold"
        >
          <ArrowLeft className="w-4 h-4" /> Back to markets
        </Link>
      </div>
    );
  }

  const clean = getCleanAssetDisplay(asset);
  const watched = isWatched(asset.coingecko_id);
  const catMeta = CATEGORY_META[asset.category];
  const parsedUsd = Number(usdInput.replace(/[^0-9.]/g, ''));
  const validUsd = Number.isFinite(parsedUsd) && parsedUsd > 0 ? parsedUsd : 0;
  const estShares =
    validUsd > 0 && asset.price_usd && asset.price_usd > 0
      ? validUsd / asset.price_usd
      : null;

  const jupiterUrl = `https://jup.ag/swap/USDC-${encodeURIComponent(asset.solana_mint)}`;
  const solscanUrl = `https://solscan.io/token/${encodeURIComponent(asset.solana_mint)}`;
  const geckoTerminalUrl = asset.top_pool_address
    ? `https://www.geckoterminal.com/solana/pools/${encodeURIComponent(asset.top_pool_address)}`
    : `https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(asset.solana_mint)}`;

  const handleCopyMint = async () => {
    try {
      await navigator.clipboard.writeText(asset.solana_mint);
      setCopiedMint(true);
      setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    const text = `${clean.displayName} (${clean.displaySymbol}) is ${formatPrice(asset.price_usd)} (${formatPercent(asset.price_change_24h)} today) on Solana. View on Ravee: ${url}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="w-full">
      {/* Top Breadcrumb Bar */}
      <div className="border-b border-white/[0.14] px-5 sm:px-8 h-[56px] flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-[14px] text-[#a8adb8] hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All markets</span>
          <span className="text-white/25">/</span>
          <span className="text-[#FF5500] font-medium">{catMeta.label}</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              openCopilot({
                activeAssetId: asset.coingecko_id,
                initialPrompt: `Analyze ${clean.displayName} (${asset.symbol.toUpperCase()}) on Solana — compare issuers, DEX liquidity, and any active spreads.`,
              })
            }
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#FF5500]" />
            <span className="hidden sm:inline">Ask Copilot</span>
          </button>
          <button
            type="button"
            onClick={() => toggleWatch(asset.coingecko_id)}
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] cursor-pointer"
          >
            <Star
              className={`w-3.5 h-3.5 ${
                watched ? 'fill-[#FF5500] text-[#FF5500]' : 'text-[#a8adb8]'
              }`}
            />
            <span>{watched ? 'Watching' : 'Watch'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] cursor-pointer"
          >
            {copiedShare ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#00E676]" />
                <span className="text-[#00E676]">Copied</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 text-[#a8adb8]" />
                <span>Share</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 2-Column Exposed 1px Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left Column */}
        <div className="lg:col-span-8 min-w-0 divide-y divide-white/[0.14]">
          {/* Price + Interactive Chart Cell */}
          <div className="p-5 sm:p-8">
            <div className="flex items-center gap-4 mb-6">
              <AssetAvatar
                src={asset.image_url}
                symbol={clean.displaySymbol}
                name={clean.displayName}
                size={44}
              />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <h1 className="font-pixel text-[24px] sm:text-[30px] tracking-[-0.02em] leading-[1.1] text-white">
                    {clean.displayName}
                  </h1>
                  <span className="text-[15px] font-medium text-[#767b85] uppercase">
                    {clean.displaySymbol}
                  </span>
                </div>
                <p className="text-[14px] text-[#767b85] mt-1">
                  {catMeta.label} · 24/7
                </p>
              </div>
            </div>

            <div className="mb-7">
              <div className="font-pixel text-[40px] sm:text-[54px] tracking-[-0.03em] leading-none text-white">
                {formatPrice(displayStats.price)}
              </div>
              <div className="mt-2.5 flex items-center gap-2 tabular-nums text-[15px]">
                <span
                  className={`font-semibold ${
                    displayStats.isUp ? 'text-[#00E676]' : 'text-[#FF3B30]'
                  }`}
                >
                  {displayStats.deltaUsd !== null
                    ? `${displayStats.deltaUsd >= 0 ? '+' : '-'}${formatPrice(Math.abs(displayStats.deltaUsd))} (${formatPercent(displayStats.deltaPct)})`
                    : formatPercent(displayStats.deltaPct)}
                </span>
                <span className="text-[#767b85]">{displayStats.timeLabel}</span>
              </div>
            </div>

            <ScrubbablePriceChart
              prices={prices}
              loading={chartLoading}
              range={range}
              onRangeChange={(r) => {
                setRange(r);
                setScrubPoint(null);
              }}
              onScrub={setScrubPoint}
            />
          </div>

          {/* Key Numbers & Technicals Grid (Unified with Live Technical Signal) */}
          <section>
            <div className="px-5 sm:px-8 py-4 border-b border-white/[0.14] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-4 flex-wrap">
                <h2 className="text-[15px] font-semibold text-white">Key numbers &amp; technicals</h2>
                {liveSignals && (
                  <div className="inline-flex items-center gap-2.5 pl-4 border-l border-white/[0.14]">
                    <span
                      className={`font-pixel text-[13px] font-bold ${
                        liveSignals.tone === 'bullish'
                          ? 'text-[#00E676]'
                          : liveSignals.tone === 'bearish'
                            ? 'text-[#FF3B30]'
                            : liveSignals.tone === 'oversold'
                              ? 'text-[#FF5500]'
                              : 'text-white'
                      }`}
                    >
                      {liveSignals.verdict}
                    </span>
                    <div className="inline-flex items-center gap-[3px]" aria-hidden="true">
                      {Array.from({ length: 5 }).map((_, i) => {
                        const active = i < liveSignals.strength;
                        const barColor =
                          liveSignals.tone === 'bullish'
                            ? 'bg-[#00E676]'
                            : liveSignals.tone === 'bearish'
                              ? 'bg-[#FF3B30]'
                              : liveSignals.tone === 'oversold'
                                ? 'bg-[#FF5500]'
                                : 'bg-white';
                        return (
                          <span
                            key={i}
                            className={`w-[3px] h-[10px] ${
                              active ? barColor : 'bg-white/[0.15]'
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
                        ? 'border-[#00E676]/40 text-[#00E676]'
                        : chip.tone === 'down'
                          ? 'border-[#FF3B30]/40 text-[#FF3B30]'
                          : chip.tone === 'accent'
                            ? 'border-[#FF5500]/60 text-[#FF5500]'
                            : 'border-white/[0.18] text-[#a8adb8]';

                    return (
                      <span
                        key={chip.label}
                        className={`px-2 py-0.5 border text-[12px] font-medium ${toneClasses}`}
                      >
                        {chip.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Row 1: 52W Range, RSI(14), Moving Average Trend, Volatility */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-white/[0.14]">
              <div className="p-5 sm:px-8">
                <div className="text-[13px] text-[#767b85] mb-1.5">
                  {technicals && technicals.days_available < 300 ? 'Period range' : '52-week range'}
                </div>
                {technicalsLoading ? (
                  <div className="h-5 w-28 bg-white/[0.05] animate-pulse" />
                ) : technicals?.low_52w != null && technicals?.high_52w != null ? (
                  <div>
                    <div className="flex items-center justify-between text-[13px] tabular-nums text-white font-semibold mb-2">
                      <span>{formatPrice(technicals.low_52w)}</span>
                      <span>{formatPrice(technicals.high_52w)}</span>
                    </div>
                    <div className="relative h-[3px] w-full bg-white/[0.16]">
                      {technicals.range_52w_pct !== null && (
                        <>
                          <div
                            className="h-full bg-white"
                            style={{ width: `${technicals.range_52w_pct}%` }}
                          />
                          <span
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[5px] h-[9px] bg-[#FF5500]"
                            style={{ left: `${technicals.range_52w_pct}%` }}
                          />
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[15px] text-[#767b85]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1.5">RSI (14)</div>
                {technicalsLoading ? (
                  <div className="h-6 w-20 bg-white/[0.05] animate-pulse" />
                ) : technicals?.rsi_14 != null ? (
                  <div className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-[18px] font-semibold text-white">
                      {technicals.rsi_14.toFixed(1)}
                    </span>
                    {technicals.rsi_signal && (
                      <span
                        className={`text-[12px] font-semibold ${
                          technicals.rsi_signal === 'Oversold'
                            ? 'text-[#00E676]'
                            : technicals.rsi_signal === 'Overbought'
                              ? 'text-[#FF5500]'
                              : 'text-[#a8adb8]'
                        }`}
                      >
                        {technicals.rsi_signal}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#767b85]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1.5">Trend</div>
                {technicalsLoading ? (
                  <div className="h-6 w-24 bg-white/[0.05] animate-pulse" />
                ) : technicals?.trend_label ? (
                  <div>
                    <div
                      className={`text-[15px] font-semibold ${
                        technicals.trend_positive ? 'text-[#00E676]' : 'text-[#FF3B30]'
                      }`}
                    >
                      {technicals.trend_label}
                    </div>
                    {(technicals.sma_200 ?? technicals.sma_50) != null && (
                      <div className="text-[12px] text-[#767b85] tabular-nums mt-0.5">
                        MA {formatPrice(technicals.sma_200 ?? technicals.sma_50)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#767b85]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1.5">Volatility (30D)</div>
                {technicalsLoading ? (
                  <div className="h-6 w-20 bg-white/[0.05] animate-pulse" />
                ) : technicals?.volatility_30d != null ? (
                  <div className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-[18px] font-semibold text-white">
                      {technicals.volatility_30d.toFixed(0)}%
                    </span>
                    {technicals.volatility_label && (
                      <span
                        className={`text-[12px] font-semibold ${
                          technicals.volatility_label === 'High'
                            ? 'text-[#FF5500]'
                            : technicals.volatility_label === 'Low'
                              ? 'text-[#00E676]'
                              : 'text-[#a8adb8]'
                        }`}
                      >
                        {technicals.volatility_label}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#767b85]">N/A</div>
                )}
              </div>
            </div>

            {/* Row 2: 1Y Return, 30D Return, 7D Return, 24h Volume */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-white/[0.14] divide-y sm:divide-y-0 divide-x divide-white/[0.14]">
              <div className="p-5 sm:px-8">
                <div className="text-[13px] text-[#767b85] mb-1">
                  {technicals && technicals.days_available < 300 ? 'Period return' : '1Y return'}
                </div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    technicals?.return_1y == null
                      ? 'text-[#767b85]'
                      : technicals.return_1y >= 0
                        ? 'text-[#00E676]'
                        : 'text-[#FF3B30]'
                  }`}
                >
                  {technicalsLoading ? '...' : formatPercent(technicals?.return_1y)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1">30D return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    technicals?.return_30d == null
                      ? 'text-[#767b85]'
                      : technicals.return_30d >= 0
                        ? 'text-[#00E676]'
                        : 'text-[#FF3B30]'
                  }`}
                >
                  {technicalsLoading ? '...' : formatPercent(technicals?.return_30d)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1">7D return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    (asset.price_change_7d ?? 0) >= 0 ? 'text-[#00E676]' : 'text-[#FF3B30]'
                  }`}
                >
                  {formatPercent(asset.price_change_7d)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1">24h volume</div>
                <div className="text-[15px] font-semibold tabular-nums text-white">
                  {formatCompactUsd(asset.volume_24h)}
                </div>
              </div>
            </div>
          </section>

          {/* Compare Providers */}
          {providerComparison.length > 0 && (
            <section>
              <div className="px-5 sm:px-8 py-4 border-b border-white/[0.14]">
                <h2 className="text-[15px] font-semibold text-white">
                  Compare providers for {asset.underlying_ticker}
                </h2>
                <p className="text-[13px] text-[#767b85] mt-0.5">
                  Compare live prices and market depth across providers before you buy.
                </p>
              </div>

              <div className="divide-y divide-white/[0.08]">
                {providerComparison.map(
                  ({ item, isCurrent, isBestPrice, isDeepestLiq, diffPct }) => {
                    const itemClean = getCleanAssetDisplay(item);
                    return (
                      <button
                        key={item.coingecko_id}
                        type="button"
                        onClick={() => handleSelectVariant(item.coingecko_id)}
                        className={`w-full text-left block px-5 sm:px-8 py-4 transition-colors cursor-pointer ${
                          isCurrent ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <AssetAvatar
                              src={item.image_url}
                              symbol={item.symbol}
                              name={item.name}
                              size={30}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[15px] font-semibold text-white">
                                  {itemClean.providerShort}
                                </span>
                                <span className="text-[12px] text-[#767b85] uppercase">
                                  {item.symbol}
                                </span>
                                {isBestPrice && (
                                  <span className="text-[13px] font-semibold text-[#00E676]">
                                    · Lowest price
                                  </span>
                                )}
                                {isDeepestLiq && (
                                  <span className="text-[13px] font-semibold text-[#FF5500]">
                                    · Most liquid
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-6 tabular-nums">
                            <div className="text-right">
                              <div className="text-[15px] font-semibold text-white">
                                {formatPrice(item.price_usd)}
                              </div>
                              <div className="text-[13px] text-[#a8adb8]">
                                {isCurrent
                                  ? 'Currently viewing'
                                  : diffPct < 0
                                    ? `${Math.abs(diffPct).toFixed(2)}% cheaper`
                                    : diffPct > 0
                                      ? `${diffPct.toFixed(2)}% higher`
                                      : 'Same price'}
                              </div>
                            </div>

                            <LiquidityMeter liquidityUsd={item.dex_liquidity_usd} />
                          </div>
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </section>
          )}

          {/* Quiet On-chain Details at the very bottom */}
          <section className="px-5 sm:px-8 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="text-[12px] font-semibold text-[#767b85]">
                On-chain details ({clean.rawSymbol})
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#767b85] tabular-nums">
                <span>Token cap {formatCompactUsd(asset.market_cap)}</span>
                <span>·</span>
                <span>DEX depth {formatCompactUsd(asset.dex_liquidity_usd)}</span>
                <span>·</span>
                <span>{formatDexName(asset.top_dex_name)}</span>
                <span>·</span>
                <span>Supply {formatNumber(asset.circulating_supply)}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyMint()}
                className="te-dashed-slot inline-flex items-center gap-2 px-3 py-1.5 text-[12px] text-[#a8adb8] hover:text-white cursor-pointer"
              >
                <span className="text-[#767b85]">Token ID:</span>
                <span className="tabular-nums">{shortAddress(asset.solana_mint, 6)}</span>
                {copiedMint ? (
                  <Check className="w-3 h-3 text-[#00E676]" />
                ) : (
                  <Copy className="w-3 h-3 text-[#767b85]" />
                )}
              </button>

              <a
                href={solscanUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[#a8adb8]"
              >
                Solana explorer <ExternalLink className="w-3 h-3" />
              </a>

              <a
                href={geckoTerminalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[#a8adb8]"
              >
                Pool analytics <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </section>
        </div>

        {/* Right Order, Prediction Markets & News Column */}
        <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/[0.14]">
          <div>
            {/* Crisp Dark Order Header so the Buy CTA is the sole orange hero */}
            <div className="px-6 py-4 bg-[#0A0A0A] border-b border-white/[0.14] flex items-center justify-between">
              <h2 className="font-pixel text-[15px] font-bold text-white">Buy {clean.displaySymbol}</h2>
              <span className="text-[12px] text-[#a8adb8]">via {clean.providerShort}</span>
            </div>

            <div className="p-6">
              {cheaperPeer && (
                <button
                  type="button"
                  onClick={() => handleSelectVariant(cheaperPeer.peer.coingecko_id)}
                  className="w-full mb-4 px-3.5 py-2.5 border border-[#FF5500] bg-black hover:bg-[#FF5500] text-white hover:text-black flex items-center justify-between text-[13px] font-semibold transition-colors group cursor-pointer"
                >
                  <span>
                    {getCleanAssetDisplay(cheaperPeer.peer).providerShort} is{' '}
                    {cheaperPeer.savePct.toFixed(2)}% cheaper
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#FF5500] group-hover:text-black">
                    Switch <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              )}
              {/* Dashed Order Input Slot */}
              <div className="te-dashed-slot p-4 mb-2.5">
                <div className="flex items-center justify-between text-[13px] text-[#767b85] mb-1.5">
                  <label htmlFor="order-usd-input">Amount (USD)</label>
                  <span className="tabular-nums">
                    {formatPrice(asset.price_usd)} / share
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-pixel text-[26px] text-[#767b85]">$</span>
                  <input
                    id="order-usd-input"
                    type="text"
                    inputMode="decimal"
                    value={usdInput}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                      setUsdInput(cleaned);
                    }}
                    placeholder="0"
                    className="w-full bg-transparent font-pixel text-[30px] text-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Quiet, De-emphasized Estimated Shares */}
              <div className="flex items-center justify-between px-0.5 mb-4 text-[11px] text-[#525761] tabular-nums">
                <span>Est. shares</span>
                <span>
                  {estShares !== null
                    ? `${estShares.toFixed(estShares >= 1 ? 4 : 6)} ${clean.displaySymbol}`
                    : `0 ${clean.displaySymbol}`}
                </span>
              </div>

              {/* Primary Solid Orange Action Block */}
              <a
                href={jupiterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-orange w-full py-3.5 px-5 text-[15px] font-bold flex items-center justify-center gap-2"
              >
                <span>
                  {validUsd > 0
                    ? `Buy $${validUsd.toLocaleString('en-US')} of ${clean.displaySymbol}`
                    : `Buy ${clean.displaySymbol}`}
                </span>
                <ArrowUpRight className="w-4 h-4" />
              </a>

              <p className="mt-3 text-center text-[13px] text-[#767b85]">
                0% Ravee fee · Instant Solana settlement
              </p>
            </div>

            {/* Related Solana-Native Prediction Markets */}
            <div className="border-t border-dashed border-white/[0.22]">
              <div className="px-6 py-3.5 border-b border-white/[0.14] flex items-center justify-between">
                <h3 className="font-pixel text-[13px] text-white">Prediction markets</h3>
                <span className="text-[12px] text-[#767b85]">
                  {predictions[0]?.match_type === 'macro' ? 'Macro' : 'Live'}
                </span>
              </div>

              {predictionsLoading ? (
                <div className="p-6 space-y-4">
                  <div className="h-14 bg-white/[0.04] animate-pulse" />
                  <div className="h-14 bg-white/[0.04] animate-pulse" />
                </div>
              ) : predictions.length === 0 ? (
                <div className="px-6 py-7 text-[13px] text-[#767b85]">
                  No active Solana prediction markets found for {clean.displayName}.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.12]">
                  {predictions.map((pm) => (
                    <PredictionMarketCard key={pm.market_id} market={pm} />
                  ))}
                </div>
              )}
            </div>

            {/* Related Live News */}
            <div className="border-t border-white/[0.14]">
              <div className="px-6 py-3.5 border-b border-white/[0.14] flex items-center justify-between">
                <h3 className="font-pixel text-[13px] text-white">Latest news</h3>
                <span className="text-[12px] text-[#767b85]">{clean.displaySymbol}</span>
              </div>

              {newsLoading ? (
                <div className="p-6 space-y-4">
                  <div className="h-12 bg-white/[0.04] animate-pulse" />
                  <div className="h-12 bg-white/[0.04] animate-pulse" />
                </div>
              ) : newsItems.length === 0 ? (
                <div className="px-6 py-7 text-[13px] text-[#767b85]">
                  No recent headlines found for {clean.displayName}.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.12]">
                  {newsItems.map((item) => (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block px-6 py-4 hover:bg-white/[0.04] transition-colors group"
                    >
                      <div className="text-[14px] font-medium text-white group-hover:text-[#FF5500] leading-snug transition-colors mb-2 line-clamp-3">
                        {item.title}
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-[#767b85]">
                        <span className="truncate max-w-[180px]">{item.source}</span>
                        <span className="inline-flex items-center gap-1 shrink-0 tabular-nums group-hover:text-white transition-colors">
                          {formatRelativeTime(item.published_at)}
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
