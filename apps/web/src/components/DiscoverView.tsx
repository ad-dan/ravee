'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  groupAssetsByUnderlying,
  type GroupedRwaAsset,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import {
  Search,
  Star,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Terminal,
  Plus,
  Flame,
  X,
} from 'lucide-react';
import {
  fetchAssetChart,
  fetchAssets,
  fetchOverview,
  fetchPulseItems,
} from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatPercent,
  formatPrice,
  getMarketClockStatus,
  type MarketClockStatus,
} from '@/lib/format';
import { useWatchlist } from '@/hooks/useWatchlist';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';
import { CustomSelect } from './CustomSelect';
import { LiquidityMeter } from './LiquidityMeter';
import {
  ScrubbablePriceChart,
  type ChartRange,
  type ScrubPoint,
} from './ScrubbablePriceChart';
import {
  CategoryIcon,
  ChangePill,
  HardwareEmptyState,
} from './ui/Primitives';

type SortKey =
  | 'volume_24h'
  | 'price_change_24h'
  | 'price_change_7d'
  | 'price_usd'
  | 'dex_liquidity_usd';

function getGroupVolume24h(g: GroupedRwaAsset): number {
  if (g.providers.length > 1) {
    return g.providers.reduce((sum, p) => sum + (p.volume_24h ?? 0), 0);
  }
  return g.primary.volume_24h ?? 0;
}

const CATEGORIES: RwaCategory[] = ['stocks', 'etfs', 'treasuries', 'commodities'];

const HERO_RANGE_LABELS: Record<ChartRange, string> = {
  '1': 'past 24 hours',
  '7': 'past 7 days',
  '30': 'past 30 days',
  '90': 'past 90 days',
};

