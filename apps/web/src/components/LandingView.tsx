'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ArrowRight } from 'lucide-react';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import { fetchAssets, fetchOverview } from '@/lib/api';
import { formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';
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

const COPILOT_SAMPLES = [
  {
    id: 'spread',
    label: 'SPY liquidity',
    prompt: 'Which tokenized S&P 500 has the deepest Solana pool right now?',
    answer:
      'SPYX has the deepest DEX pool today, with SPYON close behind. Open any asset page to compare live prices and pool depth before you swap on Jupiter.',
  },
  {
    id: 'gold',
    label: 'Weekend gold',
    prompt: 'Can I trade tokenized gold on Solana on Sunday?',
    answer:
      'Yes. Gold tokens on Solana trade 24/7. Ravee shows live spot prices from CoinGecko alongside on-chain pool liquidity so you see any weekend gap before buying.',
  },
  {
    id: 'yield',
    label: 'Treasury borrow',
    prompt: 'Which treasuries work as Kamino collateral?',
    answer:
      'Open Leverage to see live supply APY, borrow rates, and loan-to-value limits for tokenized treasuries on Kamino.',
  },
];

export function LandingView() {
  const [scrolled, setScrolled] = useState(false);
  const [activeChannel, setActiveChannel] = useState<RwaCategory>('stocks');
  const [activeSampleId, setActiveSampleId] = useState<string>(COPILOT_SAMPLES[0].id);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const { data: assets = [], isLoading: assetsLoading } = useQuery<RwaAsset[]>({
    queryKey: ['landing-assets'],
    queryFn: () => fetchAssets({ sort: 'market_cap', order: 'desc', limit: 80 }),
    staleTime: 60_000,
  });

  const { data: overview } = useQuery({
    queryKey: ['landing-overview'],
    queryFn: () => fetchOverview(),
    staleTime: 60_000,
  });

  // Live oscilloscope signal for the selected channel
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

  // One top live asset per category for the 2x2 live market chart grid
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

  // Real multi-issuer group for the spread comparator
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

  const activeSample =
    COPILOT_SAMPLES.find((s) => s.id === activeSampleId) ?? COPILOT_SAMPLES[0];

  const leadDisplay = leadAsset ? getCleanAssetDisplay(leadAsset) : null;
  const leadUp = (leadAsset?.price_change_24h ?? 0) >= 0;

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
            <RaveeMark size={28} interactive />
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

          <Link
            href="/markets"
            className="te-btn-orange px-4 py-2 text-[14px] font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <span>Launch app</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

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

          <div className="mt-8">
            <Link
              href="/markets"
              className="te-btn-orange px-7 py-3.5 text-[16px] font-bold inline-flex items-center gap-2.5"
            >
              <span>Launch app</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Interactive Oscilloscope Channel Switcher */}
        <div className="relative z-10 max-w-[1200px] w-full mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Oscilloscope market channel"
            className="inline-flex items-center bg-[#0B0C0E]/90 border border-white/[0.14] divide-x divide-white/[0.11] backdrop-blur-xs"
          >
            {CHANNEL_TABS.map((tab) => {
              const selected = activeChannel === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveChannel(tab.id)}
                  className={`px-4 py-2 text-[14px] font-semibold transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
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

          <div className="flex items-center gap-4 px-4 py-2 bg-[#0B0C0E]/90 border border-white/[0.11] text-[14px] tabular-nums backdrop-blur-xs">
            <span className="font-semibold text-[#F5F5F7]">
              {leadDisplay ? leadDisplay.displaySymbol : activeChannel}
            </span>
            {leadAsset?.price_usd != null && (
              <span className="text-[#F5F5F7]">{formatPrice(leadAsset.price_usd)}</span>
            )}
            {leadAsset?.price_change_24h != null && (
              <span className={leadUp ? 'text-[#00DC82]' : 'text-[#FF3B5C]'}>
                {formatPercent(leadAsset.price_change_24h)}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Section 1: 2x2 Minimal Vector Schematic Grid (Juice-Inspired TE Hardware Craft) */}
      <section className="border-b border-white/[0.11] bg-[#060607]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 sm:py-24">
          <div className="grid grid-cols-1 md:grid-cols-2 border border-white/[0.11] bg-[#0B0C0E]">
            {/* Cell 1: Open 24/7 */}
            <article className="p-8 sm:p-10 border-b border-white/[0.11] md:border-r flex flex-col justify-between">
              <div className="h-[112px] mb-8 flex items-center">
                <svg
                  viewBox="0 0 220 112"
                  className="h-[112px] w-auto max-w-full"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M8 80 H48 Q56 80 56 72 V40 Q56 32 64 32 H108 Q116 32 116 40 V72 Q116 80 124 80 H164 Q172 80 172 72 V50 Q172 42 180 42 H212"
                    stroke="#FF7A00"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div>
                <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
                  Open 24/7
                </h2>
                <p className="mt-3 text-[16px] leading-[1.5] text-[#A1A7B3]">
                  Trade stocks and gold when Wall Street is closed.
                </p>
              </div>
            </article>

            {/* Cell 2: Compare issuers */}
            <article className="p-8 sm:p-10 border-b border-white/[0.11] flex flex-col justify-between">
              <div className="h-[112px] mb-8 flex items-center">
                <svg
                  viewBox="0 0 220 112"
                  className="h-[112px] w-auto max-w-full"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M12 20 C76 20, 128 56, 198 56"
                    stroke="#FF7A00"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M12 38 C76 38, 128 56, 198 56"
                    stroke="#FF7A00"
                    strokeWidth="1.5"
                  />
                  <path d="M12 56 H198" stroke="#FF7A00" strokeWidth="1.5" />
                  <path
                    d="M12 74 C76 74, 128 56, 198 56"
                    stroke="#FF7A00"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M12 92 C76 92, 128 56, 198 56"
                    stroke="#FF7A00"
                    strokeWidth="1.5"
                  />
                  <circle cx="198" cy="56" r="4" fill="#FF7A00" />
                </svg>
              </div>
              <div>
                <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
                  Compare issuers
                </h2>
                <p className="mt-3 text-[16px] leading-[1.5] text-[#A1A7B3]">
                  Check prices and pool depth across issuers before you swap.
                </p>
              </div>
            </article>

            {/* Cell 3: Baskets & leverage */}
            <article className="p-8 sm:p-10 border-b md:border-b-0 md:border-r border-white/[0.11] flex flex-col justify-between">
              <div className="h-[112px] mb-8 flex items-center">
                <svg
                  viewBox="0 0 220 112"
                  className="h-[112px] w-auto max-w-full"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M8 88 H84 L110 18 L136 88 H212"
                    stroke="#FF7A00"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div>
                <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
                  Baskets and leverage
                </h2>
                <p className="mt-3 text-[16px] leading-[1.5] text-[#A1A7B3]">
                  Build weighted indices, set recurring buys, or borrow on Kamino.
                </p>
              </div>
            </article>

            {/* Cell 4: Ask Ravee */}
            <article className="p-8 sm:p-10 flex flex-col justify-between">
              <div className="h-[112px] mb-8 flex items-center">
                <svg
                  viewBox="0 0 220 112"
                  className="h-[112px] w-auto max-w-full"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="110" cy="56" r="46" stroke="#FF7A00" strokeWidth="1.5" />
                  <circle
                    cx="110"
                    cy="56"
                    r="30"
                    stroke="#FF7A00"
                    strokeWidth="1.5"
                    strokeDasharray="3 5"
                  />
                  <circle cx="110" cy="56" r="14" stroke="#FF7A00" strokeWidth="1.5" />
                  <line x1="20" y1="56" x2="200" y2="56" stroke="#FF7A00" strokeWidth="1.25" />
                </svg>
              </div>
              <div>
                <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
                  Instant answers
                </h2>
                <p className="mt-3 text-[16px] leading-[1.5] text-[#A1A7B3]">
                  Press ⌘J to check spreads, pool depth, or recent news.
                </p>
              </div>
            </article>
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
                {overview
                  ? `View all ${overview.total_assets} markets`
                  : 'View all markets'}
              </span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {featuredCards.map(({ id, label, asset }) => {
              if (!asset) {
                return (
                  <div
                    key={id}
                    className="border border-white/[0.11] bg-[#0B0C0E] p-6 min-h-[210px] flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[16px] font-semibold text-[#F5F5F7]">{label}</span>
                      <span className="text-[14px] text-[#7C8391]">
                        {assetsLoading ? 'Loading' : 'Open terminal'}
                      </span>
                    </div>
                    <div className="h-[96px] w-full ravee-skeleton" />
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
                        <span className="text-[14px] text-[#7C8391] truncate">
                          {label}
                        </span>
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
                        {formatPercent(asset.price_change_24h)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 w-full">
                    <Sparkline
                      data={asset.sparkline_7d ?? []}
                      positive={up}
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
                        ? `DEX pool ${formatCompactUsd(asset.dex_liquidity_usd)}`
                        : '7d price'}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 3: Multi-Issuer Comparator & Copilot (Clean 2-Column Hardware Panels) */}
      <section className="border-b border-white/[0.11] bg-[#0B0C0E]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 sm:py-24 space-y-8">
          {/* Multi-Issuer Spread Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 border border-white/[0.11] bg-[#060607] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.11]">
            <div className="lg:col-span-5 p-8 flex flex-col justify-between gap-6">
              <div>
                <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
                  Pick the best issuer
                </h2>
                <p className="mt-3 text-[16px] leading-[1.5] text-[#A1A7B3]">
                  Different issuers mint the same stock or gold token on Solana. Compare prices and
                  pool depth side by side before you swap.
                </p>
              </div>
              <Link
                href="/markets"
                className="text-[#FF7A00] hover:text-[#FF8F24] text-[14px] font-semibold inline-flex items-center gap-1.5 self-start transition-colors duration-150"
              >
                <span>Compare markets</span>
                <ArrowUpRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="lg:col-span-7 p-8 flex flex-col justify-center">
              {multiIssuerGroup ? (
                <div>
                  <div className="flex items-center justify-between text-[14px] text-[#7C8391] pb-3 border-b border-white/[0.11]">
                    <span>Underlying: {multiIssuerGroup.ticker}</span>
                    <span>Price and DEX pool</span>
                  </div>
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
                          <div className="flex items-center gap-3 min-w-[150px]">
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
              ) : (
                <p className="text-[16px] text-[#A1A7B3]">
                  Open any asset in Ravee to see every Solana issuer side by side.
                </p>
              )}
            </div>
          </div>

          {/* Copilot Interactive Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 border border-white/[0.11] bg-[#060607] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.11]">
            <div className="lg:col-span-5 p-8 flex flex-col justify-between gap-6">
              <div>
                <h2 className="font-pixel text-[28px] sm:text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-[#F5F5F7]">
                  Ravee Copilot
                </h2>
                <p className="mt-3 text-[16px] leading-[1.5] text-[#A1A7B3]">
                  Try a sample question here, or open it with ⌘J in the app.
                </p>
              </div>
              <div className="flex items-center gap-6 text-[14px]">
                <Link
                  href="/baskets"
                  className="text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors duration-150"
                >
                  Baskets
                </Link>
                <Link
                  href="/leverage"
                  className="text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors duration-150"
                >
                  Leverage
                </Link>
                <Link
                  href="/news"
                  className="text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors duration-150"
                >
                  News
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col">
              <div
                role="tablist"
                aria-label="Sample Ravee questions"
                className="flex items-center border-b border-white/[0.11] divide-x divide-white/[0.11] overflow-x-auto"
              >
                {COPILOT_SAMPLES.map((sample) => {
                  const selected = sample.id === activeSample.id;
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveSampleId(sample.id)}
                      className={`px-4 py-3 text-[14px] font-semibold whitespace-nowrap transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                        selected
                          ? 'bg-[#111317] text-[#FF7A00]'
                          : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {sample.label}
                    </button>
                  );
                })}
              </div>

              <div className="p-6 sm:p-8 space-y-5">
                <div className="te-dashed-slot px-4 py-3 text-[16px] text-[#F5F5F7]">
                  {activeSample.prompt}
                </div>
                <div className="flex items-start gap-3.5">
                  <RaveeMark size={22} className="mt-1" />
                  <p className="text-[16px] leading-[1.55] text-[#A1A7B3]">
                    {activeSample.answer}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Closing CTA (Juice-Inspired Stark Typographic Closer) */}
      <section className="border-b border-white/[0.11] bg-[#060607]">
        <div className="max-w-[640px] mx-auto px-5 sm:px-8 py-24 sm:py-32 text-center">
          <h2 className="font-pixel text-[clamp(2.25rem,5vw,3.5rem)] font-bold leading-[1.02] tracking-[-0.03em] text-[#F5F5F7]">
            Trade real markets.
            <br />
            24<span className="text-[#FF7A00]">//</span>7 on Solana.
          </h2>
          <div className="mt-9">
            <Link
              href="/markets"
              className="te-btn-orange px-7 py-3.5 text-[16px] font-bold inline-flex items-center gap-2.5"
            >
              <span>Launch app</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="bg-[#060607]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <RaveeMark size={24} interactive />
            <span className="font-pixel text-[18px] font-bold tracking-[-0.02em] text-[#F5F5F7] lowercase leading-none">
              ravee
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px] text-[#A1A7B3]">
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
            <Link href="/portfolio" className="hover:text-[#F5F5F7] transition-colors duration-150">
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
