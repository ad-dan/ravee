'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  X,
} from 'lucide-react';
import { fetchAssets, fetchOverview } from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatPercent,
  formatPrice,
} from '@/lib/format';
import { useWatchlist } from '@/hooks/useWatchlist';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';
import { CustomSelect } from './CustomSelect';

type SortKey = 'volume_24h' | 'price_change_24h' | 'price_change_7d' | 'price_usd';

function getGroupVolume24h(g: GroupedRwaAsset): number {
  if (g.providers.length > 1) {
    return g.providers.reduce((sum, p) => sum + (p.volume_24h ?? 0), 0);
  }
  return g.primary.volume_24h ?? 0;
}

const CATEGORIES: RwaCategory[] = ['stocks', 'etfs', 'treasuries', 'commodities'];

interface PriceGapHighlight {
  underlying: string;
  displayName: string;
  low: RwaAsset;
  high: RwaAsset;
  savePct: number;
}

function HeroChart({
  sparkline,
  onScrub,
}: {
  sparkline: number[];
  onScrub: (point: { price: number; timestamp: number } | null) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 820;
  const height = 240;
  const padY = 18;
  const padX = 2;

  const { coords, baseY } = useMemo(() => {
    const valid = Array.isArray(sparkline)
      ? sparkline.filter((v) => typeof v === 'number' && Number.isFinite(v))
      : [];
    if (valid.length < 2) {
      return { coords: [] as Array<{ x: number; y: number; price: number; ts: number }>, baseY: height / 2 };
    }

    const now = Date.now();
    const spanMs = 7 * 24 * 60 * 60 * 1000;
    const stepMs = spanMs / (valid.length - 1);
    const min = Math.min(...valid);
    const max = Math.max(...valid);
    const range = max - min || max * 0.01 || 1;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const pts = valid.map((price, idx) => ({
      x: padX + (idx / (valid.length - 1)) * innerW,
      y: padY + innerH - ((price - min) / range) * innerH,
      price,
      ts: Math.round(now - spanMs + idx * stepMs),
    }));

    const startY = padY + innerH - ((valid[0] - min) / range) * innerH;
    return { coords: pts, baseY: startY };
  }, [sparkline]);

  const activePoint = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const lastCoord = coords.length > 0 ? coords[coords.length - 1] : null;
  const marker = activePoint ?? lastCoord;

  const isUp = useMemo(() => {
    if (coords.length < 2) return true;
    const compare = activePoint ? activePoint.price : coords[coords.length - 1].price;
    return compare >= coords[0].price;
  }, [coords, activePoint]);

  const color = isUp ? '#00E676' : '#FF3B30';

  const { leftPath, rightPath } = useMemo(() => {
    if (coords.length < 2) return { leftPath: '', rightPath: '' };
    const split = hoverIdx !== null ? hoverIdx : coords.length - 1;
    const toPath = (pts: typeof coords) =>
      pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const leftPts = coords.slice(0, split + 1);
    const rightPts = coords.slice(split);
    return {
      leftPath: toPath(leftPts),
      rightPath: rightPts.length > 1 ? toPath(rightPts) : '',
    };
  }, [coords, hoverIdx]);

  const handleMove = (clientX: number) => {
    if (!svgRef.current || coords.length < 2) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(relX * (coords.length - 1));
    setHoverIdx(idx);
    const pt = coords[idx];
    if (pt) onScrub({ price: pt.price, timestamp: pt.ts });
  };

  if (coords.length < 2) {
    return (
      <div className="h-[220px] sm:h-[250px] flex items-center justify-center text-[14px] text-[#767b85]">
        Loading live price series...
      </div>
    );
  }

  return (
    <div className="relative w-full h-[220px] sm:h-[250px] select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-full cursor-crosshair touch-none overflow-visible"
        onPointerMove={(e) => handleMove(e.clientX)}
        onPointerDown={(e) => handleMove(e.clientX)}
        onPointerLeave={() => {
          setHoverIdx(null);
          onScrub(null);
        }}
        role="img"
        aria-label="Live 7-day interactive price chart"
      >
        <line
          x1={padX}
          y1={baseY}
          x2={width - padX}
          y2={baseY}
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1"
          strokeDasharray="3 5"
          vectorEffect="non-scaling-stroke"
        />
        {rightPath && (
          <path
            d={rightPath}
            fill="none"
            stroke={color}
            strokeOpacity="0.22"
            strokeWidth="1.8"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {leftPath && (
          <path
            d={leftPath}
            fill="none"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {activePoint && (
          <line
            x1={activePoint.x}
            y1={0}
            x2={activePoint.x}
            y2={height}
            stroke="#FF5500"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {marker && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${(marker.x / width) * 100}%`,
            top: `${(marker.y / height) * 100}%`,
            width: activePoint ? 9 : 7,
            height: activePoint ? 9 : 7,
            backgroundColor: activePoint ? '#000000' : color,
            border: activePoint ? `2px solid ${color}` : 'none',
          }}
        />
      )}
    </div>
  );
}

export function DiscoverView() {
  const router = useRouter();
  const { openCommandPalette } = useUI();
  const [category, setCategory] = useState<RwaCategory | 'all'>('all');
  const [issuerFilter, setIssuerFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('volume_24h');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [heroScrub, setHeroScrub] = useState<{ price: number; timestamp: number } | null>(
    null
  );

  const { ids: watchlistIds, isWatched, toggle: toggleWatch, seedIfEmpty, syncedWithWallet } =
    useWatchlist();

  const { data: overview, isLoading: overviewLoading } = useQuery({
    queryKey: ['ravee-overview'],
    queryFn: fetchOverview,
    staleTime: 45_000,
  });

  const { data: allAssets = [], isLoading: assetsLoading } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 45_000,
  });

  useEffect(() => {
    if (allAssets.length > 0) {
      seedIfEmpty(allAssets);
    }
  }, [allAssets, seedIfEmpty]);

  // Unified groups across all live assets
  const allGroups = useMemo(() => groupAssetsByUnderlying(allAssets), [allAssets]);

  // Curate 5 iconic assets from grouped list (auto-selecting deepest liquidity provider)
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

  const heroDisplay = useMemo(() => {
    if (!heroAsset) return null;
    const spark = Array.isArray(heroAsset.sparkline_7d) ? heroAsset.sparkline_7d : [];
    const startPrice = spark.length > 0 ? spark[0] : null;
    const currentPrice = heroScrub?.price ?? heroAsset.price_usd;
    let deltaPct = heroAsset.price_change_7d ?? heroAsset.price_change_24h;
    let deltaUsd: number | null = null;
    if (currentPrice !== null && startPrice !== null && startPrice > 0) {
      deltaUsd = currentPrice - startPrice;
      deltaPct = ((currentPrice - startPrice) / startPrice) * 100;
    }
    const label = heroScrub
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(heroScrub.timestamp))
      : 'past 7 days';
    return {
      price: currentPrice,
      deltaUsd,
      deltaPct,
      label,
      isUp: (deltaPct ?? 0) >= 0,
    };
  }, [heroAsset, heroScrub]);

  const issuers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of allAssets) {
      counts.set(a.issuer, (counts.get(a.issuer) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [allAssets]);

  // Table rows: unified consumer view by default; switches to provider-specific tokens when a provider is chosen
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

  const topGainers = useMemo(() => {
    const positive = allGroups.filter(
      (g) =>
        g.primary.price_usd !== null &&
        g.primary.price_usd > 0 &&
        g.primary.price_change_24h !== null &&
        g.primary.price_change_24h > 0
    );
    const liquid = positive.filter((g) => getGroupVolume24h(g) >= 50_000);
    const pool = liquid.length >= 6 ? liquid : positive.filter((g) => getGroupVolume24h(g) >= 5_000);
    const finalPool = pool.length > 0 ? pool : positive;
    return [...finalPool]
      .sort((a, b) => (b.primary.price_change_24h ?? 0) - (a.primary.price_change_24h ?? 0))
      .slice(0, 12);
  }, [allGroups]);

  const watchedAssets = useMemo(() => {
    const map = new Map(allAssets.map((a) => [a.coingecko_id, a]));
    return watchlistIds
      .map((id) => map.get(id))
      .filter((a): a is RwaAsset => Boolean(a));
  }, [allAssets, watchlistIds]);

  const priceGaps = useMemo<PriceGapHighlight[]>(() => {
    const out: PriceGapHighlight[] = [];
    for (const g of allGroups) {
      if (g.providers.length < 2) continue;
      const priced = g.providers.filter((p) => p.price_usd && p.price_usd > 0);
      if (priced.length < 2) continue;
      const sorted = [...priced].sort((a, b) => (a.price_usd ?? 0) - (b.price_usd ?? 0));
      const low = sorted[0];
      const high = sorted[sorted.length - 1];
      if (!low.price_usd || !high.price_usd) continue;
      const ratio = (high.price_usd - low.price_usd) / high.price_usd;
      if (ratio > 0.0005 && ratio < 0.15) {
        const clean = getCleanAssetDisplay(low);
        out.push({
          underlying: clean.displaySymbol,
          displayName: clean.displayName,
          low,
          high,
          savePct: ratio * 100,
        });
      }
    }
    return out.sort((a, b) => b.savePct - a.savePct).slice(0, 4);
  }, [allGroups]);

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
      <ArrowDown className="w-3.5 h-3.5 text-[#FF5500]" />
    ) : (
      <ArrowUp className="w-3.5 h-3.5 text-[#FF5500]" />
    );
  };

  const resetFilters = () => {
    setCategory('all');
    setIssuerFilter('all');
    setSearch('');
  };

  return (
    <div className="w-full">
      {/* Live Top Gainers Ticker Tape (Discover Only) */}
      {topGainers.length > 0 && (
        <div className="ravee-ticker-wrap h-[36px] border-b border-white/[0.14] bg-black flex items-stretch overflow-hidden">
          <div className="px-4 sm:px-5 border-r border-white/[0.14] bg-[#0A0A0A] flex items-center gap-2 shrink-0 z-10">
            <span className="w-1.5 h-1.5 bg-[#00E676] animate-pulse" />
            <span className="font-pixel text-[11px] text-white tracking-wide whitespace-nowrap">
              TOP GAINERS
            </span>
          </div>

          <div className="flex-1 overflow-hidden flex items-center">
            <div className="ravee-ticker-track">
              {[...topGainers, ...topGainers].map((g, idx) => {
                const clean = getCleanAssetDisplay(g.primary);
                const ticker = clean.displaySymbol === 'XAU' ? 'GOLD' : clean.displaySymbol;
                return (
                  <Link
                    key={`${g.key}-${idx}`}
                    href={`/asset/${getAssetRouteSlug(g.primary)}`}
                    className="h-[36px] px-4 border-r border-white/[0.1] inline-flex items-center gap-2.5 text-[12px] tabular-nums hover:bg-white/[0.06] transition-colors group shrink-0"
                  >
                    <span className="font-semibold text-white group-hover:text-[#FF5500] transition-colors uppercase">
                      {ticker}
                    </span>
                    <span className="text-[#a8adb8]">
                      {formatPrice(g.primary.price_usd)}
                    </span>
                    <span className="font-semibold text-[#00E676]">
                      {formatPercent(g.primary.price_change_24h)}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Top Architectural Market Strip */}
      <div className="border-b border-white/[0.14] px-5 sm:px-8 h-auto lg:h-[72px] py-3 lg:py-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-6 flex-wrap tabular-nums text-[13px]">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 bg-[#00E676]" />
            <span className="text-[#767b85]">24h volume</span>
            <span className="text-white font-semibold">
              {overviewLoading ? '...' : formatCompactUsd(overview?.total_volume_24h)}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <span className="text-[#767b85]">Live markets</span>
            <span className="text-[#FF5500] font-semibold">
              {allGroups.length > 0 ? `${allGroups.length} · 24/7` : '24/7'}
            </span>
          </div>
        </div>

        {/* Iconic Channel Switcher + Dashed Search Slot */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center border border-white/[0.18] divide-x divide-white/[0.18]">
            {featuredGroups.map((g) => {
              const active = heroAsset?.coingecko_id === g.primary.coingecko_id;
              const clean = getCleanAssetDisplay(g.primary);
              const label = clean.displaySymbol === 'XAU' ? 'GOLD' : clean.displaySymbol;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => {
                    setSelectedHeroId(g.primary.coingecko_id);
                    setHeroScrub(null);
                  }}
                  className={`px-3.5 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-black'
                      : 'bg-black text-[#a8adb8] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={openCommandPalette}
            className="hidden sm:inline-flex items-center gap-3 px-4 py-1.5 rounded-full te-dashed-slot text-[13px] text-[#a8adb8] hover:text-white cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search all markets</span>
            <kbd className="text-[12px] text-[#767b85]">⌘K</kbd>
          </button>
        </div>
      </div>

      {/* Main 2-Column Exposed 1px Architectural Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-white/[0.14]">
        {/* Left: Pure Black Live Hero Stage */}
        <div className="lg:col-span-8 flex flex-col justify-between p-5 sm:p-8">
          {heroAsset && heroClean && heroDisplay ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-8">
                <Link
                  href={`/asset/${getAssetRouteSlug(heroAsset)}`}
                  className="flex items-center gap-3.5 min-w-0 group"
                >
                  <AssetAvatar
                    src={heroAsset.image_url}
                    symbol={heroClean.displaySymbol}
                    name={heroClean.displayName}
                    size={44}
                  />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <h1 className="font-pixel text-[24px] sm:text-[30px] tracking-[-0.02em] leading-[1.1] text-white group-hover:text-[#FF5500] transition-colors">
                        {heroClean.displayName}
                      </h1>
                      <span className="text-[15px] font-medium text-[#767b85] uppercase">
                        {heroClean.displaySymbol}
                      </span>
                    </div>
                    <p className="text-[14px] text-[#a8adb8] mt-1">
                      {CATEGORY_META[heroAsset.category].label} · Best liquidity via{' '}
                      {heroClean.providerShort}
                      {heroGroup && heroGroup.providers.length > 1
                        ? ` (${heroGroup.providers.length} providers)`
                        : ''}
                    </p>
                  </div>
                </Link>

                <div className="sm:text-right tabular-nums shrink-0">
                  <div className="font-pixel text-[36px] sm:text-[46px] tracking-[-0.03em] leading-none text-white">
                    {formatPrice(heroDisplay.price)}
                  </div>
                  <div className="mt-2 flex sm:justify-end items-center gap-2 text-[15px]">
                    <span
                      className={`font-semibold ${
                        heroDisplay.isUp ? 'text-[#00E676]' : 'text-[#FF3B30]'
                      }`}
                    >
                      {heroDisplay.deltaUsd !== null
                        ? `${heroDisplay.deltaUsd >= 0 ? '+' : '-'}${formatPrice(Math.abs(heroDisplay.deltaUsd))} (${formatPercent(heroDisplay.deltaPct)})`
                        : formatPercent(heroDisplay.deltaPct)}
                    </span>
                    <span className="text-[#767b85]">{heroDisplay.label}</span>
                  </div>
                </div>
              </div>

              <HeroChart
                sparkline={heroAsset.sparkline_7d}
                onScrub={setHeroScrub}
              />

              {/* Sharp Bottom Action Bar */}
              <div className="mt-8 pt-6 border-t border-white/[0.14] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-6 flex-wrap tabular-nums text-[13px]">
                  <div className="text-[#767b85]">
                    24h vol{' '}
                    <span className="text-white font-semibold ml-1">
                      {formatCompactUsd(
                        heroGroup ? getGroupVolume24h(heroGroup) : heroAsset.volume_24h
                      )}
                    </span>
                  </div>
                  <div className="text-[#767b85]">
                    Today{' '}
                    <span
                      className={`font-semibold ml-1 ${
                        (heroAsset.price_change_24h ?? 0) >= 0
                          ? 'text-[#00E676]'
                          : 'text-[#FF3B30]'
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
            <div className="h-[380px] flex items-center justify-center text-[15px] text-[#767b85] animate-pulse">
              Loading live Solana markets...
            </div>
          )}
        </div>

        {/* Right: Exposed 1px Watchlist + Solid Orange Price-Gap Block */}
        <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/[0.14] flex flex-col">
          {/* Watchlist Section */}
          <div className="flex-1 flex flex-col">
            <div className="px-5 py-3.5 border-b border-white/[0.14] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 fill-[#FF5500] text-[#FF5500]" />
                <h2 className="text-[14px] font-semibold text-white">Watchlist</h2>
              </div>
              <span className="text-[13px] text-[#767b85]">
                {syncedWithWallet ? 'Synced' : `${watchedAssets.length} saved`}
              </span>
            </div>

            <div className="divide-y divide-white/[0.08] flex-1">
              {watchedAssets.length === 0 ? (
                <div className="px-5 py-10 text-center text-[14px] text-[#767b85]">
                  Star any asset below to track it here.
                </div>
              ) : (
                watchedAssets.slice(0, 5).map((asset) => {
                  const clean = getCleanAssetDisplay(asset);
                  const up = (asset.price_change_24h ?? 0) >= 0;
                  return (
                    <Link
                      key={asset.coingecko_id}
                      href={`/asset/${getAssetRouteSlug(asset)}`}
                      className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-white/[0.05] transition-colors group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-semibold text-white group-hover:text-[#FF5500] transition-colors truncate">
                          {clean.displayName}
                        </div>
                        <div className="text-[13px] text-[#767b85] truncate">
                          {clean.displaySymbol} · via {clean.providerShort}
                        </div>
                      </div>

                      <div className="hidden sm:block shrink-0">
                        <Sparkline
                          data={asset.sparkline_7d}
                          positive={up}
                          width={50}
                          height={20}
                          strokeWidth={1.4}
                        />
                      </div>

                      <div className="text-right tabular-nums shrink-0">
                        <div className="text-[15px] font-medium text-white">
                          {formatPrice(asset.price_usd)}
                        </div>
                        <div
                          className={`text-[13px] font-semibold ${
                            up ? 'text-[#00E676]' : 'text-[#FF3B30]'
                          }`}
                        >
                          {formatPercent(asset.price_change_24h)}
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          {/* Save on the Same Stock — Solid Orange Color-Block Header */}
          {priceGaps.length > 0 && (
            <div className="border-t border-white/[0.14]">
              <div className="px-5 py-3 bg-[#FF5500] text-black flex items-center justify-between">
                <h2 className="font-pixel text-[13px] font-bold">Save on the same stock</h2>
                <span className="text-[12px] font-semibold">Live gaps</span>
              </div>

              <div className="divide-y divide-white/[0.08]">
                {priceGaps.slice(0, 3).map((gap) => {
                  const lowClean = getCleanAssetDisplay(gap.low);
                  const highClean = getCleanAssetDisplay(gap.high);
                  return (
                    <Link
                      key={gap.underlying}
                      href={`/asset/${getAssetRouteSlug(gap.low)}?provider=${encodeURIComponent(gap.low.coingecko_id)}`}
                      className="block px-5 py-3.5 hover:bg-white/[0.05] transition-colors group"
                    >
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[15px] font-semibold text-white group-hover:text-[#FF5500] transition-colors">
                          {gap.displayName}{' '}
                          <span className="text-[#767b85] font-normal">
                            {gap.underlying}
                          </span>
                        </span>
                        <span className="text-[13px] font-bold text-[#FF5500] tabular-nums">
                          Save {gap.savePct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[13px] text-[#a8adb8] tabular-nums">
                        <span>
                          {lowClean.providerShort} {formatPrice(gap.low.price_usd)}
                        </span>
                        <span className="text-white/25">vs</span>
                        <span>
                          {highClean.providerShort} {formatPrice(gap.high.price_usd)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </section>

      {/* Full Markets Architectural Grid */}
      <section>
        {/* Sharp Connected Category Strip + Grouped Toggle + Dashed Filter + Provider Select */}
        <div className="border-b border-white/[0.14] flex flex-col xl:flex-row xl:items-stretch justify-between">
          <div className="flex items-stretch overflow-x-auto divide-x divide-white/[0.14] border-b xl:border-b-0 xl:border-r border-white/[0.14]">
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
                  onClick={() => setCategory(cat)}
                  className={`px-5 py-4 text-[13px] font-semibold whitespace-nowrap cursor-pointer inline-flex items-center gap-2 transition-colors ${
                    active
                      ? 'bg-white text-black'
                      : 'bg-black text-[#a8adb8] hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span>{label}</span>
                  {count !== undefined && (
                    <span
                      className={`tabular-nums ${
                        active ? 'text-black/60' : 'text-[#767b85]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5 px-5 py-3 flex-wrap">
            {/* Quick Discovery Sort Strip: Most Active / Gainers / Losers */}
            <div
              role="group"
              aria-label="Quick sort"
              className="inline-flex border border-white/[0.2] divide-x divide-white/[0.2]"
            >
              <button
                type="button"
                onClick={() => {
                  setSortBy('volume_24h');
                  setSortDir('desc');
                }}
                className={`px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                  sortBy === 'volume_24h' && sortDir === 'desc'
                    ? 'bg-[#FF5500] text-black'
                    : 'bg-black text-[#a8adb8] hover:text-white'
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
                className={`px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                  sortBy === 'price_change_24h' && sortDir === 'desc'
                    ? 'bg-[#00E676] text-black'
                    : 'bg-black text-[#a8adb8] hover:text-white'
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
                className={`px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                  sortBy === 'price_change_24h' && sortDir === 'asc'
                    ? 'bg-[#FF3B30] text-black'
                    : 'bg-black text-[#a8adb8] hover:text-white'
                }`}
              >
                Losers
              </button>
            </div>

            <div className="relative flex-1 sm:w-52">
              <Search className="w-3.5 h-3.5 text-[#767b85] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by name or ticker"
                className="w-full pl-9 pr-8 py-1.5 te-dashed-slot text-[13px] text-white placeholder:text-[#767b85] focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear filter"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#767b85] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <CustomSelect
              value={issuerFilter}
              onChange={setIssuerFilter}
              ariaLabel="Filter by provider"
              options={[
                { value: 'all', label: 'All providers' },
                ...issuers.map((iss) => ({ value: iss, label: iss })),
              ]}
            />
          </div>
        </div>

        {/* Full-Bleed Architectural Markets Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-white/[0.14] text-[12px] uppercase tracking-[0.04em] text-[#767b85]">
                <th className="py-3.5 pl-5 pr-2 text-left font-medium w-10" aria-label="Watchlist" />
                <th className="py-3.5 px-3 text-left font-medium">Asset</th>
                <th className="py-3.5 px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('price_usd')}
                    className={`inline-flex items-center gap-1 uppercase transition-colors cursor-pointer ${
                      sortBy === 'price_usd' ? 'text-[#FF5500]' : 'hover:text-white'
                    }`}
                  >
                    Price
                    {renderSortIcon('price_usd')}
                  </button>
                </th>
                <th className="py-3.5 px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('price_change_24h')}
                    className={`inline-flex items-center gap-1 uppercase transition-colors cursor-pointer ${
                      sortBy === 'price_change_24h' ? 'text-[#FF5500]' : 'hover:text-white'
                    }`}
                  >
                    24h
                    {renderSortIcon('price_change_24h')}
                  </button>
                </th>
                <th className="py-3.5 px-3 text-right font-medium hidden sm:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('price_change_7d')}
                    className={`inline-flex items-center gap-1 uppercase transition-colors cursor-pointer ${
                      sortBy === 'price_change_7d' ? 'text-[#FF5500]' : 'hover:text-white'
                    }`}
                  >
                    7D
                    {renderSortIcon('price_change_7d')}
                  </button>
                </th>
                <th className="py-3.5 px-3 text-right font-medium hidden md:table-cell">
                  Trend
                </th>
                <th className="py-3.5 px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('volume_24h')}
                    className={`inline-flex items-center gap-1 uppercase transition-colors cursor-pointer ${
                      sortBy === 'volume_24h' ? 'text-[#FF5500]' : 'hover:text-white'
                    }`}
                  >
                    24h Vol
                    {renderSortIcon('volume_24h')}
                  </button>
                </th>
                <th className="py-3.5 pl-3 pr-5 text-right font-medium hidden lg:table-cell w-24" aria-label="Action" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.08]">
              {assetsLoading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="py-4 px-5">
                      <div className="h-8 bg-white/[0.04] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center">
                    <p className="text-[15px] text-[#a8adb8] mb-4">
                      No assets match your current filter.
                    </p>
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="te-btn-orange px-5 py-2.5 text-[13px] font-bold cursor-pointer"
                    >
                      Reset filters
                    </button>
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const asset = row.primary;
                  const clean = getCleanAssetDisplay(asset);
                  const up24 = (asset.price_change_24h ?? 0) >= 0;
                  const up7d = (asset.price_change_7d ?? asset.price_change_24h ?? 0) >= 0;
                  const watched = isWatched(asset.coingecko_id);
                  const totalVol = getGroupVolume24h(row);
                  const catLabel = CATEGORY_META[asset.category].label;

                  return (
                    <tr
                      key={row.key}
                      onClick={() => router.push(`/asset/${getAssetRouteSlug(asset)}`)}
                      className="group hover:bg-white/[0.04] transition-colors duration-150 cursor-pointer"
                    >
                      <td
                        className="py-3.5 pl-5 pr-2 align-middle"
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
                          className="p-1 text-[#767b85] hover:text-[#FF5500] transition-colors cursor-pointer"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              watched ? 'fill-[#FF5500] text-[#FF5500]' : ''
                            }`}
                          />
                        </button>
                      </td>

                      <td className="py-3.5 px-3 align-middle">
                        <div className="flex items-center gap-3 min-w-0">
                          <AssetAvatar
                            src={asset.image_url}
                            symbol={clean.displaySymbol}
                            name={clean.displayName}
                            size={34}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[15px] font-semibold text-white group-hover:text-[#FF5500] transition-colors truncate max-w-[200px] sm:max-w-[280px]">
                                {clean.displayName}
                              </span>
                              <span className="text-[12px] font-semibold text-[#767b85] uppercase shrink-0">
                                {clean.displaySymbol}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[12px] text-[#5c616c] mt-0.5">
                              <span>{catLabel}</span>
                              {row.cheaperAlternative && row.cheaperAlternative.savePct >= 0.25 && (
                                <span className="text-[#FF5500] font-medium">
                                  · Save {row.cheaperAlternative.savePct.toFixed(1)}%
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle tabular-nums text-[15px] font-semibold text-white">
                        {formatPrice(asset.price_usd)}
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle tabular-nums">
                        {asset.price_change_24h === null ? (
                          <span className="text-[13px] text-[#767b85]">—</span>
                        ) : (
                          <span
                            className={`inline-block min-w-[74px] text-center px-2 py-1 text-[13px] font-semibold border ${
                              up24
                                ? 'bg-[#00E676]/10 border-[#00E676]/35 text-[#00E676]'
                                : 'bg-[#FF3B30]/10 border-[#FF3B30]/35 text-[#FF3B30]'
                            }`}
                          >
                            {formatPercent(asset.price_change_24h)}
                          </span>
                        )}
                      </td>

                      <td
                        className={`py-3.5 px-3 text-right align-middle tabular-nums text-[13px] font-semibold hidden sm:table-cell ${
                          asset.price_change_7d === null
                            ? 'text-[#767b85]'
                            : up7d
                              ? 'text-[#00E676]'
                              : 'text-[#FF3B30]'
                        }`}
                      >
                        {asset.price_change_7d === null
                          ? '—'
                          : formatPercent(asset.price_change_7d)}
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle hidden md:table-cell">
                        <div className="inline-flex justify-end">
                          <Sparkline data={asset.sparkline_7d} positive={up7d} />
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right align-middle tabular-nums text-[14px] font-medium text-[#d2d6de]">
                        {totalVol > 0 ? formatCompactUsd(totalVol) : '—'}
                      </td>

                      <td className="py-3.5 pl-3 pr-5 text-right align-middle hidden lg:table-cell">
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-semibold border border-white/[0.16] text-[#a8adb8] group-hover:bg-[#FF5500] group-hover:border-[#FF5500] group-hover:text-black transition-colors">
                          Trade
                          <ArrowUpRight className="w-3 h-3" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
