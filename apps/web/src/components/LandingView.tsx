'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ArrowRight, Menu, X } from 'lucide-react';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type RwaAsset,
  type RwaCategory,
  type RwaMarketOverview,
} from '@ravee/shared';
import { fetchAssets, fetchOverview } from '@/lib/api';
import {
  formatCompactUsd,
  formatPercent,
  formatPrice,
  getMarketClockStatus,
  type MarketClockStatus,
} from '@/lib/format';
import { useUI } from './Providers';
import { ModalDialog } from './ui/Primitives';
import { RaveeMark } from './RaveeMark';
import { Sparkline } from './Sparkline';
import {
  LandingOscilloscope,
  type OscilloscopeChannelSignal,
} from './LandingOscilloscope';

const CHANNEL_TABS: Array<{ id: RwaCategory; label: string }> = [
  { id: 'stocks', label: 'Stocks' },
  { id: 'etfs', label: 'ETFs' },
  { id: 'treasuries', label: 'Treasuries' },
  { id: 'commodities', label: 'Gold' },
];

const FEATURED_CATEGORIES: Array<{ id: RwaCategory; label: string }> = [
  { id: 'stocks', label: 'US Stocks' },
  { id: 'etfs', label: 'ETFs' },
  { id: 'treasuries', label: 'Treasuries' },
  { id: 'commodities', label: 'Gold' },
];

const CATEGORY_LABELS: Record<RwaCategory, string> = {
  stocks: 'US Stocks',
  etfs: 'ETFs',
  treasuries: 'Treasuries',
  commodities: 'Gold',
};

const MOBILE_NAV_LINKS = [
  { href: '/markets', label: 'Markets' },
  { href: '/baskets', label: 'Baskets' },
  { href: '/leverage', label: 'Leverage' },
  { href: '/pulse', label: 'Pulse' },
  { href: '/news', label: 'News' },
  { href: '/portfolio', label: 'Portfolio' },
];

type ModuleId = 'clock' | 'issuers' | 'baskets' | 'copilot';

interface WorkbenchModule {
  id: ModuleId;
  title: string;
  summary: string;
  href: string;
  cta: string;
}

const WORKBENCH_MODULES: WorkbenchModule[] = [
  {
    id: 'clock',
    title: 'Open 24/7',
    summary: 'Trade stocks and gold when Wall Street is closed.',
    href: '/markets',
    cta: 'Open markets',
  },
  {
    id: 'issuers',
    title: 'Compare issuers',
    summary: 'Check prices and DEX pool depth side by side.',
    href: '/markets',
    cta: 'Compare spreads',
  },
  {
    id: 'baskets',
    title: 'Baskets and leverage',
    summary: 'Build weighted indices, set recurring buys, or borrow on Kamino.',
    href: '/baskets',
    cta: 'Explore baskets',
  },
  {
    id: 'copilot',
    title: 'Ravee Copilot',
    summary: 'Press ⌘J to ask about spreads, liquidity, and news.',
    href: '/markets',
    cta: 'Try Copilot',
  },
];

const BASKET_BARS = [
  { ticker: 'NVDA', weight: 35, color: '#FF7A00' },
  { ticker: 'SPY', weight: 30, color: '#F5F2EB' },
  { ticker: 'XAU', weight: 20, color: '#00DC82' },
  { ticker: 'USDY', weight: 15, color: '#7C8391' },
];

export interface LandingViewProps {
  initialAssets?: RwaAsset[];
  initialOverview?: RwaMarketOverview | null;
}

