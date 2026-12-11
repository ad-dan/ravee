'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  assessGroupSpread,
  getAssetRouteSlug,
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
  Share2,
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
import { HardwareEmptyState } from './ui/Primitives';
import { ShareBlinkModal, type ShareBlinkTarget } from './ShareBlinkModal';

type FeedTab = 'all' | 'spread' | 'news' | 'alert' | 'brief';
type MobileSection = 'wire' | 'radar';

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
  const [mobileSection, setMobileSection] = useState<MobileSection>('wire');
  const [moversMode, setMoversMode] = useState<'gainers' | 'losers'>('gainers');
  const [briefExpanded, setBriefExpanded] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [incomingCount, setIncomingCount] = useState(0);
  const [shareTarget, setShareTarget] = useState<ShareBlinkTarget | null>(null);

  const {
    data: pulseItems = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['ravee-pulse'],
    queryFn: () => fetchPulseItems({ limit: 80 }),
    staleTime: 60_000,
  });

  const { data: assets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 120_000,
  });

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

  const liveSpreads = useMemo(() => {
    return groups
      .map((g) => ({ group: g, spread: assessGroupSpread(g) }))
      .filter(
        (
          x
        ): x is {
          group: (typeof groups)[number];
          spread: NonNullable<ReturnType<typeof assessGroupSpread>>;
        } =>
          x.spread !== null &&
          x.spread.spread_pct >= 0.15 &&
          x.spread.spread_pct < 15 &&
          x.spread.min_liquidity_usd >= 10_000
      )
      .sort((a, b) => {
        if (a.spread.actionable !== b.spread.actionable) {
          return a.spread.actionable ? -1 : 1;
        }
        return b.spread.spread_pct - a.spread.spread_pct;
      })
      .slice(0, 5);
  }, [groups]);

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

  const wireItems = useMemo(() => {
    if (tab !== 'all') {
      return pulseItems.filter((i) => i.kind === tab);
    }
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
    <div className="w-full min-h-screen bg-[#060607]">
      {/* Compact Command Top Bar */}
      <div className="sticky top-14 md:top-0 z-30 bg-[#060607]/95 backdrop-blur-md border-b border-white/[0.11] px-4 sm:px-6 h-[58px] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <h1 className="font-pixel text-[20px] font-bold tracking-[-0.02em] text-[#F5F5F7] leading-none">
              News
            </h1>
            <span
              className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-white/[0.14] bg-[#0B0C0E] text-[11.5px] font-medium text-[#A1A7B3]"
              title={
                realtimeLive
                  ? 'Live updates connected'
                  : 'Refreshing live updates'
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  realtimeLive ? 'bg-[#00DC82] te-led-pulse' : 'bg-[#F5B800]'
                }`}
              />
              {realtimeLive ? 'Live' : 'Syncing'}
            </span>
            {incomingCount > 0 && (
              <span className="px-1.5 py-0.5 bg-[#00DC82]/15 border border-[#00DC82]/35 text-[#00DC82] text-[11px] font-bold tabular-nums">
                +{incomingCount} new
              </span>
            )}
          </div>

          <div
            role="tablist"
            aria-label="News filters"
            className="hidden md:flex items-center gap-1 pl-3 border-l border-white/[0.11]"
          >
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.key)}
                  className={`px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#F5F2EB] text-[#060607]'
                      : 'text-[#A1A7B3] hover:text-[#F5F5F7] hover:bg-[#111317]'
                  }`}
                >
                  <span>{t.label}</span>
                  {typeof t.count === 'number' && t.count > 0 && (
                    <span
                      className={`text-[11px] tabular-nums ${
                        active ? 'text-[#060607]/70' : 'text-[#7C8391]'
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
            className="w-9 h-9 te-btn-outline flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() =>
              openCopilot({
                initialPrompt:
                  "Give me a quick recap of today's biggest moves and news.",
              })
            }
            className="te-btn-orange h-9 px-3.5 text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ask Ravee</span>
          </button>
        </div>
      </div>

      {/* Mobile Section & Feed Controls */}
      <div className="lg:hidden border-b border-white/[0.11] bg-[#08090B]">
        <div className="grid grid-cols-2 divide-x divide-white/[0.11] border-b border-white/[0.11]">
          <button
            type="button"
            onClick={() => setMobileSection('wire')}
            className={`py-2.5 text-[13px] font-semibold cursor-pointer transition-colors ${
              mobileSection === 'wire'
                ? 'bg-[#111317] text-[#FF7A00]'
                : 'text-[#A1A7B3]'
            }`}
          >
            Feed ({wireItems.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileSection('radar')}
            className={`py-2.5 text-[13px] font-semibold cursor-pointer transition-colors ${
              mobileSection === 'radar'
                ? 'bg-[#111317] text-[#FF7A00]'
                : 'text-[#A1A7B3]'
            }`}
          >
            Spreads &amp; movers
          </button>
        </div>

        {mobileSection === 'wire' && (
          <div className="flex items-center gap-1.5 px-4 py-2 overflow-x-auto">
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`px-3 py-1 text-[12px] font-semibold shrink-0 cursor-pointer border ${
                    active
                      ? 'bg-[#F5F2EB] text-[#060607] border-[#F5F2EB]'
                      : 'text-[#A1A7B3] border-white/[0.12] bg-[#0B0C0E]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2-Column Live Desk Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_400px] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.11]">
        {/* LEFT COLUMN: Pinned Brief + Live Wire */}
        <div className={`min-w-0 ${mobileSection === 'radar' ? 'hidden lg:block' : 'block'}`}>
          {/* Pinned Desk Brief */}
          {tab === 'all' && latestBrief && (
            <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-4 sm:px-6 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 border-l-[3px] border-[#FF7A00] pl-3.5">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-pixel text-[12px] font-bold text-[#FF7A00]">
                      Market brief
                    </span>
                    <span className="text-[12px] text-[#7C8391] tabular-nums">
                      · {formatShortTime(latestBrief.created_at)}
                    </span>
                  </div>
                  <h2 className="text-[15.5px] font-semibold text-[#F5F5F7] leading-snug mb-1">
                    {latestBrief.title}
                  </h2>
                  <p className="text-[13.5px] text-[#A1A7B3] leading-relaxed">
                    {latestBrief.summary}
                  </p>

                  {briefExpanded && latestBrief.body && (
                    <div className="mt-3 pt-3 border-t border-white/[0.1] text-[13.5px] text-[#D4D8E0] leading-relaxed whitespace-pre-line">
                      {latestBrief.body}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBriefExpanded((v) => !v)}
                    className="h-8 px-2.5 te-btn-outline text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{briefExpanded ? 'Hide' : 'Read'}</span>
                    {briefExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openCopilot({
                        pulseItemId: latestBrief.id,
                        initialPrompt: 'Tell me more about this brief and what to watch next.',
                      })
                    }
                    title="Ask about this brief"
                    aria-label="Ask about this brief"
                    className="h-8 w-8 te-btn-outline hover:border-[#FF7A00] text-[#FF7A00] flex items-center justify-center cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Wire Stream */}
          {isLoading ? (
            <div className="divide-y divide-white/[0.08]">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="px-4 sm:px-6 py-4 flex items-center gap-4">
                  <div className="w-9 h-9 ravee-skeleton shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-3/5 ravee-skeleton" />
                    <div className="h-3.5 w-4/5 ravee-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          ) : wireItems.length === 0 ? (
            <HardwareEmptyState
              variant="signal"
              title="Nothing here yet"
              action={
                tab !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setTab('all')}
                    className="te-btn-outline px-4 py-2 text-[13px] font-semibold cursor-pointer"
                  >
                    Show all
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-white/[0.08]">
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

                const headline =
                  item.kind === 'alert' && primaryAsset && cleanAsset && liveChg !== null
                    ? `${cleanAsset.displayName} (${cleanAsset.displaySymbol}) ${
                        liveChg >= 0 ? 'up' : 'down'
                      } ${Math.abs(liveChg).toFixed(1)}%`
                    : cleanSignalTitle(item.title);

                const subtitle =
                  item.kind === 'alert' && primaryAsset && cleanAsset
                    ? `${primaryAsset.symbol.toUpperCase()} · ${cleanAsset.providerShort} · ${formatCompactUsd(
                        primaryAsset.dex_liquidity_usd
                      )} liquidity · ${formatCompactUsd(primaryAsset.volume_24h)} 24h vol`
                    : item.kind === 'news'
                      ? `${newsSource ? `${newsSource} · ` : ''}${item.summary}`
                      : item.summary;

                return (
                  <div
                    key={item.id}
                    onClick={() =>
                      setExpandedRowId((prev) => (prev === item.id ? null : item.id))
                    }
                    className="group px-4 sm:px-6 py-4 hover:bg-[#0B0C0E] transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5">
                      {/* Left Visual Anchor */}
                      <div className="shrink-0 pt-0.5">
                        {item.kind === 'alert' && primaryAsset ? (
                          <AssetAvatar
                            name={cleanAsset?.displayName ?? primaryAsset.name}
                            symbol={cleanAsset?.displaySymbol ?? primaryAsset.symbol}
                            src={primaryAsset.image_url}
                            size={36}
                          />
                        ) : item.kind === 'spread' ? (
                          <div className="w-[36px] h-[36px] bg-[#FF7A00] text-[#060607] flex flex-col items-center justify-center leading-none">
                            <Zap className="w-3.5 h-3.5" />
                            {spreadPct !== null && (
                              <span className="text-[10px] font-bold mt-0.5 tabular-nums">
                                {spreadPct.toFixed(1)}%
                              </span>
                            )}
                          </div>
                        ) : item.kind === 'news' ? (
                          <div className="w-[36px] h-[36px] border border-white/[0.16] bg-[#0B0C0E] flex items-center justify-center relative">
                            <Newspaper className="w-4 h-4 text-[#A1A7B3]" />
                            {sentiment && sentiment !== 'neutral' && (
                              <span
                                className={`absolute -top-1 -right-1 w-2.5 h-2.5 ${
                                  sentiment === 'bullish' ? 'bg-[#00DC82]' : 'bg-[#FF3B5C]'
                                }`}
                              />
                            )}
                          </div>
                        ) : (
                          <div className="w-[36px] h-[36px] bg-[#F5F2EB] text-[#060607] flex items-center justify-center font-pixel text-[11px] font-bold">
                            BRF
                          </div>
                        )}
                      </div>

                      {/* Center Content */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap text-[11.5px] font-semibold">
                          {item.kind === 'spread' && verdict === 'actionable' && (
                            <span className="text-[#00DC82]">Good liquidity</span>
                          )}
                          {item.kind === 'spread' && verdict === 'thin_liquidity' && (
                            <span className="text-[#F5B800]">Low liquidity</span>
                          )}
                          {item.kind === 'news' && (
                            <span className="text-[#FF7A00]">{newsSource ?? 'News'}</span>
                          )}
                          {item.severity === 'high' && (
                            <span className="text-[#FF3B5C]">High impact</span>
                          )}
                        </div>

                        <h3 className="text-[15px] font-semibold text-[#F5F5F7] leading-snug">
                          {headline}
                        </h3>

                        <p className="text-[13px] text-[#A1A7B3] leading-snug mt-0.5 line-clamp-1">
                          {subtitle}
                        </p>

                        {(item.kind === 'news' || item.kind === 'spread' || item.kind === 'brief') &&
                          relatedAssets.length > 0 && (
                            <div
                              className="flex flex-wrap items-center gap-1.5 mt-2.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {relatedAssets.slice(0, 3).map((asset) => {
                                const up = (asset.price_change_24h ?? 0) >= 0;
                                return (
                                  <Link
                                    key={asset.coingecko_id}
                                    href={`/asset/${getAssetRouteSlug(asset)}?provider=${encodeURIComponent(asset.coingecko_id)}`}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#08090B] border border-white/[0.14] hover:border-[#FF7A00] text-[12px] transition-colors tabular-nums"
                                  >
                                    <span className="font-semibold text-[#F5F5F7]">
                                      {asset.symbol.toUpperCase()}
                                    </span>
                                    <span className="text-[#A1A7B3]">
                                      {formatPrice(asset.price_usd)}
                                    </span>
                                    {asset.price_change_24h !== null && (
                                      <span
                                        className={`font-semibold ${
                                          up ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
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

                        {isExpanded && (
                          <div
                            className="mt-3 pt-3 border-t border-white/[0.1] space-y-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {item.body && (
                              <p className="text-[13.5px] text-[#D4D8E0] leading-relaxed whitespace-pre-line">
                                {item.body}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              {primaryAsset && (
                                <Link
                                  href={`/asset/${getAssetRouteSlug(primaryAsset)}?provider=${encodeURIComponent(primaryAsset.coingecko_id)}`}
                                  className="te-btn-white px-3 py-1.5 text-[12px] font-bold inline-flex items-center gap-1"
                                >
                                  <span>Open {primaryAsset.symbol.toUpperCase()}</span>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </Link>
                              )}
                              {primaryAsset?.solana_mint && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const c = getCleanAssetDisplay(primaryAsset);
                                    setShareTarget({
                                      kind: 'asset',
                                      actionId: primaryAsset.coingecko_id,
                                      pagePath: `/asset/${getAssetRouteSlug(primaryAsset)}?provider=${encodeURIComponent(primaryAsset.coingecko_id)}`,
                                      title: `Buy ${c.displaySymbol}`,
                                      subtitle: `${formatPrice(primaryAsset.price_usd)}${
                                        primaryAsset.price_change_24h != null
                                          ? ` (${formatPercent(primaryAsset.price_change_24h)})`
                                          : ''
                                      } · ${c.providerShort}`,
                                      shareText: `${headline}. Buy ${c.displaySymbol} on Solana:`,
                                    });
                                  }}
                                  className="te-btn-outline px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Share2 className="w-3 h-3 text-[#A1A7B3]" />
                                  <span>Share</span>
                                </button>
                              )}
                              {newsUrl && (
                                <a
                                  href={newsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="te-btn-outline px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1"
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
                                    initialPrompt: `Explain "${headline}" and which version has the best price and liquidity.`,
                                  })
                                }
                                className="te-btn-orange px-3 py-1.5 text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Terminal className="w-3 h-3" />
                                <span>Ask Ravee</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right Live Telemetry */}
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
                                width={60}
                                height={22}
                                showFill={false}
                              />
                            </div>
                          )}

                        <div className="text-right tabular-nums min-w-[66px]">
                          {primaryAsset ? (
                            <>
                              <div className="text-[13.5px] font-semibold text-[#F5F5F7] leading-tight">
                                {formatPrice(primaryAsset.price_usd)}
                              </div>
                              <div
                                className={`text-[12px] font-semibold leading-tight mt-0.5 ${
                                  isUp ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                                }`}
                              >
                                {formatPercent(liveChg)}
                              </div>
                            </>
                          ) : (
                            <div className="text-[12px] text-[#7C8391]">
                              {formatShortTime(item.created_at)}
                            </div>
                          )}
                        </div>
                        {primaryAsset?.solana_mint && (
                          <button
                            type="button"
                            aria-label={`Share ${primaryAsset.symbol.toUpperCase()} Blink`}
                            title="Share Solana Blink"
                            onClick={() => {
                              const c = getCleanAssetDisplay(primaryAsset);
                              setShareTarget({
                                kind: 'asset',
                                actionId: primaryAsset.coingecko_id,
                                pagePath: `/asset/${getAssetRouteSlug(primaryAsset)}?provider=${encodeURIComponent(primaryAsset.coingecko_id)}`,
                                title: `Buy ${c.displaySymbol}`,
                                subtitle: `${formatPrice(primaryAsset.price_usd)}${
                                  primaryAsset.price_change_24h != null
                                    ? ` (${formatPercent(primaryAsset.price_change_24h)})`
                                    : ''
                                } · ${c.providerShort}`,
                                shareText: `${headline}. Buy ${c.displaySymbol} on Solana:`,
                              });
                            }}
                            className="w-7 h-7 flex items-center justify-center border border-white/[0.12] text-[#7C8391] hover:text-[#FF7A00] hover:border-[#FF7A00]/60 transition-colors cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <div className="flex items-center gap-1.5">
                          <span className="text-[12px] text-[#7C8391] tabular-nums w-7 text-right hidden sm:inline">
                            {formatShortTime(item.created_at)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openCopilot({
                                pulseItemId: item.id,
                                activeAssetId: primaryAsset?.coingecko_id,
                                initialPrompt: `Explain "${headline}" in plain English.`,
                              })
                            }
                            title="Ask Ravee"
                            aria-label="Ask Ravee about this item"
                            className="w-8 h-8 border border-white/[0.12] opacity-80 sm:opacity-65 group-hover:opacity-100 hover:border-[#FF7A00] hover:bg-[#FF7A00] hover:text-[#060607] text-[#A1A7B3] flex items-center justify-center transition-colors cursor-pointer"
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
        <aside
          className={`bg-[#060607] lg:sticky lg:top-[58px] lg:h-[calc(100vh-58px)] lg:overflow-y-auto divide-y divide-white/[0.11] ${
            mobileSection === 'wire' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Panel 1: Live Multi-Issuer Price Spreads */}
          <section className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-[#FF7A00]" />
                <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                  Price gaps
                </h2>
              </div>
            </div>

            {liveSpreads.length === 0 ? (
              <p className="text-[13px] text-[#7C8391]">
                None right now.
              </p>
            ) : (
              <div className="space-y-2.5">
                {liveSpreads.map(({ group, spread }) => {
                  const clean = getCleanAssetDisplay(group.primary);
                  return (
                    <Link
                      key={group.key}
                      href={`/asset/${getAssetRouteSlug(spread.cheaper)}?provider=${encodeURIComponent(spread.cheaper.coingecko_id)}`}
                      className="block p-3 border border-white/[0.12] hover:border-[#FF7A00] bg-[#0B0C0E] hover:bg-[#111317] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[13.5px] font-bold text-[#F5F5F7]">
                            {clean.displaySymbol}
                          </span>
                          <span className="text-[12.5px] text-[#A1A7B3] truncate">
                            {clean.displayName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                          <span
                            className={`px-1.5 py-0.5 text-[11px] font-semibold ${
                              spread.actionable
                                ? 'bg-[#00DC82]/12 text-[#00DC82]'
                                : 'bg-[#F5B800]/12 text-[#F5B800]'
                            }`}
                          >
                            {spread.actionable ? 'Good liquidity' : 'Low liquidity'}
                          </span>
                          <span className="px-1.5 py-0.5 bg-[#FF7A00] text-[#060607] text-[11.5px] font-bold">
                            {spread.spread_pct.toFixed(2)}%
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[12px] tabular-nums text-[#A1A7B3]">
                        <span>
                          <span className="text-[#00DC82] font-semibold">
                            {spread.cheaper.symbol.toUpperCase()}
                          </span>{' '}
                          {formatPrice(spread.cheaper.price_usd)} vs{' '}
                          {spread.pricier.symbol.toUpperCase()}{' '}
                          {formatPrice(spread.pricier.price_usd)}
                        </span>
                        <span className="text-[#7C8391]">
                          {getShortProviderName(spread.cheaper.issuer)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Panel 2: Movers Right Now */}
          <section className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                {moversMode === 'gainers' ? (
                  <TrendingUp className="w-4 h-4 text-[#00DC82]" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-[#FF3B5C]" />
                )}
                <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                  Movers
                </h2>
              </div>

              <div className="flex items-center border border-white/[0.16] divide-x divide-white/[0.16]">
                <button
                  type="button"
                  onClick={() => setMoversMode('gainers')}
                  className={`px-2.5 py-1 text-[11.5px] font-bold cursor-pointer transition-colors ${
                    moversMode === 'gainers'
                      ? 'bg-[#00DC82] text-[#060607]'
                      : 'text-[#A1A7B3] hover:text-[#F5F5F7]'
                  }`}
                >
                  Up
                </button>
                <button
                  type="button"
                  onClick={() => setMoversMode('losers')}
                  className={`px-2.5 py-1 text-[11.5px] font-bold cursor-pointer transition-colors ${
                    moversMode === 'losers'
                      ? 'bg-[#FF3B5C] text-[#060607]'
                      : 'text-[#A1A7B3] hover:text-[#F5F5F7]'
                  }`}
                >
                  Down
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06] border border-white/[0.12] bg-[#0B0C0E]">
              {liveMovers.map((asset) => {
                const clean = getCleanAssetDisplay(asset);
                const up = (asset.price_change_24h ?? 0) >= 0;
                return (
                  <Link
                    key={asset.coingecko_id}
                    href={`/asset/${getAssetRouteSlug(asset)}`}
                    className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 hover:bg-[#111317] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AssetAvatar
                        name={clean.displayName}
                        symbol={clean.displaySymbol}
                        src={asset.image_url}
                        size={26}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#F5F5F7] truncate leading-tight">
                          {clean.displayName}
                        </div>
                        <div className="text-[11.5px] text-[#7C8391]">
                          {clean.displaySymbol} · {clean.providerShort}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {Array.isArray(asset.sparkline_7d) &&
                        asset.sparkline_7d.length > 2 && (
                          <Sparkline
                            data={asset.sparkline_7d}
                            positive={up}
                            width={42}
                            height={18}
                            showFill={false}
                          />
                        )}
                      <div className="text-right tabular-nums min-w-[58px]">
                        <div className="text-[12.5px] font-medium text-[#F5F5F7] leading-tight">
                          {formatPrice(asset.price_usd)}
                        </div>
                        <div
                          className={`text-[12px] font-bold leading-tight ${
                            up ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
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

          {/* Panel 3: Quick Desk Prompts */}
          <section className="p-4 sm:p-5">
            <h2 className="font-pixel text-[13px] font-bold text-[#A1A7B3] mb-3">
              Quick questions
            </h2>
            <div className="space-y-2">
              {[
                'Where are the biggest price gaps right now?',
                "What's driving today's biggest stock and ETF moves?",
                'Compare PAXG and XAUT0 price and liquidity',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => openCopilot({ initialPrompt: prompt })}
                  className="w-full text-left px-3.5 py-2.5 bg-[#0B0C0E] border border-white/[0.12] hover:border-[#FF7A00] text-[12.5px] text-[#D4D8E0] hover:text-[#F5F5F7] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span>{prompt}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#FF7A00] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>

      <ShareBlinkModal
        open={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        target={shareTarget}
      />
    </div>
  );
}
