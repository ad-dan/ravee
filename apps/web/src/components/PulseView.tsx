'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  assessGroupSpread,
  getCleanAssetDisplay,
  getShortProviderName,
  groupAssetsByUnderlying,
  type PulseKind,
  type RwaAsset,
  type RwaPulseItem,
} from '@ravee/shared';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  Terminal,
  Zap,
  Newspaper,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { fetchAssets, fetchPulseItems } from '@/lib/api';
import { formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';
import { getSupabaseClient } from '@/lib/supabase';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';

type FeedTab = 'all' | 'spread' | 'news' | 'alert' | 'brief';

function formatShortTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/**
 * Sanitizes any legacy/verbose pulse titles so the tape stays razor-sharp
 * (e.g. removes "down -6.64% on Solana" double negatives & issuer parentheticals).
 */
function cleanSignalTitle(raw: string): string {
  return raw
    .replace(/\s*\(Backpack Securities\)/gi, '')
    .replace(/\s*\(Ondo Tokenized[^)]*\)/gi, '')
    .replace(/\s*\(Backed[^)]*\)/gi, '')
    .replace(/\bdown\s+-(\d+(?:\.\d+)?)%/gi, 'down $1%')
    .replace(/\bup\s+\+(\d+(?:\.\d+)?)%/gi, 'up $1%')
    .replace(/\s+on Solana\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function PulseView() {
  const queryClient = useQueryClient();
  const { openCopilot } = useUI();

  const [tab, setTab] = useState<FeedTab>('all');
  const [moversMode, setMoversMode] = useState<'gainers' | 'losers'>('gainers');
  const [briefExpanded, setBriefExpanded] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [incomingCount, setIncomingCount] = useState(0);

  const {
    data: pulseItems = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['ravee-pulse'],
    queryFn: () => fetchPulseItems({ limit: 80 }),
    staleTime: 25_000,
  });

  const { data: assets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 250 }),
    staleTime: 45_000,
  });

  // Supabase Realtime subscription
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const channel = supabase
      .channel('ravee-pulse-wire')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'ravee_pulse_items' },
        (payload) => {
          const incoming = payload.new as RwaPulseItem;
          if (!incoming?.id) return;
          queryClient.setQueryData<RwaPulseItem[]>(['ravee-pulse'], (prev = []) => {
            if (prev.some((i) => i.id === incoming.id)) return prev;
            return [incoming, ...prev].slice(0, 100);
          });
          setIncomingCount((n) => n + 1);
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === 'SUBSCRIBED');
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const assetById = useMemo(() => {
    const map = new Map<string, RwaAsset>();
    for (const a of assets) map.set(a.coingecko_id, a);
    return map;
  }, [assets]);

  const groups = useMemo(() => groupAssetsByUnderlying(assets), [assets]);

  // Live Spread Radar (computed directly from live prices, never stale)
  const liveSpreads = useMemo(() => {
    return groups
      .map((g) => ({ group: g, spread: assessGroupSpread(g) }))
      .filter(
        (x): x is { group: (typeof groups)[number]; spread: NonNullable<ReturnType<typeof assessGroupSpread>> } =>
          x.spread !== null && x.spread.spread_pct >= 0.15 && x.spread.min_liquidity_usd >= 10_000
      )
      .sort((a, b) => {
        if (a.spread.actionable !== b.spread.actionable) return a.spread.actionable ? -1 : 1;
        return b.spread.spread_pct - a.spread.spread_pct;
      })
      .slice(0, 5);
  }, [groups]);

  // Live Movers Radar (liquid primaries sorted by 24h %)
  const liveMovers = useMemo(() => {
    const liquid = groups
      .map((g) => g.primary)
      .filter(
        (a) =>
          typeof a.price_change_24h === 'number' &&
          Number.isFinite(a.price_change_24h) &&
          (a.dex_liquidity_usd ?? 0) >= 20_000
      );
    const sorted = [...liquid].sort((a, b) =>
      moversMode === 'gainers'
        ? (b.price_change_24h ?? 0) - (a.price_change_24h ?? 0)
        : (a.price_change_24h ?? 0) - (b.price_change_24h ?? 0)
    );
    return sorted.slice(0, 6);
  }, [groups, moversMode]);

  const counts = useMemo(() => {
    const c: Record<PulseKind, number> = { brief: 0, spread: 0, alert: 0, news: 0 };
    for (const item of pulseItems) c[item.kind] += 1;
    return c;
  }, [pulseItems]);

  const latestBrief = useMemo(
    () => pulseItems.find((i) => i.kind === 'brief') ?? null,
    [pulseItems]
  );

  // Interleave feed items intelligently on 'all' so mover alerts don't bury news & spreads
  const wireItems = useMemo(() => {
    if (tab !== 'all') {
      return pulseItems.filter((i) => i.kind === tab);
    }
    // Exclude the pinned latest brief from the scrolling wire to avoid duplication
    return pulseItems.filter((i) => i.id !== latestBrief?.id);
  }, [pulseItems, tab, latestBrief?.id]);

  const tabs: Array<{ key: FeedTab; label: string; count?: number }> = [
    { key: 'all', label: 'Wire', count: pulseItems.length },
    { key: 'spread', label: 'Spreads', count: counts.spread },
    { key: 'news', label: 'News', count: counts.news },
    { key: 'alert', label: 'Movers', count: counts.alert },
    { key: 'brief', label: 'Briefs', count: counts.brief },
  ];

  return (
    <div className="w-full min-h-screen bg-black">
      {/* Compact 56px Command Top Bar */}
      <div className="sticky top-0 z-30 bg-black/95 backdrop-blur-sm border-b border-white/[0.14] px-4 sm:px-6 h-[56px] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-pixel text-[18px] tracking-[-0.02em] text-white leading-none">
              PULSE
            </span>
            <span
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 border border-white/[0.14] text-[10px] font-mono uppercase tracking-[0.06em] text-[#a8adb8]"
              title={realtimeLive ? 'Supabase Realtime connected' : 'Connecting'}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  realtimeLive ? 'bg-[#00e676] animate-pulse' : 'bg-[#FF5500]'
                }`}
              />
              LIVE
            </span>
            {incomingCount > 0 && (
              <span className="px-1.5 py-0.5 bg-[#00e676]/15 text-[#00e676] text-[10px] font-mono font-bold tabular-nums">
                +{incomingCount}
              </span>
            )}
          </div>

          <div className="hidden md:flex items-center gap-1 pl-3 border-l border-white/[0.14]">
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-white text-black'
                      : 'text-[#8b949e] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <span>{t.label}</span>
                  {typeof t.count === 'number' && t.count > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'text-black/70' : 'text-[#767b85]'
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void refetch()}
            title="Refresh feed"
            aria-label="Refresh feed"
            className="w-8 h-8 border border-white/[0.14] hover:border-white/40 text-[#a8adb8] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() =>
              openCopilot({
                initialPrompt:
                  'Give me a sharp 3-bullet recap of the biggest Solana RWA moves, spreads, and catalysts right now.',
              })
            }
            className="te-btn-orange h-8 px-3 text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ask Copilot</span>
          </button>
        </div>
      </div>

      {/* Mobile Tab Strip */}
      <div className="flex md:hidden items-center gap-1 px-4 py-2 border-b border-white/[0.14] overflow-x-auto">
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`px-2.5 py-1 text-[12px] font-semibold shrink-0 cursor-pointer ${
                active ? 'bg-white text-black' : 'text-[#8b949e] border border-white/[0.12]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 2-Column Live Desk Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_390px] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.14]">
        {/* LEFT COLUMN: Pinned Brief + High-Density Live Wire */}
        <div className="min-w-0">
          {/* Pinned Desk Brief (shown on 'all' tab) */}
          {tab === 'all' && latestBrief && (
            <div className="border-b border-white/[0.14] bg-white/[0.025] px-4 sm:px-6 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 border-l-2 border-[#FF5500] pl-3.5">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-[0.08em] text-[#FF5500]">
                      DESK BRIEF
                    </span>
                    <span className="text-[11px] font-mono text-[#767b85] tabular-nums">
                      · {formatShortTime(latestBrief.created_at)}
                    </span>
                  </div>
                  <h2 className="text-[15px] font-semibold text-white leading-snug mb-1">
                    {latestBrief.title}
                  </h2>
                  <p className="text-[13px] text-[#a8adb8] leading-relaxed">
                    {latestBrief.summary}
                  </p>

                  {briefExpanded && latestBrief.body && (
                    <div className="mt-3 pt-3 border-t border-white/[0.1] text-[13px] text-[#d4d8e0] leading-relaxed whitespace-pre-line">
                      {latestBrief.body}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBriefExpanded((v) => !v)}
                    className="h-7 px-2 border border-white/[0.14] hover:border-white/40 text-[11px] text-[#a8adb8] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{briefExpanded ? 'Hide' : 'Read'}</span>
                    {briefExpanded ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openCopilot({
                        pulseItemId: latestBrief.id,
                        initialPrompt: 'Expand on this desk brief — what should I watch next?',
                      })
                    }
                    title="Discuss brief with Copilot"
                    className="h-7 w-7 border border-white/[0.14] hover:border-[#FF5500] hover:text-[#FF5500] text-[#a8adb8] flex items-center justify-center cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Wire Stream */}
          {isLoading ? (
            <div className="divide-y divide-white/[0.1]">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="px-4 sm:px-6 py-4 flex items-center gap-4 animate-pulse">
                  <div className="w-10 h-10 bg-white/10 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-3/5 bg-white/10" />
                    <div className="h-3 w-4/5 bg-white/[0.06]" />
                  </div>
                </div>
              ))}
            </div>
          ) : wireItems.length === 0 ? (
            <div className="px-6 py-16 text-center text-[13px] text-[#767b85]">
              No signals in this feed yet.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.1]">
              {wireItems.map((item) => {
                const metrics = (item.metrics ?? {}) as Record<string, unknown>;
                const relatedAssets = (item.related_asset_ids ?? [])
                  .map((id) => assetById.get(id))
                  .filter((a): a is RwaAsset => Boolean(a));
                const primaryAsset = relatedAssets[0] ?? null;
                const cleanAsset = primaryAsset ? getCleanAssetDisplay(primaryAsset) : null;

                const sentiment =
                  typeof metrics.sentiment === 'string' ? metrics.sentiment : null;
                const verdict = typeof metrics.verdict === 'string' ? metrics.verdict : null;
                const spreadPct =
                  typeof metrics.spread_pct === 'number' ? metrics.spread_pct : null;
                const newsUrl = typeof metrics.url === 'string' ? metrics.url : null;
                const newsSource = typeof metrics.source === 'string' ? metrics.source : null;

                const isExpanded = expandedRowId === item.id;
                const liveChg = primaryAsset?.price_change_24h ?? null;
                const isUp = (liveChg ?? 0) >= 0;

                // Clean human headline
                const headline =
                  item.kind === 'alert' && primaryAsset && cleanAsset && liveChg !== null
                    ? `${cleanAsset.displayName} (${cleanAsset.displaySymbol}) ${
                        liveChg >= 0 ? 'up' : 'down'
                      } ${Math.abs(liveChg).toFixed(1)}%`
                    : cleanSignalTitle(item.title);

                // Concise single-line metadata subtitle
                const subtitle =
                  item.kind === 'alert' && primaryAsset && cleanAsset
                    ? `${primaryAsset.symbol.toUpperCase()} via ${cleanAsset.providerShort} · ${formatCompactUsd(
                        primaryAsset.dex_liquidity_usd
                      )} DEX depth · ${formatCompactUsd(primaryAsset.volume_24h)} 24h vol`
                    : item.kind === 'news'
                      ? `${newsSource ? `${newsSource} · ` : ''}${item.summary}`
                      : item.summary;

                return (
                  <div
                    key={item.id}
                    onClick={() =>
                      setExpandedRowId((prev) => (prev === item.id ? null : item.id))
                    }
                    className="group px-4 sm:px-6 py-3.5 hover:bg-white/[0.03] transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5">
                      {/* Left Visual Anchor */}
                      <div className="shrink-0 pt-0.5">
                        {item.kind === 'alert' && primaryAsset ? (
                          <AssetAvatar
                            name={cleanAsset?.displayName ?? primaryAsset.name}
                            symbol={cleanAsset?.displaySymbol ?? primaryAsset.symbol}
                            src={primaryAsset.image_url}
                            size={34}
                          />
                        ) : item.kind === 'spread' ? (
                          <div className="w-[34px] h-[34px] bg-[#FF5500] text-black flex flex-col items-center justify-center leading-none">
                            <Zap className="w-3.5 h-3.5" />
                            {spreadPct !== null && (
                              <span className="font-mono text-[9px] font-bold mt-0.5 tabular-nums">
                                {spreadPct.toFixed(1)}%
                              </span>
                            )}
                          </div>
                        ) : item.kind === 'news' ? (
                          <div className="w-[34px] h-[34px] border border-white/[0.18] bg-black flex items-center justify-center relative">
                            <Newspaper className="w-4 h-4 text-[#a8adb8]" />
                            {sentiment && sentiment !== 'neutral' && (
                              <span
                                className={`absolute -top-1 -right-1 w-2 h-2 ${
                                  sentiment === 'bullish' ? 'bg-[#00e676]' : 'bg-[#ff3b30]'
                                }`}
                              />
                            )}
                          </div>
                        ) : (
                          <div className="w-[34px] h-[34px] bg-white text-black flex items-center justify-center font-pixel text-[11px] font-bold">
                            BRF
                          </div>
                        )}
                      </div>

                      {/* Center Content */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5">
                          {item.kind === 'spread' && verdict === 'actionable' && (
                            <span className="text-[10px] font-mono font-bold text-[#00e676] uppercase tracking-[0.06em]">
                              ACTIONABLE GAP
                            </span>
                          )}
                          {item.kind === 'spread' && verdict === 'thin_liquidity' && (
                            <span className="text-[10px] font-mono font-bold text-yellow-300 uppercase tracking-[0.06em]">
                              THIN POOL
                            </span>
                          )}
                          {item.kind === 'news' && (
                            <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-[#FF5500]">
                              {newsSource ?? 'NEWS'}
                            </span>
                          )}
                          {item.severity === 'high' && (
                            <span className="text-[10px] font-mono font-bold uppercase tracking-[0.06em] text-[#ff3b30]">
                              · HIGH IMPACT
                            </span>
                          )}
                        </div>

                        <h3 className="text-[14.5px] font-semibold text-white leading-snug group-hover:text-white truncate sm:whitespace-normal">
                          {headline}
                        </h3>

                        <p className="text-[12.5px] text-[#8b949e] leading-snug mt-0.5 line-clamp-1">
                          {subtitle}
                        </p>

                        {/* Compact inline asset chips for multi-asset spreads & news */}
                        {(item.kind === 'news' || item.kind === 'spread' || item.kind === 'brief') &&
                          relatedAssets.length > 0 && (
                            <div
                              className="flex flex-wrap items-center gap-1.5 mt-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {relatedAssets.slice(0, 3).map((asset) => {
                                const up = (asset.price_change_24h ?? 0) >= 0;
                                return (
                                  <Link
                                    key={asset.coingecko_id}
                                    href={`/asset/${asset.coingecko_id}`}
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-black border border-white/[0.14] hover:border-[#FF5500] text-[11px] font-mono transition-colors"
                                  >
                                    <span className="font-bold text-white">
                                      {asset.symbol.toUpperCase()}
                                    </span>
                                    <span className="text-[#a8adb8] tabular-nums">
                                      {formatPrice(asset.price_usd)}
                                    </span>
                                    {asset.price_change_24h !== null && (
                                      <span
                                        className={`tabular-nums ${
                                          up ? 'text-[#00e676]' : 'text-[#ff3b30]'
                                        }`}
                                      >
                                        {formatPercent(asset.price_change_24h)}
                                      </span>
                                    )}
                                  </Link>
                                );
                              })}
                            </div>
                          )}

                        {/* Expanded inline details */}
                        {isExpanded && (
                          <div
                            className="mt-3 pt-3 border-t border-white/[0.1] space-y-2.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {item.body && (
                              <p className="text-[13px] text-[#d4d8e0] leading-relaxed whitespace-pre-line">
                                {item.body}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              {primaryAsset && (
                                <Link
                                  href={`/asset/${primaryAsset.coingecko_id}`}
                                  className="te-btn-white px-3 py-1 text-[12px] font-bold inline-flex items-center gap-1"
                                >
                                  <span>Open {primaryAsset.symbol.toUpperCase()}</span>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </Link>
                              )}
                              {newsUrl && (
                                <a
                                  href={newsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="te-btn-outline px-3 py-1 text-[12px] font-semibold inline-flex items-center gap-1"
                                >
                                  <span>Read article</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  openCopilot({
                                    pulseItemId: item.id,
                                    activeAssetId: primaryAsset?.coingecko_id,
                                    initialPrompt: `Break down "${headline}" — what is driving this and which Solana token has the best execution?`,
                                  })
                                }
                                className="te-btn-orange px-3 py-1 text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Terminal className="w-3 h-3" />
                                <span>Ask Copilot</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right Live Telemetry + Hover Actions */}
                      <div
                        className="shrink-0 flex items-center gap-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {primaryAsset &&
                          Array.isArray(primaryAsset.sparkline_7d) &&
                          primaryAsset.sparkline_7d.length > 2 && (
                            <div className="hidden sm:block">
                              <Sparkline
                                data={primaryAsset.sparkline_7d}
                                positive={isUp}
                                width={64}
                                height={24}
                              />
                            </div>
                          )}

                        <div className="text-right tabular-nums min-w-[68px]">
                          {primaryAsset ? (
                            <>
                              <div className="text-[13px] font-mono font-semibold text-white leading-tight">
                                {formatPrice(primaryAsset.price_usd)}
                              </div>
                              <div
                                className={`text-[12px] font-mono font-bold leading-tight mt-0.5 ${
                                  isUp ? 'text-[#00e676]' : 'text-[#ff3b30]'
                                }`}
                              >
                                {formatPercent(liveChg)}
                              </div>
                            </>
                          ) : (
                            <div className="text-[11px] font-mono text-[#767b85]">
                              {formatShortTime(item.created_at)}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-mono text-[#767b85] tabular-nums w-7 text-right hidden sm:inline">
                            {formatShortTime(item.created_at)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openCopilot({
                                pulseItemId: item.id,
                                activeAssetId: primaryAsset?.coingecko_id,
                                initialPrompt: `Break down "${headline}" for Solana RWA traders.`,
                              })
                            }
                            title="Ask Copilot"
                            aria-label="Ask Copilot"
                            className="w-7 h-7 border border-white/[0.12] opacity-70 group-hover:opacity-100 hover:border-[#FF5500] hover:bg-[#FF5500] hover:text-black text-[#a8adb8] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Terminal className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT STICKY COLUMN: Live Actionable Radar */}
        <aside className="bg-black lg:sticky lg:top-[56px] lg:h-[calc(100vh-56px)] lg:overflow-y-auto divide-y divide-white/[0.14]">
          {/* Panel 1: Live Multi-Issuer Price Gaps */}
          <section className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-[#FF5500]" />
                <h2 className="text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-white">
                  Live Price Gaps
                </h2>
              </div>
              <span className="text-[10px] font-mono text-[#767b85]">BEST EXECUTION</span>
            </div>

            {liveSpreads.length === 0 ? (
              <p className="text-[12px] text-[#767b85]">
                Issuers are tightly aligned right now (&lt;0.15% gap).
              </p>
            ) : (
              <div className="space-y-2">
                {liveSpreads.map(({ group, spread }) => {
                  const clean = getCleanAssetDisplay(group.primary);
                  return (
                    <Link
                      key={group.key}
                      href={`/asset/${spread.cheaper.coingecko_id}`}
                      className="block p-3 border border-white/[0.14] hover:border-[#FF5500] bg-white/[0.015] hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[13px] font-bold text-white">
                            {clean.displaySymbol}
                          </span>
                          <span className="text-[12px] text-[#8b949e] truncate">
                            {clean.displayName}
                          </span>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                            spread.actionable
                              ? 'bg-[#FF5500] text-black'
                              : 'border border-white/25 text-white'
                          }`}
                        >
                          -{spread.spread_pct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11.5px] font-mono tabular-nums text-[#a8adb8]">
                        <span>
                          <span className="text-[#00e676]">
                            {spread.cheaper.symbol.toUpperCase()}
                          </span>{' '}
                          {formatPrice(spread.cheaper.price_usd)} vs{' '}
                          {spread.pricier.symbol.toUpperCase()}{' '}
                          {formatPrice(spread.pricier.price_usd)}
                        </span>
                        <span className="text-[#767b85]">
                          {getShortProviderName(spread.cheaper.issuer)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Panel 2: Live Movers Right Now */}
          <section className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                {moversMode === 'gainers' ? (
                  <TrendingUp className="w-3.5 h-3.5 text-[#00e676]" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-[#ff3b30]" />
                )}
                <h2 className="text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-white">
                  Movers Right Now
                </h2>
              </div>

              <div className="flex items-center border border-white/[0.14]">
                <button
                  type="button"
                  onClick={() => setMoversMode('gainers')}
                  className={`px-2 py-0.5 text-[10px] font-mono font-bold uppercase cursor-pointer ${
                    moversMode === 'gainers'
                      ? 'bg-[#00e676] text-black'
                      : 'text-[#8b949e] hover:text-white'
                  }`}
                >
                  Up
                </button>
                <button
                  type="button"
                  onClick={() => setMoversMode('losers')}
                  className={`px-2 py-0.5 text-[10px] font-mono font-bold uppercase cursor-pointer ${
                    moversMode === 'losers'
                      ? 'bg-[#ff3b30] text-black'
                      : 'text-[#8b949e] hover:text-white'
                  }`}
                >
                  Down
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.08] border border-white/[0.14]">
              {liveMovers.map((asset) => {
                const clean = getCleanAssetDisplay(asset);
                const up = (asset.price_change_24h ?? 0) >= 0;
                return (
                  <Link
                    key={asset.coingecko_id}
                    href={`/asset/${asset.coingecko_id}`}
                    className="flex items-center justify-between gap-2.5 px-3 py-2.5 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AssetAvatar
                        name={clean.displayName}
                        symbol={clean.displaySymbol}
                        src={asset.image_url}
                        size={24}
                      />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-white truncate leading-tight">
                          {clean.displayName}
                        </div>
                        <div className="text-[10.5px] font-mono text-[#767b85]">
                          {clean.displaySymbol} · {clean.providerShort}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {Array.isArray(asset.sparkline_7d) && asset.sparkline_7d.length > 2 && (
                        <Sparkline
                          data={asset.sparkline_7d}
                          positive={up}
                          width={42}
                          height={18}
                        />
                      )}
                      <div className="text-right font-mono tabular-nums min-w-[58px]">
                        <div className="text-[12px] text-white leading-tight">
                          {formatPrice(asset.price_usd)}
                        </div>
                        <div
                          className={`text-[11px] font-bold leading-tight ${
                            up ? 'text-[#00e676]' : 'text-[#ff3b30]'
                          }`}
                        >
                          {formatPercent(asset.price_change_24h)}
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Panel 3: Instant Copilot Queries */}
          <section className="p-4 sm:p-5">
            <div className="text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-[#767b85] mb-2.5">
              Quick Desk Prompts
            </div>
            <div className="space-y-1.5">
              {[
                'Which multi-issuer spread is most actionable right now?',
                'What’s driving today’s biggest stock & ETF moves?',
                'Compare PAXG vs XAUT0 liquidity and pricing',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => openCopilot({ initialPrompt: prompt })}
                  className="w-full text-left px-3 py-2 border border-white/[0.12] hover:border-[#FF5500] text-[12px] text-[#c4c9d4] hover:text-white flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="truncate">{prompt}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#FF5500] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
