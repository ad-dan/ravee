'use client';

import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { fetchAssetChart, fetchAssetDetail } from '@/lib/api';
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
import { AssetAvatar } from './AssetAvatar';
import { LiquidityMeter } from './LiquidityMeter';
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

const QUICK_AMOUNTS = [50, 250, 1000, 5000];

export function AssetDetailView({ id }: AssetDetailViewProps) {
  const [range, setRange] = useState<ChartRange>('7');
  const [scrubPoint, setScrubPoint] = useState<ScrubPoint | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [usdInput, setUsdInput] = useState('250');

  const { isWatched, toggle: toggleWatch } = useWatchlist();

  const {
    data: detail,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['ravee-asset', id],
    queryFn: () => fetchAssetDetail(id),
    staleTime: 30_000,
  });

  const asset = detail?.asset;
  const peers = detail?.peers ?? [];

  const { data: chartData, isLoading: chartLoading } = useQuery({
    queryKey: ['ravee-chart', asset?.coingecko_id ?? id, range],
    queryFn: () =>
      fetchAssetChart(asset?.coingecko_id ?? id, range, asset?.sparkline_7d),
    enabled: Boolean(asset),
    staleTime: 60_000,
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
    const bestPrice = Math.min(...all.map((a) => a.price_usd ?? Infinity));
    const maxLiq = Math.max(...all.map((a) => a.dex_liquidity_usd ?? 0));
    const basePrice = asset.price_usd ?? bestPrice;

    return all
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
      .map((item) => {
        const diffPct =
          basePrice > 0 && item.price_usd !== null
            ? ((item.price_usd - basePrice) / basePrice) * 100
            : 0;
        return {
          item,
          isCurrent: item.coingecko_id === asset.coingecko_id,
          isBestPrice: item.price_usd === bestPrice,
          isDeepestLiq: maxLiq > 0 && item.dex_liquidity_usd === maxLiq,
          diffPct,
        };
      });
  }, [asset, peers]);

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
    const text = `${asset.symbol.toUpperCase()} (${asset.issuer}) is ${formatPrice(asset.price_usd)} (${formatPercent(asset.price_change_24h)} today) on Solana. View on Ravee: ${url}`;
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
                symbol={asset.symbol}
                name={asset.name}
                size={44}
              />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <h1 className="font-pixel text-[24px] sm:text-[30px] tracking-[-0.02em] leading-[1.1] text-white">
                    {asset.name}
                  </h1>
                  <span className="text-[15px] font-medium text-[#767b85] uppercase">
                    {asset.symbol}
                  </span>
                </div>
                <p className="text-[14px] text-[#a8adb8] mt-1">
                  Provided by {asset.issuer} · {catMeta.label}
                  {asset.underlying_ticker ? ` · Tracks ${asset.underlying_ticker}` : ''}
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

          {/* Key Numbers Grid */}
          <section>
            <div className="px-5 sm:px-8 py-4 border-b border-white/[0.14]">
              <h2 className="text-[15px] font-semibold text-white">Key numbers</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-white/[0.14]">
              <div className="p-5 sm:px-8">
                <div className="text-[13px] text-[#767b85] mb-1.5">Market cap</div>
                <div className="text-[18px] font-semibold tabular-nums text-white">
                  {formatCompactUsd(asset.market_cap)}
                </div>
              </div>
              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1.5">24h volume</div>
                <div className="text-[18px] font-semibold tabular-nums text-white">
                  {formatCompactUsd(asset.volume_24h)}
                </div>
              </div>
              <div className="p-5 sm:px-6">
                <div
                  className="text-[13px] text-[#767b85] mb-1.5"
                  title="How much can be traded right now with minimal price impact"
                >
                  Available to trade
                </div>
                <div className="pt-0.5">
                  <LiquidityMeter liquidityUsd={asset.dex_liquidity_usd} />
                </div>
              </div>
              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1.5">Main exchange</div>
                <div className="text-[17px] font-semibold text-white">
                  {formatDexName(asset.top_dex_name)}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-white/[0.14] divide-y sm:divide-y-0 divide-x divide-white/[0.14]">
              <div className="p-5 sm:px-8">
                <div className="text-[13px] text-[#767b85] mb-1">Past hour</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    (asset.price_change_1h ?? 0) >= 0 ? 'text-[#00E676]' : 'text-[#FF3B30]'
                  }`}
                >
                  {formatPercent(asset.price_change_1h)}
                </div>
              </div>
              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1">Past 7 days</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    (asset.price_change_7d ?? 0) >= 0 ? 'text-[#00E676]' : 'text-[#FF3B30]'
                  }`}
                >
                  {formatPercent(asset.price_change_7d)}
                </div>
              </div>
              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1">Solana 24h volume</div>
                <div className="text-[15px] font-medium tabular-nums text-[#a8adb8]">
                  {formatCompactUsd(asset.dex_volume_24h)}
                </div>
              </div>
              <div className="p-5 sm:px-6">
                <div className="text-[13px] text-[#767b85] mb-1">Circulating supply</div>
                <div className="text-[15px] font-medium tabular-nums text-[#a8adb8]">
                  {formatNumber(asset.circulating_supply)}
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
                  ({ item, isCurrent, isBestPrice, isDeepestLiq, diffPct }) => (
                    <Link
                      key={item.coingecko_id}
                      href={`/asset/${item.coingecko_id}`}
                      className={`block px-5 sm:px-8 py-4 transition-colors ${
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
                              <span className="text-[15px] font-semibold text-white uppercase">
                                {item.symbol}
                              </span>
                              <span className="text-[13px] text-[#a8adb8]">
                                {item.issuer}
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
                    </Link>
                  )
                )}
              </div>
            </section>
          )}

          {/* On-chain verification */}
          <section className="px-5 sm:px-8 py-6">
            <h2 className="text-[15px] font-semibold text-white mb-4">
              On-chain verification
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleCopyMint()}
                className="te-dashed-slot inline-flex items-center gap-2 px-4 py-2 text-[13px] text-white cursor-pointer"
              >
                <span className="text-[#767b85]">Token ID:</span>
                <span className="tabular-nums">{shortAddress(asset.solana_mint, 6)}</span>
                {copiedMint ? (
                  <Check className="w-3.5 h-3.5 text-[#00E676]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#767b85]" />
                )}
              </button>

              <a
                href={solscanUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px]"
              >
                Solana explorer <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <a
                href={geckoTerminalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px]"
              >
                Pool analytics <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </section>
        </div>

        {/* Right Sticky Order Column */}
        <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/[0.14]">
          <div className="lg:sticky lg:top-0">
            {/* Bold Solid Orange Header Block */}
            <div className="px-6 py-4 bg-[#FF5500] text-black flex items-center justify-between">
              <h2 className="font-pixel text-[15px] font-bold">Buy {asset.symbol.toUpperCase()}</h2>
              <span className="text-[13px] font-semibold">24/7 live</span>
            </div>

            <div className="p-6">
              {/* Dashed Order Input Slot */}
              <div className="te-dashed-slot p-4 mb-4">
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

              {/* Sharp Connected Preset Strip */}
              <div className="grid grid-cols-4 border border-white/[0.2] divide-x divide-white/[0.2] mb-5">
                {QUICK_AMOUNTS.map((amt) => {
                  const selected = validUsd === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setUsdInput(String(amt))}
                      className={`py-2 text-[13px] font-semibold tabular-nums transition-colors cursor-pointer ${
                        selected
                          ? 'bg-white text-black'
                          : 'bg-black text-[#a8adb8] hover:text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      ${amt >= 1000 ? `${amt / 1000}k` : amt}
                    </button>
                  );
                })}
              </div>

              {/* Estimated Shares */}
              <div className="flex items-center justify-between py-3.5 mb-5 border-y border-white/[0.14] text-[15px] tabular-nums">
                <span className="text-[#767b85]">Est. shares</span>
                <span className="font-semibold text-white">
                  {estShares !== null
                    ? `${estShares.toFixed(estShares >= 1 ? 4 : 6)} ${asset.symbol.toUpperCase()}`
                    : `0 ${asset.symbol.toUpperCase()}`}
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
                    ? `Buy $${validUsd.toLocaleString('en-US')} of ${asset.symbol.toUpperCase()}`
                    : `Buy ${asset.symbol.toUpperCase()}`}
                </span>
                <ArrowUpRight className="w-4 h-4" />
              </a>

              <p className="mt-3 text-center text-[13px] text-[#767b85]">
                Opens Jupiter · 0% Ravee fee
              </p>

              <div className="mt-6 pt-5 border-t border-white/[0.14] space-y-2.5 text-[13px]">
                <div className="flex items-center justify-between">
                  <span className="text-[#767b85]">Provider</span>
                  <span className="text-white font-medium">{asset.issuer}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#767b85]">Category</span>
                  <span className="text-white font-medium">{catMeta.label}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#767b85]">Main exchange</span>
                  <span className="text-white font-medium">
                    {formatDexName(asset.top_dex_name)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#767b85]">Trading hours</span>
                  <span className="text-[#00E676] font-semibold">Open 24/7</span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