export function LandingView({ initialAssets, initialOverview }: LandingViewProps = {}) {
  const { openCopilot } = useUI();
  const [scrolled, setScrolled] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeChannel, setActiveChannel] = useState<RwaCategory>('stocks');
  const [activeModule, setActiveModule] = useState<ModuleId>('clock');
  const [clock, setClock] = useState<MarketClockStatus | null>(null);

  const channelTabRefs = useRef<Partial<Record<RwaCategory, HTMLButtonElement | null>>>({});
  const workbenchTabRefs = useRef<Partial<Record<ModuleId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setClock(getMarketClockStatus());
    const id = setInterval(() => setClock(getMarketClockStatus()), 30_000);
    return () => clearInterval(id);
  }, []);

  const {
    data: assets = [],
    isLoading: assetsLoading,
    isError: assetsError,
    refetch: refetchAssets,
  } = useQuery<RwaAsset[]>({
    queryKey: ['landing-assets'],
    queryFn: () => fetchAssets({ sort: 'market_cap', order: 'desc', limit: 80 }),
    initialData: initialAssets && initialAssets.length > 0 ? initialAssets : undefined,
    staleTime: 60_000,
  });

  const {
    data: overview,
    refetch: refetchOverview,
  } = useQuery<RwaMarketOverview>({
    queryKey: ['landing-overview'],
    queryFn: () => fetchOverview(),
    initialData: initialOverview ?? undefined,
    staleTime: 60_000,
  });

  const { channelSignal, leadAsset } = useMemo<{
    channelSignal: OscilloscopeChannelSignal;
    leadAsset: RwaAsset | null;
  }>(() => {
    const inCat = assets.filter((a) => a.category === activeChannel);
    const withSpark = inCat.find(
      (a) => Array.isArray(a.sparkline_7d) && a.sparkline_7d.length >= 8
    );
    const lead = withSpark ?? inCat[0] ?? null;
    const avgChange =
      overview?.by_category?.[activeChannel]?.avg_change_24h ??
      lead?.price_change_24h ??
      0;

    return {
      leadAsset: lead,
      channelSignal: {
        category: activeChannel,
        samples: Array.isArray(lead?.sparkline_7d) ? lead.sparkline_7d : [],
        avgChange24h: avgChange,
        leadSymbol: lead ? getCleanAssetDisplay(lead).displaySymbol : activeChannel.toUpperCase(),
      },
    };
  }, [assets, activeChannel, overview]);

  const featuredCards = useMemo(() => {
    return FEATURED_CATEGORIES.map((cat) => {
      const inCat = assets.filter((a) => a.category === cat.id);
      const best =
        inCat.find(
          (a) =>
            Array.isArray(a.sparkline_7d) &&
            a.sparkline_7d.length >= 8 &&
            (a.dex_liquidity_usd ?? 0) > 0
        ) ??
        inCat.find((a) => Array.isArray(a.sparkline_7d) && a.sparkline_7d.length >= 8) ??
        inCat[0] ??
        null;
      return { ...cat, asset: best };
    });
  }, [assets]);

  const multiIssuerGroup = useMemo(() => {
    const groups = new Map<string, RwaAsset[]>();
    for (const a of assets) {
      if (!a.underlying_ticker || !a.price_usd) continue;
      const key = a.underlying_ticker.toUpperCase();
      const list = groups.get(key) ?? [];
      list.push(a);
      groups.set(key, list);
    }
    let best: { ticker: string; peers: RwaAsset[] } | null = null;
    for (const [ticker, peers] of groups.entries()) {
      if (peers.length < 2) continue;
      const sorted = [...peers].sort(
        (a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0)
      );
      if (
        !best ||
        (sorted[0]?.dex_liquidity_usd ?? 0) > (best.peers[0]?.dex_liquidity_usd ?? 0)
      ) {
        best = { ticker, peers: sorted.slice(0, 3) };
      }
    }
    return best;
  }, [assets]);

  const leadDisplay = leadAsset ? getCleanAssetDisplay(leadAsset) : null;
  const leadUp = (leadAsset?.price_change_24h ?? 0) >= 0;
  const currentMod =
    WORKBENCH_MODULES.find((m) => m.id === activeModule) ?? WORKBENCH_MODULES[0];

  const copilotSamplePrompt = multiIssuerGroup
    ? `Which ${multiIssuerGroup.ticker} token has the deepest Solana pool right now?`
    : 'Which tokenized RWA has the deepest Solana DEX pool right now?';

  const handleChannelKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % CHANNEL_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + CHANNEL_TABS.length) % CHANNEL_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = CHANNEL_TABS.length - 1;

    if (nextIdx === null) return;
    e.preventDefault();
    const nextTab = CHANNEL_TABS[nextIdx];
    setActiveChannel(nextTab.id);
    channelTabRefs.current[nextTab.id]?.focus();
  };

  const handleWorkbenchKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown') nextIdx = (idx + 1) % WORKBENCH_MODULES.length;
    else if (e.key === 'ArrowUp')
      nextIdx = (idx - 1 + WORKBENCH_MODULES.length) % WORKBENCH_MODULES.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = WORKBENCH_MODULES.length - 1;

    if (nextIdx === null) return;
    e.preventDefault();
    const nextMod = WORKBENCH_MODULES[nextIdx];
    setActiveModule(nextMod.id);
    workbenchTabRefs.current[nextMod.id]?.focus();
  };

  const renderModuleViewport = (mod: WorkbenchModule) => (
    <>
      {mod.id === 'clock' && (
        <div className="space-y-8 my-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="border border-white/[0.11] bg-[#0B0C0E] p-5">
              <div className="flex items-center gap-2 text-[14px] text-[#A1A7B3]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    clock?.nyseOpen ? 'bg-[#00DC82]' : 'bg-[#7C8391]'
                  }`}
                />
                <span>New York (NYSE)</span>
              </div>
              <div className="mt-3 font-pixel text-[28px] font-bold text-[#F5F5F7] tabular-nums">
                {clock === null ? '--' : clock.nyseOpen ? 'Open' : 'Closed'}
              </div>
              <div className="mt-1 text-[14px] text-[#7C8391] tabular-nums">
                {clock === null
                  ? 'Mon to Fri, 9:30 to 16:00 ET'
                  : clock.nyseOpen
                    ? 'Closes 16:00 ET · Weekends closed'
                    : 'After hours · Mon to Fri, 9:30 to 16:00 ET'}
              </div>
            </div>

            <div className="border border-[#FF7A00]/45 bg-[#0B0C0E] p-5">
              <div className="flex items-center gap-2 text-[14px] text-[#F5F5F7]">
                <span className="w-2 h-2 rounded-full bg-[#00DC82] te-led-pulse" />
                <span>Solana Mainnet</span>
              </div>
              <div className="mt-3 font-pixel text-[28px] font-bold text-[#FF7A00] tabular-nums">
                Open 24/7
              </div>
              <div className="mt-1 text-[14px] text-[#A1A7B3] tabular-nums">
                {overview
                  ? `${overview.total_assets} markets · ${formatCompactUsd(
                      overview.total_market_cap
                    )}`
                  : 'Continuous settlement'}
              </div>
            </div>
          </div>
        </div>
      )}

      {mod.id === 'issuers' && (
        <div className="my-auto">
          {multiIssuerGroup ? (
            <div>
              {(() => {
                const prices = multiIssuerGroup.peers
                  .map((p) => p.price_usd)
                  .filter((p): p is number => typeof p === 'number' && p > 0);
                const minP = prices.length >= 2 ? Math.min(...prices) : 0;
                const maxP = prices.length >= 2 ? Math.max(...prices) : 0;
                const spreadAbs = maxP - minP;
                const spreadPct = minP > 0 ? (spreadAbs / minP) * 100 : 0;

                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[#7C8391] pb-3 border-b border-white/[0.11] tabular-nums">
                    <span>Underlying: {multiIssuerGroup.ticker}</span>
                    <span>
                      {prices.length >= 2
                        ? `Spread ${formatPrice(spreadAbs)} (${spreadPct.toFixed(2)}%)`
                        : 'Price and DEX pool'}
                    </span>
                  </div>
                );
              })()}
              <div className="divide-y divide-white/[0.08]">
                {multiIssuerGroup.peers.map((peer, idx) => {
                  const clean = getCleanAssetDisplay(peer);
                  const maxLiq = Math.max(
                    ...multiIssuerGroup.peers.map((p) => p.dex_liquidity_usd ?? 1),
                    1
                  );
                  const pct = Math.max(
                    8,
                    Math.round(((peer.dex_liquidity_usd ?? 0) / maxLiq) * 100)
                  );
                  return (
                    <Link
                      key={peer.coingecko_id}
                      href={`/asset/${encodeURIComponent(getAssetRouteSlug(peer))}`}
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#111317] px-2 -mx-2 transition-colors duration-150"
                    >
                      <div className="flex items-center gap-3 min-w-[140px]">
                        <span
                          className={`w-2 h-2 shrink-0 ${
                            idx === 0 ? 'bg-[#FF7A00]' : 'bg-white/30'
                          }`}
                        />
                        <span className="font-semibold whitespace-nowrap text-[16px] text-[#F5F5F7]">
                          {clean.displaySymbol}
                        </span>
                        <span className="text-[14px] text-[#A1A7B3] truncate">
                          {clean.providerShort}
                        </span>
                      </div>
                      <div className="flex-1 max-w-[180px] h-1.5 bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full ${
                            idx === 0 ? 'bg-[#FF7A00]' : 'bg-[#F5F2EB]/60'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center gap-4 text-[14px] tabular-nums justify-end">
                        <span className="font-semibold text-[#F5F5F7]">
                          {formatPrice(peer.price_usd)}
                        </span>
                        <span className="text-[#A1A7B3] w-[72px] text-right">
                          {formatCompactUsd(peer.dex_liquidity_usd)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : assetsLoading && !assetsError ? (
            <div className="space-y-3" aria-label="Loading issuer comparison">
              <div className="h-5 w-48 ravee-skeleton" />
              <div className="h-12 w-full ravee-skeleton" />
              <div className="h-12 w-full ravee-skeleton" />
              <div className="h-12 w-full ravee-skeleton" />
            </div>
          ) : (
            <p className="text-[16px] text-[#A1A7B3]">
              Open any asset in Ravee to compare sibling Solana issuers side by side.
            </p>
          )}
        </div>
      )}

      {mod.id === 'baskets' && (
        <div className="space-y-6 my-auto">
          <div className="flex items-center justify-between text-[14px] text-[#A1A7B3]">
            <span>Sample RWA allocation</span>
            <span className="tabular-nums">4 assets · 100%</span>
          </div>

          {/* Tactile segmented weight bar */}
          <div className="flex h-3 w-full gap-1">
            {BASKET_BARS.map((item) => (
              <div
                key={item.ticker}
                style={{ width: `${item.weight}%`, backgroundColor: item.color }}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {BASKET_BARS.map((item) => (
              <div
                key={item.ticker}
                className="border border-white/[0.11] bg-[#0B0C0E] px-3.5 py-3 tabular-nums"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-[14px] font-semibold text-[#F5F5F7]">
                    {item.ticker}
                  </span>
                </div>
                <div className="mt-1.5 text-[16px] font-bold text-[#A1A7B3]">
                  {item.weight}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {mod.id === 'copilot' && (
        <div className="space-y-5 my-auto">
          <div className="flex items-center gap-2 text-[14px] text-[#7C8391]">
            <span>Shortcut</span>
            <kbd className="te-keycap">⌘J</kbd>
            <span aria-hidden="true">/</span>
            <kbd className="te-keycap">Ctrl+J</kbd>
          </div>

          <button
            type="button"
            onClick={() => openCopilot({ suggestedPrompts: [copilotSamplePrompt] })}
            className="te-dashed-slot w-full px-4 py-3 text-left text-[15px] sm:text-[16px] text-[#F5F5F7] flex items-center justify-between gap-3 cursor-pointer"
          >
            <span>{copilotSamplePrompt}</span>
            <ArrowUpRight className="w-4 h-4 text-[#FF7A00] shrink-0" />
          </button>

          <div className="flex items-start gap-3.5">
            <RaveeMark size={22} className="mt-1 shrink-0" />
            <p className="text-[15px] sm:text-[16px] leading-[1.55] text-[#A1A7B3] tabular-nums">
              {multiIssuerGroup && multiIssuerGroup.peers.length >= 2 ? (
                <>
                  For {multiIssuerGroup.ticker},{' '}
                  <span className="text-[#F5F5F7] font-semibold">
                    {getCleanAssetDisplay(multiIssuerGroup.peers[0]).displaySymbol}
                  </span>{' '}
                  has {formatCompactUsd(multiIssuerGroup.peers[0].dex_liquidity_usd)} in Solana DEX
                  pool depth versus {formatCompactUsd(multiIssuerGroup.peers[1].dex_liquidity_usd)}{' '}
                  for{' '}
                  <span className="text-[#F5F5F7] font-semibold">
                    {getCleanAssetDisplay(multiIssuerGroup.peers[1]).displaySymbol}
                  </span>
                  . Ask Copilot to compare live quotes before routing through Jupiter.
                </>
              ) : (
                'Ask Copilot to compare live Solana DEX pool depth, issuer spreads, and recent market news across RWA tokens.'
              )}
            </p>
          </div>
        </div>
      )}

      <div className="pt-5 border-t border-white/[0.11] flex flex-wrap items-center justify-between gap-4">
        <span className="text-[13px] text-[#7C8391]">
          {mod.id === 'baskets'
            ? 'Jupiter DCA · Kamino collateral'
            : 'Live · CoinGecko & GeckoTerminal'}
        </span>
        {mod.id === 'copilot' ? (
          <button
            type="button"
            onClick={() => openCopilot({ suggestedPrompts: [copilotSamplePrompt] })}
            className="touch-target text-[#FF7A00] hover:text-[#FF8F24] text-[14px] font-semibold inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
          >
            <span>{mod.cta}</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        ) : mod.id === 'baskets' ? (
          <div className="flex items-center gap-5">
            <Link
              href="/leverage"
              className="touch-target text-[#A1A7B3] hover:text-[#F5F5F7] text-[14px] font-semibold inline-flex items-center gap-1.5 transition-colors duration-150"
            >
              <span>Kamino leverage</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
            <Link
              href={mod.href}
              className="touch-target text-[#FF7A00] hover:text-[#FF8F24] text-[14px] font-semibold inline-flex items-center gap-1.5 transition-colors duration-150"
            >
              <span>{mod.cta}</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <Link
            href={mod.href}
            className="touch-target text-[#FF7A00] hover:text-[#FF8F24] text-[14px] font-semibold inline-flex items-center gap-1.5 transition-colors duration-150"
          >
            <span>{mod.cta}</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        )}
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#060607] text-[#F5F5F7] selection:bg-[#FF7A00] selection:text-[#060607]">
      {/* Fixed Single-Line Navigation Bar */}
      <header
        className={`fixed top-0 inset-x-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          scrolled
            ? 'bg-[#060607]/90 backdrop-blur-md border-b border-white/[0.11]'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="group inline-flex items-center gap-3 shrink-0"
            aria-label="Ravee home"
          >
            <RaveeMark size={28} />
            <span className="font-pixel text-[22px] font-bold tracking-[-0.02em] text-[#F5F5F7] lowercase leading-none">
              ravee
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-[14px] text-[#A1A7B3]"
          >
            <Link href="/markets" className="hover:text-[#F5F5F7] transition-colors duration-150">
              Markets
            </Link>
            <Link href="/baskets" className="hover:text-[#F5F5F7] transition-colors duration-150">
              Baskets
            </Link>
            <Link href="/leverage" className="hover:text-[#F5F5F7] transition-colors duration-150">
              Leverage
            </Link>
            <Link href="/news" className="hover:text-[#F5F5F7] transition-colors duration-150">
              News
            </Link>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/markets"
              className={`touch-target px-4 py-2 text-[14px] font-bold inline-flex items-center gap-1.5 shrink-0 ${
                scrolled ? 'te-btn-orange' : 'te-btn-outline'
              }`}
            >
              <span>Launch app</span>
              <ArrowRight className="w-4 h-4" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              className="md:hidden w-11 h-11 border border-white/[0.18] bg-[#0B0C0E] hover:bg-[#111317] text-[#F5F5F7] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <ModalDialog
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        ariaLabel="Mobile navigation"
        variant="sheet"
        maxWidthClass="max-w-[440px]"
      >
        <div className="bg-[#0B0C0E] border border-white/[0.18] text-[#F5F5F7]">
          <div className="px-5 h-14 border-b border-white/[0.11] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <RaveeMark size={20} />
              <span className="font-pixel text-[18px] font-bold tracking-[-0.02em] lowercase leading-none">
                ravee
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
              className="w-11 h-11 -mr-2 text-[#A1A7B3] hover:text-[#F5F5F7] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav aria-label="Mobile navigation" className="divide-y divide-white/[0.08]">
            {MOBILE_NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="min-h-[48px] px-5 py-3 flex items-center justify-between text-[15px] font-medium text-[#F5F5F7] hover:bg-[#111317] transition-colors duration-150"
              >
                <span>{item.label}</span>
                <ArrowUpRight className="w-4 h-4 text-[#7C8391]" />
              </Link>
            ))}
          </nav>

          <div className="p-4 border-t border-white/[0.11] bg-[#08090B]">
            <Link
              href="/markets"
              onClick={() => setMobileNavOpen(false)}
              className="te-btn-orange w-full min-h-[44px] px-5 py-2.5 text-[14px] font-bold inline-flex items-center justify-center gap-2"
            >
              <span>Launch app</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </ModalDialog>

      <main className="w-full">
        {/* Full-Bleed OP-1 Vector Oscilloscope Opening Hero */}
      <section className="relative min-h-[100dvh] w-full overflow-hidden flex flex-col justify-between pt-20 pb-8 border-b border-white/[0.11]">
        <div className="absolute inset-0 z-0">
          <LandingOscilloscope signal={channelSignal} />
        </div>

        <div className="h-4 sm:h-6 shrink-0" aria-hidden="true" />

        {/* Centered Monumental Ravee Mark + Display Headline + Launch CTA */}
        <div className="relative z-10 max-w-[1040px] w-full mx-auto px-5 sm:px-8 flex flex-col items-center text-center my-auto pb-28 sm:pb-40">
          <div className="group relative mb-7 sm:mb-8 p-3 border border-white/[0.12] bg-[#060607]/85 backdrop-blur-xs">
            <span
              aria-hidden="true"
              className="absolute -top-px -left-px w-2 h-2 border-t border-l border-[#FF7A00]"
            />
            <span
              aria-hidden="true"
              className="absolute -top-px -right-px w-2 h-2 border-t border-r border-[#FF7A00]"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-px -left-px w-2 h-2 border-b border-l border-[#FF7A00]"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-px -right-px w-2 h-2 border-b border-r border-[#FF7A00]"
            />
            <RaveeMark size={64} interactive />
          </div>

          <h1 className="font-pixel text-[clamp(2.65rem,6.6vw,5.6rem)] font-bold leading-[0.95] tracking-[-0.03em] text-[#F5F5F7] max-w-[16ch]">
            Real-world markets on Solana
          </h1>

          <p className="mt-5 text-[16px] leading-[1.5] text-[#A1A7B3] max-w-[38ch]">
            US stocks, ETFs, treasuries, and gold. Open 24/7.
          </p>

          <div className="mt-8 flex flex-col items-center">
            <Link
              href="/markets"
              className="te-btn-orange px-7 py-3.5 text-[16px] font-bold inline-flex items-center gap-2.5"
            >
              <span>Launch app</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="mt-4 text-[13px] text-[#A1A7B3] leading-[1.4]">
              Browse free · Non-custodial (Phantom &amp; Solflare) · Live CoinGecko &amp; GeckoTerminal data
            </p>
          </div>
        </div>

        {/* Interactive Oscilloscope Channel Switcher */}
        <div className="relative z-10 max-w-[1200px] w-full mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Oscilloscope market channel"
            aria-orientation="horizontal"
            className="inline-flex items-center bg-[#0B0C0E]/90 border border-white/[0.14] divide-x divide-white/[0.11] backdrop-blur-xs"
          >
            {CHANNEL_TABS.map((tab, idx) => {
              const selected = activeChannel === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    channelTabRefs.current[tab.id] = el;
                  }}
                  id={`channel-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="channel-tabpanel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveChannel(tab.id)}
                  onKeyDown={(e) => handleChannelKeyDown(e, idx)}
                  className={`touch-target px-4 py-2 text-[14px] font-semibold transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                    selected
                      ? 'bg-[#FF7A00] text-[#060607]'
                      : 'text-[#A1A7B3] hover:text-[#F5F5F7] hover:bg-[#111317]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            id="channel-tabpanel"
            role="tabpanel"
            aria-labelledby={`channel-tab-${activeChannel}`}
            className="flex items-center gap-4 px-4 py-2 bg-[#0B0C0E]/90 border border-white/[0.11] text-[14px] tabular-nums backdrop-blur-xs min-h-[38px]"
          >
            {leadAsset && leadDisplay ? (
              <>
                <span className="font-semibold text-[#F5F5F7]">
                  {leadDisplay.displaySymbol}
                </span>
                {leadAsset.price_usd != null && (
                  <span className="text-[#F5F5F7]">{formatPrice(leadAsset.price_usd)}</span>
                )}
                {leadAsset.price_change_24h != null && (
                  <span className={leadUp ? 'text-[#00DC82]' : 'text-[#FF3B5C]'}>
                    {formatPercent(leadAsset.price_change_24h)} 24h
                  </span>
                )}
              </>
            ) : assetsLoading && !assetsError ? (
              <>
                <span className="font-semibold text-[#F5F5F7]">
                  {CATEGORY_LABELS[activeChannel]}
                </span>
                <span className="w-16 h-4 ravee-skeleton" aria-hidden="true" />
                <span className="w-12 h-4 ravee-skeleton" aria-hidden="true" />
              </>
            ) : (
              <>
                <span className="font-semibold text-[#F5F5F7]">
                  {CATEGORY_LABELS[activeChannel]}
                </span>
                <span className="text-[#A1A7B3]">Live quote unavailable</span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Section 1: Interactive Hardware Instrument Workbench (Live Data, Zero Clip-Art) */}
      <section className="border-b border-white/[0.11] bg-[#060607]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 sm:py-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
              One terminal for Solana RWAs
            </h2>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 border border-white/[0.11] bg-[#0B0C0E] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.11]">
            {/* Left Selector Rail (Accordion on < lg, Split Rail on lg+) */}
            <div
              role="tablist"
              aria-label="Ravee capabilities"
              aria-orientation="vertical"
              className="lg:col-span-5 divide-y divide-white/[0.11] flex flex-col"
            >
              {WORKBENCH_MODULES.map((mod, idx) => {
                const selected = activeModule === mod.id;
                return (
                  <div key={mod.id} className="flex flex-col">
                    <button
                      ref={(el) => {
                        workbenchTabRefs.current[mod.id] = el;
                      }}
                      id={`workbench-tab-${mod.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls={`workbench-tabpanel-desktop-${mod.id} workbench-tabpanel-mobile-${mod.id}`}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setActiveModule(mod.id)}
                      onKeyDown={(e) => handleWorkbenchKeyDown(e, idx)}
                      className={`relative w-full text-left px-6 sm:px-7 py-6 transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                        selected
                          ? 'bg-[#111317] text-[#F5F5F7]'
                          : 'bg-[#0B0C0E] text-[#D4D8E0] hover:bg-[#0E1014] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 w-[3px] bg-[#FF7A00]"
                        />
                      )}
                      <div className="font-pixel text-[20px] sm:text-[22px] font-bold leading-tight tracking-[-0.02em]">
                        {mod.title}
                      </div>
                      <p
                        className={`mt-1.5 text-[14px] leading-[1.45] ${
                          selected ? 'text-[#A1A7B3]' : 'text-[#7C8391]'
                        }`}
                      >
                        {mod.summary}
                      </p>
                    </button>

                    {selected && (
                      <div
                        id={`workbench-tabpanel-mobile-${mod.id}`}
                        role="tabpanel"
                        aria-labelledby={`workbench-tab-${mod.id}`}
                        className="lg:hidden border-t border-white/[0.11] bg-[#08090B] p-5 flex flex-col justify-between gap-6"
                      >
                        {renderModuleViewport(mod)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right Recessed Hardware Viewport (Desktop lg+) */}
            <div
              id={`workbench-tabpanel-desktop-${currentMod.id}`}
              role="tabpanel"
              aria-labelledby={`workbench-tab-${currentMod.id}`}
              className="hidden lg:flex lg:col-span-7 bg-[#08090B] p-6 sm:p-10 flex-col justify-between gap-8 min-h-[340px]"
            >
              {renderModuleViewport(currentMod)}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: 2x2 Live Market Chart Cards (Real Data from CoinGecko + GeckoTerminal) */}
      <section className="border-b border-white/[0.11] bg-[#060607]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 sm:py-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
              Live on Solana
            </h2>
            <Link
              href="/markets"
              className="text-[#FF7A00] hover:text-[#FF8F24] text-[14px] font-semibold inline-flex items-center gap-1.5 transition-colors duration-150 tabular-nums"
            >
              <span>
                {overview ? `View all ${overview.total_assets} markets` : 'View all markets'}
              </span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {featuredCards.map(({ id, label, asset }) => {
              if (!asset) {
                if (assetsLoading && !assetsError) {
                  return (
                    <div
                      key={id}
                      className="border border-white/[0.11] bg-[#0B0C0E] p-6 min-h-[210px] flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[16px] font-semibold text-[#F5F5F7]">{label}</span>
                        <span className="text-[14px] text-[#7C8391]">Loading</span>
                      </div>
                      <div className="h-[96px] w-full ravee-skeleton" />
                    </div>
                  );
                }

                return (
                  <div
                    key={id}
                    className="border border-white/[0.11] bg-[#0B0C0E] p-6 min-h-[210px] flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[16px] font-semibold text-[#F5F5F7]">{label}</span>
                      <span className="text-[13px] text-[#7C8391]">Unavailable</span>
                    </div>
                    <p className="text-[14px] text-[#A1A7B3]">Live market feed unavailable</p>
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => {
                          void refetchAssets();
                          void refetchOverview();
                        }}
                        className="te-btn-outline px-3.5 py-2 text-[13px] font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                      <Link
                        href="/markets"
                        className="text-[#FF7A00] hover:text-[#FF8F24] text-[13px] font-semibold inline-flex items-center gap-1 transition-colors duration-150"
                      >
                        <span>Open markets</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              }

              const clean = getCleanAssetDisplay(asset);
              const up = (asset.price_change_24h ?? 0) >= 0;

              return (
                <Link
                  key={id}
                  href={`/asset/${encodeURIComponent(getAssetRouteSlug(asset))}`}
                  className="group border border-white/[0.11] hover:border-[#FF7A00]/60 bg-[#0B0C0E] p-6 transition-colors duration-150 flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-[18px] font-bold text-[#F5F5F7] group-hover:text-[#FF7A00] transition-colors duration-150 whitespace-nowrap">
                          {clean.displaySymbol}
                        </span>
                        <span className="text-[14px] text-[#7C8391] truncate">{label}</span>
                      </div>
                      <div className="mt-1 text-[14px] text-[#A1A7B3] truncate">
                        {clean.displayName}
                      </div>
                    </div>

                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-[18px] font-semibold text-[#F5F5F7]">
                        {formatPrice(asset.price_usd)}
                      </div>
                      <div
                        className={`mt-1 text-[14px] font-semibold ${
                          up ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                        }`}
                      >
                        {formatPercent(asset.price_change_24h)} 24h
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 w-full">
                    <Sparkline
                      data={asset.sparkline_7d ?? []}
                      width={480}
                      height={92}
                      strokeWidth={1.75}
                      className="w-full h-auto block"
                    />
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/[0.08] flex items-center justify-between text-[14px] text-[#7C8391] tabular-nums">
                    <span>{clean.providerShort}</span>
                    <span>
                      {asset.dex_liquidity_usd
                        ? `DEX pool ${formatCompactUsd(asset.dex_liquidity_usd)} · 7d`
                        : '7d price'}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="border-b border-white/[0.11] bg-[#060607]">
        <div className="max-w-[640px] mx-auto px-5 sm:px-8 py-24 sm:py-32 text-center">
          <h2 className="font-pixel text-[clamp(2.25rem,5vw,3.5rem)] font-bold leading-[1.02] tracking-[-0.03em] text-[#F5F5F7]">
            Trade real markets.
            <br />
            24<span className="text-[#FF7A00]">//</span>7 on Solana.
          </h2>
          <div className="mt-9 flex flex-col items-center">
            <Link
              href="/markets"
              className="te-btn-orange px-7 py-3.5 text-[16px] font-bold inline-flex items-center gap-2.5"
            >
              <span>Launch app</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="mt-4 text-[13px] text-[#A1A7B3] leading-[1.4]">
              Browse free · Non-custodial (Phantom &amp; Solflare) · Live CoinGecko &amp; GeckoTerminal data
            </p>
          </div>
        </div>
      </section>

      </main>

      {/* Minimal Footer */}
      <footer className="bg-[#060607]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <RaveeMark size={24} />
            <span className="font-pixel text-[18px] font-bold tracking-[-0.02em] text-[#F5F5F7] lowercase leading-none">
              ravee
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px] text-[#A1A7B3]">
            <Link href="/markets" className="touch-target inline-flex items-center hover:text-[#F5F5F7] transition-colors duration-150">
              Markets
            </Link>
            <Link href="/baskets" className="touch-target inline-flex items-center hover:text-[#F5F5F7] transition-colors duration-150">
              Baskets
            </Link>
            <Link href="/leverage" className="touch-target inline-flex items-center hover:text-[#F5F5F7] transition-colors duration-150">
              Leverage
            </Link>
            <Link href="/pulse" className="touch-target inline-flex items-center hover:text-[#F5F5F7] transition-colors duration-150">
              Pulse
            </Link>
            <Link href="/news" className="touch-target inline-flex items-center hover:text-[#F5F5F7] transition-colors duration-150">
              News
            </Link>
            <Link href="/portfolio" className="touch-target inline-flex items-center hover:text-[#F5F5F7] transition-colors duration-150">
              Portfolio
            </Link>
          </div>

          <p className="text-[14px] text-[#7C8391]">
            Data from CoinGecko Pro and GeckoTerminal.
          </p>
        </div>
      </footer>
    </div>
  );
}