function formatNewsAge(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function buildSparklineFallback(sparkline?: number[]): [number, number][] {
  const spark = Array.isArray(sparkline)
    ? sparkline.filter((v) => typeof v === 'number' && Number.isFinite(v))
    : [];
  if (spark.length < 2) return [];
  const now = Date.now();
  const spanMs = 7 * 24 * 60 * 60 * 1000;
  const step = spanMs / (spark.length - 1);
  return spark.map((p, idx) => [Math.round(now - spanMs + idx * step), p]);
}

export function DiscoverView() {
  const router = useRouter();
  const { openCommandPalette, openCopilot } = useUI();

  const [category, setCategory] = useState<RwaCategory | 'all'>('all');
  const [issuerFilter, setIssuerFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('volume_24h');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [tickerMode, setTickerMode] = useState<'movers' | 'gainers'>('movers');
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [heroRange, setHeroRange] = useState<ChartRange>('7');
  const [heroScrub, setHeroScrub] = useState<ScrubPoint | null>(null);
  const [showAllWatched, setShowAllWatched] = useState(false);
  const [clock, setClock] = useState<MarketClockStatus | null>(null);

  const {
    ids: watchlistIds,
    isWatched,
    toggle: toggleWatch,
    seedIfEmpty,
    syncedWithWallet,
  } = useWatchlist();

  useEffect(() => {
    setClock(getMarketClockStatus());
    const id = setInterval(() => setClock(getMarketClockStatus()), 60_000);
    return () => clearInterval(id);
  }, []);

  const { data: overview, isLoading: overviewLoading } = useQuery({
    queryKey: ['ravee-overview'],
    queryFn: fetchOverview,
    staleTime: 120_000,
  });

  const { data: allAssets = [], isLoading: assetsLoading } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 120_000,
  });

  const { data: newsFeed = [], isLoading: newsLoading } = useQuery({
    queryKey: ['ravee-pulse-news'],
    queryFn: () => fetchPulseItems({ kind: 'news', limit: 12 }),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (allAssets.length > 0) {
      seedIfEmpty(allAssets);
    }
  }, [allAssets, seedIfEmpty]);

  const allGroups = useMemo(() => groupAssetsByUnderlying(allAssets), [allAssets]);

  const featuredGroups = useMemo(() => {
    if (allGroups.length === 0) return [];
    const byDepth = [...allGroups].sort(
      (a, b) =>
        b.totalMarketCap +
        b.totalLiquidityUsd * 5 -
        (a.totalMarketCap + a.totalLiquidityUsd * 5)
    );
    const wanted = ['NVDA', 'SPY', 'TSLA', 'XAU', 'USDY', 'AAPL', 'QQQ'];
    const picked: GroupedRwaAsset[] = [];

    for (const sym of wanted) {
      if (picked.length >= 5) break;
      const match = byDepth.find((g) => {
        const clean = getCleanAssetDisplay(g.primary);
        return (
          clean.displaySymbol === sym &&
          Array.isArray(g.primary.sparkline_7d) &&
          g.primary.sparkline_7d.length > 5 &&
          !picked.some((p) => p.key === g.key)
        );
      });
      if (match) picked.push(match);
    }

    for (const g of byDepth) {
      if (picked.length >= 5) break;
      if (
        Array.isArray(g.primary.sparkline_7d) &&
        g.primary.sparkline_7d.length > 5 &&
        !picked.some((p) => p.key === g.key)
      ) {
        picked.push(g);
      }
    }
    return picked;
  }, [allGroups]);

  const heroGroup = useMemo(() => {
    if (featuredGroups.length === 0) return allGroups[0] ?? null;
    if (selectedHeroId) {
      const found = featuredGroups.find((g) => g.primary.coingecko_id === selectedHeroId);
      if (found) return found;
    }
    return featuredGroups[0];
  }, [featuredGroups, allGroups, selectedHeroId]);

  const heroAsset = heroGroup?.primary ?? null;
  const heroClean = heroAsset ? getCleanAssetDisplay(heroAsset) : null;

  const { data: heroChartData, isLoading: heroChartLoading } = useQuery({
    queryKey: ['ravee-chart', heroAsset?.coingecko_id ?? 'none', heroRange],
    queryFn: () =>
      fetchAssetChart(heroAsset!.coingecko_id, heroRange, heroAsset?.sparkline_7d),
    enabled: Boolean(heroAsset),
    staleTime: 180_000,
  });

  const heroChartPrices = useMemo<[number, number][]>(() => {
    if (heroChartData?.prices && heroChartData.prices.length > 1) {
      return heroChartData.prices;
    }
    if (heroRange === '7' && heroAsset?.sparkline_7d) {
      return buildSparklineFallback(heroAsset.sparkline_7d);
    }
    return [];
  }, [heroChartData?.prices, heroRange, heroAsset?.sparkline_7d]);

  const heroDisplay = useMemo(() => {
    if (!heroAsset) return null;
    const basePrice = heroChartPrices.length > 0 ? heroChartPrices[0][1] : null;
    const currentPrice = heroScrub?.price ?? heroAsset.price_usd;
    let deltaPct =
      heroRange === '7'
        ? heroAsset.price_change_7d ?? heroAsset.price_change_24h
        : heroAsset.price_change_24h;
    let deltaUsd: number | null = null;

    if (currentPrice !== null && basePrice !== null && basePrice > 0) {
      deltaUsd = currentPrice - basePrice;
      deltaPct = ((currentPrice - basePrice) / basePrice) * 100;
    }

    const label = heroScrub
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(heroScrub.timestamp))
      : HERO_RANGE_LABELS[heroRange];

    return {
      price: currentPrice,
      deltaUsd,
      deltaPct,
      label,
      isUp: (deltaPct ?? 0) >= 0,
    };
  }, [heroAsset, heroChartPrices, heroScrub, heroRange]);

  const issuers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of allAssets) {
      counts.set(a.issuer, (counts.get(a.issuer) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [allAssets]);

  const visibleRows = useMemo<GroupedRwaAsset[]>(() => {
    const q = search.trim().toLowerCase();
    const base: GroupedRwaAsset[] =
      issuerFilter === 'all'
        ? allGroups
        : allAssets.map((a) => ({
            key: a.coingecko_id,
            primary: a,
            providers: [a],
            cheaperAlternative: null,
            totalLiquidityUsd: a.dex_liquidity_usd ?? 0,
            totalMarketCap: a.market_cap ?? 0,
          }));

    const filtered = base.filter((row) => {
      const a = row.primary;
      if (category !== 'all' && a.category !== category) return false;
      if (issuerFilter !== 'all' && a.issuer !== issuerFilter) return false;
      if (q) {
        const clean = getCleanAssetDisplay(a);
        const match =
          clean.displayName.toLowerCase().includes(q) ||
          clean.displaySymbol.toLowerCase().includes(q) ||
          row.providers.some(
            (p) =>
              p.symbol.toLowerCase().includes(q) ||
              p.name.toLowerCase().includes(q) ||
              p.issuer.toLowerCase().includes(q) ||
              p.solana_mint.toLowerCase().includes(q)
          );
        if (!match) return false;
      }
      return true;
    });

    const mult = sortDir === 'desc' ? -1 : 1;
    return [...filtered].sort((a, b) => {
      const getVal = (g: GroupedRwaAsset): number | null => {
        if (sortBy === 'volume_24h') {
          const v = getGroupVolume24h(g);
          return v > 0 ? v : null;
        }
        if (sortBy === 'dex_liquidity_usd') {
          return g.totalLiquidityUsd > 0 ? g.totalLiquidityUsd : null;
        }
        return g.primary[sortBy];
      };
      const av = getVal(a);
      const bv = getVal(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return (av - bv) * mult;
    });
  }, [allGroups, allAssets, category, issuerFilter, search, sortBy, sortDir]);

  const tickerItems = useMemo(() => {
    const priced = allGroups.filter(
      (g) =>
        g.primary.price_usd !== null &&
        g.primary.price_usd > 0 &&
        g.primary.price_change_24h !== null &&
        Number.isFinite(g.primary.price_change_24h)
    );
    const liquid = priced.filter((g) => getGroupVolume24h(g) >= 25_000);
    const pool = liquid.length >= 8 ? liquid : priced;

    if (tickerMode === 'gainers') {
      return [...pool]
        .filter((g) => (g.primary.price_change_24h ?? 0) > 0)
        .sort((a, b) => (b.primary.price_change_24h ?? 0) - (a.primary.price_change_24h ?? 0))
        .slice(0, 14);
    }

    return [...pool]
      .sort(
        (a, b) =>
          Math.abs(b.primary.price_change_24h ?? 0) -
          Math.abs(a.primary.price_change_24h ?? 0)
      )
      .slice(0, 14);
  }, [allGroups, tickerMode]);

  const assetById = useMemo(() => {
    const map = new Map<string, RwaAsset>();
    for (const a of allAssets) map.set(a.coingecko_id, a);
    return map;
  }, [allAssets]);

  const watchedAssets = useMemo(() => {
    return watchlistIds
      .map((id) => assetById.get(id))
      .filter((a): a is RwaAsset => Boolean(a));
  }, [assetById, watchlistIds]);

  const hottestNews = useMemo(() => {
    const sevRank: Record<string, number> = { high: 3, notable: 2, info: 1 };
    return [...newsFeed]
      .sort((a, b) => {
        const sr = (sevRank[b.severity] ?? 0) - (sevRank[a.severity] ?? 0);
        if (sr !== 0) return sr;
        return Date.parse(b.created_at) - Date.parse(a.created_at);
      })
      .slice(0, 4);
  }, [newsFeed]);

  const handleSort = (col: SortKey) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const renderSortIcon = (col: SortKey) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3.5 h-3.5 opacity-55" />;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3.5 h-3.5 text-[#FF4F00]" />
    ) : (
      <ArrowUp className="w-3.5 h-3.5 text-[#FF4F00]" />
    );
  };

  const resetFilters = () => {
    setCategory('all');
    setIssuerFilter('all');
    setSearch('');
  };

  const visibleWatched = showAllWatched ? watchedAssets : watchedAssets.slice(0, 6);

  return (
    <div className="w-full min-w-0">
      {/* 1. Market Ticker Strip */}
      {tickerItems.length > 0 && (
        <div className="ravee-ticker-wrap h-[40px] border-b border-white/[0.11] bg-[#060607] flex items-stretch overflow-x-clip">
          <button
            type="button"
            onClick={() =>
              setTickerMode((m) => (m === 'movers' ? 'gainers' : 'movers'))
            }
            title="Switch ticker feed between Top Movers and Top Gainers"
            className="px-3.5 sm:px-5 border-r border-white/[0.11] bg-[#0B0C0E] hover:bg-[#111317] flex items-center gap-2 shrink-0 z-10 cursor-pointer transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-[#00DC82] te-led-pulse" />
            <span className="font-pixel text-[11px] font-bold text-[#F5F5F7] tracking-wide whitespace-nowrap">
              {tickerMode === 'movers' ? 'TOP MOVERS' : 'TOP GAINERS'}
            </span>
          </button>

          <div className="flex-1 overflow-hidden flex items-center min-w-0">
            <div className="ravee-ticker-track">
              {[...tickerItems, ...tickerItems].map((g, idx) => {
                const clean = getCleanAssetDisplay(g.primary);
                const ticker = clean.displaySymbol === 'XAU' ? 'GOLD' : clean.displaySymbol;
                const chg = g.primary.price_change_24h ?? 0;
                const up = chg >= 0;
                return (
                  <Link
                    key={`${g.key}-${idx}`}
                    href={`/asset/${getAssetRouteSlug(g.primary)}`}
                    className="h-[40px] px-4 border-r border-white/[0.08] inline-flex items-center gap-2.5 text-[12.5px] tabular-nums hover:bg-[#111317] transition-colors group shrink-0"
                  >
                    <span className="font-semibold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors uppercase">
                      {ticker}
                    </span>
                    <span className="text-[#A1A7B3]">
                      {formatPrice(g.primary.price_usd)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 font-semibold ${
                        up ? 'text-[#00DC82]' : 'text-[#FF453A]'
                      }`}
                    >
                      <span aria-hidden="true" className="text-[8px]">
                        {up ? '▲' : '▼'}
                      </span>
                      {formatPercent(chg)}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 2. Compact Telemetry & Action Strip */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-4 sm:px-8 py-3 lg:py-0 lg:h-[60px] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-5 sm:gap-7 flex-wrap tabular-nums text-[13px]">
          <div className="flex items-center gap-2">
            <span className="text-[#7C8391]">24h volume</span>
            <span className="text-[#F5F5F7] font-semibold">
              {overviewLoading ? '…' : formatCompactUsd(overview?.total_volume_24h)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[#7C8391]">DEX depth</span>
            <span className="text-[#F5F5F7] font-semibold">
              {overviewLoading ? '…' : formatCompactUsd(overview?.total_dex_liquidity)}
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2">
            <span className="text-[#7C8391]">Markets</span>
            <span className="text-[#FF4F00] font-semibold">
              {allGroups.length > 0 ? `${allGroups.length} live` : 'Live'}
            </span>
          </div>

          {clock && (
            <div className="hidden xl:flex items-center gap-2 pl-4 border-l border-white/[0.11]">
              <span
                className={`w-2 h-2 rounded-full ${
                  clock.nyseOpen ? 'bg-[#00DC82]' : 'bg-[#FF4F00]'
                }`}
              />
              <span className="text-[#A1A7B3]">
                {clock.nyseOpen
                  ? 'NYSE open · Solana 24/7'
                  : 'NYSE after hours · Solana 24/7'}
              </span>
            </div>
          )}
        </div>

        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openCommandPalette}
            className="inline-flex items-center gap-3 px-3.5 py-1.5 te-dashed-slot text-[13px] text-[#A1A7B3] hover:text-[#F5F5F7] cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-[#FF4F00]" />
            <span>Search all markets</span>
            <span className="te-keycap">⌘K</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openCopilot({
                initialPrompt:
                  'Summarize today’s biggest Solana RWA moves and best execution spreads.',
              })
            }
            className="te-btn-outline inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-semibold cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#FF4F00]" />
            <span>Ask Copilot</span>
            <span className="te-keycap">⌘J</span>
          </button>
        </div>
      </div>

      {/* 3. Main 12-Column Market Stage: Featured Instrument + Watchlist & Spreads */}
      <section className="grid grid-cols-1 xl:grid-cols-12 border-b border-white/[0.11]">
        {/* Left: Featured Asset Interactive Instrument */}
        <div className="xl:col-span-8 flex flex-col justify-between min-w-0 bg-[#060607]">
          {/* Featured Channel Selector */}
          {featuredGroups.length > 0 && (
            <div className="border-b border-white/[0.11] bg-[#08090B] flex items-stretch overflow-x-auto divide-x divide-white/[0.11]">
              {featuredGroups.map((g) => {
                const active = heroAsset?.coingecko_id === g.primary.coingecko_id;
                const clean = getCleanAssetDisplay(g.primary);
                const label = clean.displaySymbol === 'XAU' ? 'GOLD' : clean.displaySymbol;
                const chg = g.primary.price_change_24h;
                const up = (chg ?? 0) >= 0;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setSelectedHeroId(g.primary.coingecko_id);
                      setHeroScrub(null);
                    }}
                    className={`relative px-4 sm:px-5 py-3 flex items-center gap-2.5 text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-[#060607] text-[#F5F5F7]'
                        : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7] hover:bg-[#0B0C0E]'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-0 inset-x-0 h-[2.5px] bg-[#FF4F00]"
                      />
                    )}
                    <span>{label}</span>
                    {chg !== null && (
                      <span
                        className={`text-[12px] tabular-nums ${
                          up ? 'text-[#00DC82]' : 'text-[#FF453A]'
                        }`}
                      >
                        {formatPercent(chg)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Hero Asset Stage Content */}
          <div className="p-5 sm:p-8 flex-1 flex flex-col justify-between">
            {heroAsset && heroClean && heroDisplay ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 mb-6">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <Link
                      href={`/asset/${getAssetRouteSlug(heroAsset)}`}
                      className="shrink-0 mt-0.5"
                    >
                      <AssetAvatar
                        src={heroAsset.image_url}
                        symbol={heroClean.displaySymbol}
                        name={heroClean.displayName}
                        size={44}
                      />
                    </Link>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <Link
                          href={`/asset/${getAssetRouteSlug(heroAsset)}`}
                          className="group inline-flex items-baseline gap-2.5 min-w-0"
                        >
                          <h1 className="font-pixel text-[24px] sm:text-[30px] font-bold tracking-[-0.02em] leading-[1.1] text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors">
                            {heroClean.displayName}
                          </h1>
                          <span className="text-[14px] font-semibold text-[#7C8391] uppercase">
                            {heroClean.displaySymbol}
                          </span>
                        </Link>

                        <button
                          type="button"
                          onClick={() => toggleWatch(heroAsset.coingecko_id)}
                          aria-label={
                            isWatched(heroAsset.coingecko_id)
                              ? `Remove ${heroClean.displayName} from watchlist`
                              : `Add ${heroClean.displayName} to watchlist`
                          }
                          className="p-1.5 border border-white/[0.14] hover:border-[#FF4F00] bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#FF4F00] transition-colors cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              isWatched(heroAsset.coingecko_id)
                                ? 'fill-[#FF4F00] text-[#FF4F00]'
                                : ''
                            }`}
                          />
                        </button>
                      </div>

                      <p className="text-[13.5px] text-[#A1A7B3] mt-1">
                        {CATEGORY_META[heroAsset.category].label} · Deepest Solana pool via{' '}
                        <span className="text-[#F5F5F7] font-medium">
                          {heroClean.providerShort}
                        </span>
                        {heroGroup && heroGroup.providers.length > 1
                          ? ` (${heroGroup.providers.length} providers)`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="sm:text-right tabular-nums shrink-0">
                    <div className="font-pixel text-[38px] sm:text-[50px] font-bold tracking-[-0.03em] leading-none text-[#F5F5F7]">
                      {formatPrice(heroDisplay.price)}
                    </div>
                    <div className="mt-2 flex sm:justify-end items-center gap-2 text-[14px]">
                      <span
                        className={`font-semibold inline-flex items-center gap-1 ${
                          heroDisplay.isUp ? 'text-[#00DC82]' : 'text-[#FF453A]'
                        }`}
                      >
                        <span aria-hidden="true" className="text-[9px]">
                          {heroDisplay.isUp ? '▲' : '▼'}
                        </span>
                        {heroDisplay.deltaUsd !== null
                          ? `${heroDisplay.deltaUsd >= 0 ? '+' : '-'}${formatPrice(Math.abs(heroDisplay.deltaUsd))} (${formatPercent(heroDisplay.deltaPct)})`
                          : formatPercent(heroDisplay.deltaPct)}
                      </span>
                      <span className="text-[#7C8391]">{heroDisplay.label}</span>
                    </div>
                  </div>
                </div>

                <ScrubbablePriceChart
                  prices={heroChartPrices}
                  loading={heroChartLoading && heroChartPrices.length < 2}
                  range={heroRange}
                  onRangeChange={(r) => {
                    setHeroRange(r);
                    setHeroScrub(null);
                  }}
                  onScrub={setHeroScrub}
                  heightClass="h-[220px] sm:h-[260px]"
                />

                {/* Bottom Action & Telemetry Bar */}
                <div className="mt-6 pt-5 border-t border-white/[0.11] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-5 sm:gap-7 flex-wrap tabular-nums text-[13px]">
                    <div>
                      <span className="text-[#7C8391]">24h vol </span>
                      <span className="text-[#F5F5F7] font-semibold ml-1">
                        {formatCompactUsd(
                          heroGroup ? getGroupVolume24h(heroGroup) : heroAsset.volume_24h
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[#7C8391]">DEX depth</span>
                      <LiquidityMeter liquidityUsd={heroAsset.dex_liquidity_usd} />
                    </div>

                    <div>
                      <span className="text-[#7C8391]">Today </span>
                      <span
                        className={`font-semibold ml-1 ${
                          (heroAsset.price_change_24h ?? 0) >= 0
                            ? 'text-[#00DC82]'
                            : 'text-[#FF453A]'
                        }`}
                      >
                        {formatPercent(heroAsset.price_change_24h)}
                      </span>
                    </div>
                  </div>

                  <Link
                    href={`/asset/${getAssetRouteSlug(heroAsset)}`}
                    className="te-btn-orange inline-flex items-center justify-center gap-2 px-6 py-3 text-[14px] font-bold shrink-0"
                  >
                    <span>Trade {heroClean.displaySymbol}</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </Link>
                </div>
              </>
            ) : (
              <div className="h-[390px] flex flex-col justify-between py-2">
                <div className="flex justify-between gap-4">
                  <div className="h-10 w-52 ravee-skeleton" />
                  <div className="h-12 w-40 ravee-skeleton" />
                </div>
                <div className="h-[220px] w-full ravee-skeleton" />
                <div className="h-10 w-full ravee-skeleton" />
              </div>
            )}
          </div>
        </div>

        {/* Right: Watchlist + Hottest News */}
        <aside className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-white/[0.11] flex flex-col bg-[#060607]">
          {/* Watchlist Panel */}
          <div className="flex-1 flex flex-col">
            <div className="px-5 py-3.5 te-panel-header flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 fill-[#FF4F00] text-[#FF4F00]" />
                <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                  Watchlist
                </h2>
                <span className="text-[12px] text-[#7C8391] tabular-nums">
                  ({watchedAssets.length})
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11.5px] text-[#7C8391]">
                  {syncedWithWallet ? 'Wallet synced' : 'Saved locally'}
                </span>
                <button
                  type="button"
                  onClick={openCommandPalette}
                  aria-label="Add asset to watchlist"
                  className="inline-flex items-center gap-1 px-2 py-1 border border-white/[0.16] hover:border-[#FF4F00] text-[11.5px] font-semibold text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3 text-[#FF4F00]" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06] flex-1">
              {watchedAssets.length === 0 ? (
                <HardwareEmptyState
                  variant="watchlist"
                  title="Your watchlist is empty"
                  description="Star any stock, ETF, treasury, or commodity to monitor live prices here."
                  action={
                    <button
                      type="button"
                      onClick={openCommandPalette}
                      className="te-btn-outline px-4 py-2 text-[13px] font-semibold cursor-pointer"
                    >
                      Find assets
                    </button>
                  }
                />
              ) : (
                visibleWatched.map((asset) => {
                  const clean = getCleanAssetDisplay(asset);
                  const up = (asset.price_change_24h ?? 0) >= 0;
                  return (
                    <div
                      key={asset.coingecko_id}
                      onClick={() => router.push(`/asset/${getAssetRouteSlug(asset)}`)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          router.push(`/asset/${getAssetRouteSlug(asset)}`);
                        }
                      }}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#0B0C0E] transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <AssetAvatar
                          src={asset.image_url}
                          symbol={clean.displaySymbol}
                          name={clean.displayName}
                          size={28}
                        />
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors truncate">
                            {clean.displayName}
                          </div>
                          <div className="text-[12px] text-[#7C8391] truncate">
                            {clean.displaySymbol} · {clean.providerShort}
                          </div>
                        </div>
                      </div>

                      <div className="hidden sm:block shrink-0">
                        <Sparkline
                          data={asset.sparkline_7d}
                          positive={up}
                          width={48}
                          height={20}
                          strokeWidth={1.35}
                          showFill={false}
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right tabular-nums">
                          <div className="text-[14px] font-semibold text-[#F5F5F7]">
                            {formatPrice(asset.price_usd)}
                          </div>
                          <div
                            className={`text-[12px] font-semibold ${
                              up ? 'text-[#00DC82]' : 'text-[#FF453A]'
                            }`}
                          >
                            {formatPercent(asset.price_change_24h)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleWatch(asset.coingecko_id);
                          }}
                          title="Remove from watchlist"
                          aria-label={`Remove ${clean.displayName} from watchlist`}
                          className="p-1.5 text-[#7C8391] hover:text-[#FF4F00] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {watchedAssets.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllWatched((v) => !v)}
                className="w-full py-2.5 border-t border-white/[0.08] text-[12px] font-semibold text-[#A1A7B3] hover:text-[#F5F5F7] hover:bg-[#0B0C0E] transition-colors cursor-pointer"
              >
                {showAllWatched
                  ? 'Show top 6'
                  : `Show all ${watchedAssets.length} watched`}
              </button>
            )}
          </div>

          {/* Hottest News */}
          <div className="border-t border-white/[0.11]">
            <div className="px-5 py-3.5 bg-[#0B0C0E] border-b border-white/[0.11] border-l-[3px] border-l-[#FF4F00] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#FF4F00]" />
                <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                  Hottest news
                </h2>
              </div>
              <Link
                href="/pulse"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#FF4F00] hover:underline"
              >
                <span>All pulse</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {newsLoading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 ravee-skeleton" />
                ))}
              </div>
            ) : hottestNews.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-[#7C8391]">
                No live headlines right now.{' '}
                <Link href="/pulse" className="text-[#FF4F00] hover:underline">
                  Open Pulse wire
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {hottestNews.map((item) => {
                  const metrics = (item.metrics ?? {}) as Record<string, unknown>;
                  const source =
                    typeof metrics.source === 'string' && metrics.source
                      ? metrics.source
                      : 'Market Wire';
                  const url = typeof metrics.url === 'string' ? metrics.url : null;
                  const sentiment =
                    typeof metrics.sentiment === 'string' ? metrics.sentiment : null;
                  const seenSymbols = new Set<string>();
                  const related = (item.related_asset_ids ?? [])
                    .map((id) => assetById.get(id))
                    .filter((a): a is RwaAsset => {
                      if (!a) return false;
                      const sym = getCleanAssetDisplay(a).displaySymbol;
                      if (seenSymbols.has(sym)) return false;
                      seenSymbols.add(sym);
                      return true;
                    })
                    .slice(0, 2);

                  const body = (
                    <>
                      <div className="flex items-center justify-between gap-2 mb-1.5 text-[11.5px]">
                        <div className="flex items-center gap-2 min-w-0">
                          {sentiment && sentiment !== 'neutral' && (
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                sentiment === 'bullish'
                                  ? 'bg-[#00DC82]'
                                  : 'bg-[#FF453A]'
                              }`}
                            />
                          )}
                          <span className="font-semibold text-[#FF4F00] truncate">
                            {source}
                          </span>
                          {item.severity === 'high' && (
                            <span className="px-1.5 py-0.5 bg-[#FF453A]/12 border border-[#FF453A]/30 text-[#FF453A] text-[10.5px] font-semibold shrink-0">
                              Hot
                            </span>
                          )}
                        </div>
                        <span className="text-[#7C8391] tabular-nums shrink-0 inline-flex items-center gap-1">
                          {formatNewsAge(item.created_at)}
                          <ArrowUpRight className="w-3 h-3 opacity-60 group-hover:opacity-100 group-hover:text-[#FF4F00] transition-opacity" />
                        </span>
                      </div>

                      <h3 className="text-[14px] font-semibold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors leading-snug line-clamp-2">
                        {item.title}
                      </h3>
                    </>
                  );

                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 hover:bg-[#0B0C0E] transition-colors group"
                    >
                      {url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block"
                        >
                          {body}
                        </a>
                      ) : (
                        <Link href="/pulse" className="block">
                          {body}
                        </Link>
                      )}

                      {related.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          {related.map((a) => {
                            const clean = getCleanAssetDisplay(a);
                            const up = (a.price_change_24h ?? 0) >= 0;
                            return (
                              <Link
                                key={a.coingecko_id}
                                href={`/asset/${getAssetRouteSlug(a)}`}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#08090B] border border-white/[0.12] hover:border-[#FF4F00] text-[11.5px] tabular-nums transition-colors"
                              >
                                <span className="font-semibold text-[#F5F5F7]">
                                  {clean.displaySymbol}
                                </span>
                                {a.price_change_24h !== null && (
                                  <span
                                    className={`font-semibold ${
                                      up ? 'text-[#00DC82]' : 'text-[#FF453A]'
                                    }`}
                                  >
                                    {formatPercent(a.price_change_24h)}
                                  </span>
                                )}
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </section>

      {/* 4. Full Market Discovery Directory */}
      <section aria-label="Market directory">
        {/* Category Tabs + Controls Strip (2-Tier Architectural Bar) */}
        <div className="border-b border-white/[0.11] bg-[#060607]">
          {/* Tier 1: Full-width Category Tabs + Visible Count */}
          <div className="border-b border-white/[0.08] flex items-center justify-between gap-4">
            <div
              role="tablist"
              aria-label="Asset categories"
              className="flex items-stretch overflow-x-auto divide-x divide-white/[0.11] border-r border-white/[0.11] max-w-full"
            >
              {(['all', ...CATEGORIES] as const).map((cat) => {
                const active = category === cat;
                const label = cat === 'all' ? 'All markets' : CATEGORY_META[cat].label;
                const count =
                  issuerFilter === 'all'
                    ? allGroups.filter((g) => cat === 'all' || g.primary.category === cat).length
                    : allAssets.filter(
                        (a) =>
                          a.issuer === issuerFilter && (cat === 'all' || a.category === cat)
                      ).length;

                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategory(cat)}
                    className={`relative px-4 sm:px-5 py-3.5 text-[13px] font-semibold whitespace-nowrap cursor-pointer inline-flex items-center gap-2 shrink-0 transition-colors duration-150 ${
                      active
                        ? 'bg-[#111317] text-[#F5F5F7]'
                        : 'bg-[#060607] text-[#A1A7B3] hover:text-[#F5F5F7] hover:bg-[#0B0C0E]'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 inset-x-0 h-[2.5px] bg-[#FF4F00]"
                      />
                    )}
                    <CategoryIcon
                      category={cat}
                      className={`w-4 h-4 ${active ? 'text-[#FF4F00]' : 'text-[#7C8391]'}`}
                    />
                    <span>{label}</span>
                    <span
                      className={`tabular-nums text-[12px] ${
                        active ? 'text-[#FF4F00]' : 'text-[#7C8391]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="hidden lg:flex items-center gap-2 pr-6 text-[12.5px] text-[#7C8391] tabular-nums shrink-0">
              <span>Showing</span>
              <span className="text-[#F5F5F7] font-semibold">{visibleRows.length}</span>
              <span>{visibleRows.length === 1 ? 'market' : 'markets'}</span>
            </div>
          </div>

          {/* Tier 2: Quick Sort + Filter Input + Provider Select */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-4 sm:px-6 py-3 bg-[#08090B]">
            <div
              role="group"
              aria-label="Quick sort"
              className="inline-flex border border-white/[0.18] divide-x divide-white/[0.18] overflow-x-auto max-w-full shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  setSortBy('volume_24h');
                  setSortDir('desc');
                }}
                className={`px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'volume_24h' && sortDir === 'desc'
                    ? 'bg-[#FF4F00] text-[#060607]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                Most active
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortBy('price_change_24h');
                  setSortDir('desc');
                }}
                className={`px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'price_change_24h' && sortDir === 'desc'
                    ? 'bg-[#00DC82] text-[#060607]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                Gainers
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortBy('price_change_24h');
                  setSortDir('asc');
                }}
                className={`px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'price_change_24h' && sortDir === 'asc'
                    ? 'bg-[#FF453A] text-[#060607]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                Losers
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortBy('dex_liquidity_usd');
                  setSortDir('desc');
                }}
                className={`px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'dex_liquidity_usd' && sortDir === 'desc'
                    ? 'bg-[#F5F2EB] text-[#060607]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                DEX depth
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#7C8391] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter ticker or name..."
                  aria-label="Filter markets"
                  className="w-full min-h-[38px] pl-9 pr-8 py-1.5 te-dashed-slot text-[13px] text-[#F5F5F7] placeholder:text-[#7C8391] focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7C8391] hover:text-[#F5F5F7] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <CustomSelect
                value={issuerFilter}
                onChange={setIssuerFilter}
                ariaLabel="Filter by provider"
                className="w-full sm:w-[190px]"
                options={[
                  { value: 'all', label: 'All providers' },
                  ...issuers.map((iss) => ({ value: iss, label: iss })),
                ]}
              />
            </div>
          </div>
        </div>

        {/* Desktop Data Table */}
        <div className="hidden md:block overflow-x-auto" tabIndex={0} role="region" aria-label="Solana RWA markets table">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-white/[0.11] bg-[#08090B] text-[12px] text-[#7C8391]">
                <th className="py-3.5 pl-4 lg:pl-6 pr-1 lg:pr-2 text-left font-medium w-9 lg:w-10" aria-label="Watchlist" />
                <th className="py-3.5 px-2.5 lg:px-3 text-left font-medium">Asset</th>
                <th className="py-3.5 px-2.5 lg:px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('price_usd')}
                    className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      sortBy === 'price_usd' ? 'text-[#FF4F00]' : 'hover:text-[#F5F5F7]'
                    }`}
                  >
                    Price
                    {renderSortIcon('price_usd')}
                  </button>
                </th>
                <th className="py-3.5 px-2.5 lg:px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('price_change_24h')}
                    className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      sortBy === 'price_change_24h' ? 'text-[#FF4F00]' : 'hover:text-[#F5F5F7]'
                    }`}
                  >
                    24h
                    {renderSortIcon('price_change_24h')}
                  </button>
                </th>
                <th className="py-3.5 px-3 text-right font-medium hidden lg:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('price_change_7d')}
                    className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      sortBy === 'price_change_7d' ? 'text-[#FF4F00]' : 'hover:text-[#F5F5F7]'
                    }`}
                  >
                    7D
                    {renderSortIcon('price_change_7d')}
                  </button>
                </th>
                <th className="py-3.5 px-3 text-right font-medium hidden lg:table-cell">7D Trend</th>
                <th className="py-3.5 pl-2.5 pr-4 lg:px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('volume_24h')}
                    className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      sortBy === 'volume_24h' ? 'text-[#FF4F00]' : 'hover:text-[#F5F5F7]'
                    }`}
                  >
                    24h Vol
                    {renderSortIcon('volume_24h')}
                  </button>
                </th>
                <th className="py-3.5 px-3 text-right font-medium hidden lg:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('dex_liquidity_usd')}
                    className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      sortBy === 'dex_liquidity_usd' ? 'text-[#FF4F00]' : 'hover:text-[#F5F5F7]'
                    }`}
                  >
                    DEX Depth
                    {renderSortIcon('dex_liquidity_usd')}
                  </button>
                </th>
                <th className="py-3.5 pl-3 pr-6 text-right font-medium hidden lg:table-cell w-28" aria-label="Trade" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {assetsLoading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="py-3.5 px-6">
                      <div className="h-10 ravee-skeleton" />
                    </td>
                  </tr>
                ))
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <HardwareEmptyState
                      variant="search"
                      title="No assets match your current filters"
                      description="Clear the search filter or reset the category and provider selection to view all Solana RWAs."
                      action={
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="te-btn-orange px-5 py-2.5 text-[13px] font-bold cursor-pointer"
                        >
                          Reset filters
                        </button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const asset = row.primary;
                  const clean = getCleanAssetDisplay(asset);
                  const up7d = (asset.price_change_7d ?? asset.price_change_24h ?? 0) >= 0;
                  const watched = isWatched(asset.coingecko_id);
                  const totalVol = getGroupVolume24h(row);
                  const catLabel = CATEGORY_META[asset.category].label;

                  return (
                    <tr
                      key={row.key}
                      onClick={() => router.push(`/asset/${getAssetRouteSlug(asset)}`)}
                      className="group hover:bg-[#0B0C0E] transition-colors duration-150 cursor-pointer"
                    >
                      <td
                        className="py-3.5 pl-4 lg:pl-6 pr-1 lg:pr-2 align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => toggleWatch(asset.coingecko_id)}
                          aria-label={
                            watched
                              ? `Remove ${clean.displayName} from watchlist`
                              : `Add ${clean.displayName} to watchlist`
                          }
                          className="p-1.5 text-[#7C8391] hover:text-[#FF4F00] transition-colors cursor-pointer"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              watched ? 'fill-[#FF4F00] text-[#FF4F00]' : ''
                            }`}
                          />
                        </button>
                      </td>

                      <td className="py-3.5 px-2.5 lg:px-3 align-middle">
                        <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
                          <AssetAvatar
                            src={asset.image_url}
                            symbol={clean.displaySymbol}
                            name={clean.displayName}
                            size={34}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[14.5px] lg:text-[15px] font-semibold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors truncate max-w-[140px] lg:max-w-[220px] xl:max-w-[280px]">
                                {clean.displayName}
                              </span>
                              <span className="text-[12px] font-semibold text-[#7C8391] uppercase shrink-0">
                                {clean.displaySymbol}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[12px] text-[#7C8391] mt-0.5 truncate max-w-[200px] lg:max-w-none">
                              <span>{catLabel}</span>
                              <span>·</span>
                              <span>
                                {row.providers.length > 1
                                  ? `${row.providers.length} providers`
                                  : clean.providerShort}
                              </span>
                              {row.cheaperAlternative &&
                                row.cheaperAlternative.savePct >= 0.25 && (
                                  <span className="text-[#FF4F00] font-semibold">
                                    · {row.cheaperAlternative.savePct.toFixed(1)}% spread
                                  </span>
                                )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-2.5 lg:px-3 text-right align-middle tabular-nums text-[14.5px] lg:text-[15px] font-semibold text-[#F5F5F7] whitespace-nowrap">
                        {formatPrice(asset.price_usd)}
                      </td>

                      <td className="py-3.5 px-2.5 lg:px-3 text-right align-middle whitespace-nowrap">
                        <ChangePill value={asset.price_change_24h} />
                      </td>

                      <td
                        className={`py-3.5 px-3 text-right align-middle tabular-nums text-[13px] font-semibold hidden lg:table-cell ${
                          asset.price_change_7d === null
                            ? 'text-[#7C8391]'
                            : up7d
                              ? 'text-[#00DC82]'
                              : 'text-[#FF453A]'
                        }`}
                      >
                        {asset.price_change_7d === null
                          ? '—'
                          : formatPercent(asset.price_change_7d)}
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle hidden lg:table-cell">
                        <div className="inline-flex justify-end">
                          <Sparkline data={asset.sparkline_7d} positive={up7d} />
                        </div>
                      </td>

                      <td className="py-3.5 pl-2.5 pr-4 lg:px-3 text-right align-middle tabular-nums text-[14px] font-medium text-[#D2D6DE] whitespace-nowrap">
                        {totalVol > 0 ? formatCompactUsd(totalVol) : '—'}
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle hidden lg:table-cell">
                        <div className="inline-flex justify-end">
                          <LiquidityMeter liquidityUsd={row.totalLiquidityUsd} />
                        </div>
                      </td>

                      <td className="py-3.5 pl-3 pr-6 text-right align-middle hidden lg:table-cell">
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-semibold border border-white/[0.16] text-[#A1A7B3] group-hover:bg-[#FF4F00] group-hover:border-[#FF4F00] group-hover:text-[#060607] transition-colors">
                          Trade
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Native Asset Card List (Zero Horizontal Overflow) */}
        <div className="md:hidden divide-y divide-white/[0.08]">
          {assetsLoading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="p-4">
                <div className="h-14 ravee-skeleton" />
              </div>
            ))
          ) : visibleRows.length === 0 ? (
            <HardwareEmptyState
              variant="search"
              title="No matching markets"
              description="Try clearing your search or switching categories."
              action={
                <button
                  type="button"
                  onClick={resetFilters}
                  className="te-btn-orange px-5 py-2.5 text-[13px] font-bold cursor-pointer"
                >
                  Reset filters
                </button>
              }
            />
          ) : (
            visibleRows.map((row) => {
              const asset = row.primary;
              const clean = getCleanAssetDisplay(asset);
              const up7d = (asset.price_change_7d ?? asset.price_change_24h ?? 0) >= 0;
              const watched = isWatched(asset.coingecko_id);
              const totalVol = getGroupVolume24h(row);

              return (
                <div
                  key={row.key}
                  onClick={() => router.push(`/asset/${getAssetRouteSlug(asset)}`)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      router.push(`/asset/${getAssetRouteSlug(asset)}`);
                    }
                  }}
                  className="px-4 py-3.5 flex items-center justify-between gap-2.5 active:bg-[#111317] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleWatch(asset.coingecko_id);
                      }}
                      aria-label={
                        watched
                          ? `Remove ${clean.displayName} from watchlist`
                          : `Add ${clean.displayName} to watchlist`
                      }
                      className="min-w-[36px] min-h-[44px] -ml-1.5 flex items-center justify-center text-[#7C8391] hover:text-[#FF4F00] cursor-pointer shrink-0"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          watched ? 'fill-[#FF4F00] text-[#FF4F00]' : ''
                        }`}
                      />
                    </button>

                    <AssetAvatar
                      src={asset.image_url}
                      symbol={clean.displaySymbol}
                      name={clean.displayName}
                      size={34}
                    />

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[14.5px] font-semibold text-[#F5F5F7] truncate">
                          {clean.displayName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[12px] text-[#7C8391] truncate mt-0.5">
                        <span className="font-semibold text-[#A1A7B3]">
                          {clean.displaySymbol}
                        </span>
                        <span>·</span>
                        <span>
                          {row.providers.length > 1
                            ? `${row.providers.length} issuers`
                            : clean.providerShort}
                        </span>
                        {totalVol > 0 && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">{formatCompactUsd(totalVol)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="hidden xs:block">
                      <Sparkline
                        data={asset.sparkline_7d}
                        positive={up7d}
                        width={44}
                        height={20}
                        showFill={false}
                      />
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-[14.5px] font-semibold text-[#F5F5F7]">
                        {formatPrice(asset.price_usd)}
                      </div>
                      <div className="mt-0.5">
                        <ChangePill value={asset.price_change_24h} size="sm" />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
