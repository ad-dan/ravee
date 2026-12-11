'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type KaminoLeverageMarket,
  type RwaCategory,
} from '@ravee/shared';
import {
  Zap,
  ArrowUpRight,
  ExternalLink,
  AlertTriangle,
  ShieldCheck,
  Landmark,
  Wallet,
} from 'lucide-react';
import { fetchKaminoMarkets, fetchKaminoPositions } from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatPercent,
  formatPrice,
} from '@/lib/format';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { ChangePill, HardwareEmptyState } from './ui/Primitives';

type LeverageMode = 'multiply' | 'borrow';

const COLLATERAL_PRESETS = ['250', '1000', '5000', '10000'];

export function LeverageView() {
  const { publicKey, connected } = useWallet();
  const { openWalletModal } = useUI();

  const walletAddress = connected && publicKey ? publicKey.toBase58() : undefined;

  const [categoryFilter, setCategoryFilter] = useState<RwaCategory | 'all'>('all');
  const [marketFilter, setMarketFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [urlAssetHint, setUrlAssetHint] = useState<string | null>(null);

  const [mode, setMode] = useState<LeverageMode>('multiply');
  const [collateralInput, setCollateralInput] = useState('1000');
  const [leverageSlider, setLeverageSlider] = useState(2.0);
  const [borrowLtvPct, setBorrowLtvPct] = useState(40);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hint = new URLSearchParams(window.location.search).get('asset');
    if (hint) setUrlAssetHint(hint.toUpperCase());
  }, []);

  const { data: markets = [], isLoading: marketsLoading } = useQuery({
    queryKey: ['ravee-kamino-markets'],
    queryFn: fetchKaminoMarkets,
    staleTime: 60_000,
  });

  const { data: positions = [], isLoading: positionsLoading } = useQuery({
    queryKey: ['ravee-kamino-positions', walletAddress ?? 'none'],
    queryFn: () => fetchKaminoPositions(walletAddress!),
    enabled: Boolean(walletAddress),
    staleTime: 30_000,
  });

  const marketNames = useMemo(() => {
    const names = new Set<string>();
    for (const m of markets) names.add(m.marketName);
    return Array.from(names);
  }, [markets]);

  const filteredMarkets = useMemo(() => {
    return markets.filter((m) => {
      if (categoryFilter !== 'all' && m.asset.category !== categoryFilter) return false;
      if (marketFilter !== 'all' && m.marketName !== marketFilter) return false;
      return true;
    });
  }, [markets, categoryFilter, marketFilter]);

  const activeMarket: KaminoLeverageMarket | null = useMemo(() => {
    if (markets.length === 0) return null;
    if (selectedId) {
      const found = markets.find((m) => m.id === selectedId);
      if (found) return found;
    }
    if (urlAssetHint) {
      const matching = markets
        .filter((m) => {
          const clean = getCleanAssetDisplay(m.asset);
          return (
            clean.displaySymbol.toUpperCase() === urlAssetHint ||
            m.collateralSymbol.toUpperCase() === urlAssetHint ||
            m.asset.coingecko_id.toUpperCase() === urlAssetHint
          );
        })
        .sort((a, b) => a.debtBorrowApy - b.debtBorrowApy);
      if (matching[0]) return matching[0];
    }
    return filteredMarkets[0] ?? markets[0] ?? null;
  }, [markets, filteredMarkets, selectedId, urlAssetHint]);

  // Clamp leverage & LTV sliders whenever active market changes
  const maxSafeLeverage = activeMarket
    ? Math.max(1.1, Number((activeMarket.maxLeverage - 0.05).toFixed(2)))
    : 2.0;
  const effectiveLeverage = Math.min(maxSafeLeverage, Math.max(1.1, leverageSlider));

  const maxSafeLtvPct = activeMarket ? Math.max(10, Math.floor(activeMarket.maxLtv * 100)) : 50;
  const effectiveBorrowLtvPct = Math.min(maxSafeLtvPct, Math.max(5, borrowLtvPct));

  // Check if another Kamino market offers a lower borrow APY for the same underlying
  const cheaperAlternative = useMemo(() => {
    if (!activeMarket) return null;
    const key = (activeMarket.asset.underlying_ticker ?? activeMarket.asset.symbol).toUpperCase();
    const peers = markets.filter(
      (m) =>
        m.id !== activeMarket.id &&
        (m.asset.underlying_ticker ?? m.asset.symbol).toUpperCase() === key &&
        m.debtBorrowApy < activeMarket.debtBorrowApy - 0.005
    );
    if (peers.length === 0) return null;
    peers.sort((a, b) => a.debtBorrowApy - b.debtBorrowApy);
    return peers[0];
  }, [activeMarket, markets]);

  // Aggregate telemetry
  const telemetry = useMemo(() => {
    const totalTvl = markets.reduce((s, m) => s + m.totalSupplyUsd, 0);
    const lowestApy =
      markets.length > 0 ? Math.min(...markets.map((m) => m.debtBorrowApy)) : null;
    const highestLev =
      markets.length > 0 ? Math.max(...markets.map((m) => m.maxLeverage)) : null;
    return { totalTvl, lowestApy, highestLev };
  }, [markets]);

  // Simulator math
  const parsedCollateral = Number(collateralInput.replace(/[^0-9.]/g, ''));
  const collateralUsd =
    Number.isFinite(parsedCollateral) && parsedCollateral > 0 ? parsedCollateral : 0;

  const sim = useMemo(() => {
    if (!activeMarket || collateralUsd <= 0) {
      return null;
    }
    const price = activeMarket.asset.price_usd ?? 0;
    const totalExposureUsd =
      mode === 'multiply' ? collateralUsd * effectiveLeverage : collateralUsd;
    const borrowedUsd =
      mode === 'multiply'
        ? totalExposureUsd - collateralUsd
        : collateralUsd * (effectiveBorrowLtvPct / 100);
    const ltv = totalExposureUsd > 0 ? borrowedUsd / totalExposureUsd : 0;
    const liqLtv = activeMarket.liquidationLtv;
    const healthFactor = ltv > 0 ? liqLtv / ltv : 99;
    // Price drop ratio until LTV hits liquidationLtv: borrowed / (totalExposure * (1 - drop)) = liqLtv
    const dropBufferPct =
      totalExposureUsd > 0 && liqLtv > 0
        ? Math.max(0, (1 - borrowedUsd / (totalExposureUsd * liqLtv)) * 100)
        : 100;
    const liquidationPrice = price > 0 ? price * (1 - dropBufferPct / 100) : null;
    const monthlyBorrowCostUsd = (borrowedUsd * activeMarket.debtBorrowApy) / 12;
    const totalShares = price > 0 ? totalExposureUsd / price : 0;

    const riskTier: 'healthy' | 'caution' | 'high' =
      dropBufferPct >= 25 ? 'healthy' : dropBufferPct >= 12 ? 'caution' : 'high';

    return {
      totalExposureUsd,
      borrowedUsd,
      ltvPct: ltv * 100,
      healthFactor,
      dropBufferPct,
      liquidationPrice,
      monthlyBorrowCostUsd,
      totalShares,
      riskTier,
    };
  }, [activeMarket, collateralUsd, mode, effectiveLeverage, effectiveBorrowLtvPct]);

  const handleSelectMarket = (m: KaminoLeverageMarket) => {
    setSelectedId(m.id);
    setUrlAssetHint(null);
    const nextMax = Math.max(1.1, Number((m.maxLeverage - 0.05).toFixed(2)));
    setLeverageSlider((prev) => Math.min(prev, nextMax));
    const nextMaxLtv = Math.max(10, Math.floor(m.maxLtv * 100));
    setBorrowLtvPct((prev) => Math.min(prev, nextMaxLtv));
  };

  return (
    <div className="w-full pb-20 lg:pb-8">
      {/* Top Header Strip */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-5 sm:px-8 py-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#FF4F00] mb-1.5">
            <Zap className="w-3.5 h-3.5" />
            <span>Kamino Finance · Solana RWA Credit</span>
          </div>
          <h1 className="font-pixel text-[26px] sm:text-[34px] font-bold tracking-[-0.02em] leading-none text-[#F5F5F7]">
            Leverage &amp; Borrow
          </h1>
          <p className="text-[13.5px] text-[#A1A7B3] mt-2 max-w-[62ch]">
            Compare live Kamino borrow rates across tokenized stocks, ETFs, and gold. Simulate Multiply leverage or borrow stablecoins against your RWAs without selling.
          </p>
        </div>

        {/* Live Telemetry Summary */}
        <div className="grid grid-cols-3 border border-white/[0.14] divide-x divide-white/[0.14] bg-[#060607] tabular-nums shrink-0">
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[#7C8391]">Kamino RWA TVL</div>
            <div className="font-pixel text-[16px] font-bold text-[#F5F5F7] mt-0.5">
              {marketsLoading ? '…' : formatCompactUsd(telemetry.totalTvl)}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[#7C8391]">Lowest Borrow</div>
            <div className="font-pixel text-[16px] font-bold text-[#00DC82] mt-0.5">
              {marketsLoading || telemetry.lowestApy === null
                ? '…'
                : `${(telemetry.lowestApy * 100).toFixed(2)}%`}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[#7C8391]">Max Leverage</div>
            <div className="font-pixel text-[16px] font-bold text-[#FF4F00] mt-0.5">
              {marketsLoading || telemetry.highestLev === null
                ? '…'
                : `${telemetry.highestLev.toFixed(1)}x`}
            </div>
          </div>
        </div>
      </div>

      {/* Main 12-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Active Positions + Live Kamino RWA Markets */}
        <div className="lg:col-span-7 xl:col-span-8 border-b lg:border-b-0 lg:border-r border-white/[0.11] bg-[#060607]">
          {/* Active Kamino Positions (if wallet connected & has obligations) */}
          {walletAddress && (positionsLoading || positions.length > 0) && (
            <section className="border-b border-white/[0.11]">
              <div className="px-5 sm:px-6 py-3.5 te-panel-header flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#00DC82]" />
                  <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                    Your active Kamino positions
                  </h2>
                  <span className="text-[12px] text-[#7C8391] tabular-nums">
                    ({positions.length})
                  </span>
                </div>
              </div>

              {positionsLoading ? (
                <div className="p-5">
                  <div className="h-14 ravee-skeleton" />
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08]">
                  {positions.map((pos) => (
                    <div
                      key={pos.obligationAddress}
                      className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#08090B]"
                    >
                      <div>
                        <div className="text-[14px] font-semibold text-[#F5F5F7]">
                          {pos.collateralSymbol} · {pos.marketName}
                        </div>
                        <div className="text-[12px] text-[#7C8391] tabular-nums mt-0.5">
                          Collateral {formatPrice(pos.collateralUsd)} · Debt{' '}
                          {formatPrice(pos.debtUsd)} {pos.debtSymbol} · LTV {pos.ltvPct.toFixed(1)}%
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        {pos.healthFactor !== null && (
                          <span
                            className={`px-2 py-0.5 text-[11.5px] font-bold border ${
                              pos.healthFactor >= 1.35
                                ? 'border-[#00DC82]/40 bg-[#00DC82]/10 text-[#00DC82]'
                                : pos.healthFactor >= 1.15
                                  ? 'border-[#F5B800]/40 bg-[#F5B800]/10 text-[#F5B800]'
                                  : 'border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]'
                            }`}
                          >
                            HF {pos.healthFactor.toFixed(2)}
                          </span>
                        )}
                        <a
                          href={pos.kaminoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="te-btn-outline px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1"
                        >
                          Manage <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Filters Bar */}
          <div className="px-4 sm:px-6 py-3 bg-[#08090B] border-b border-white/[0.11] flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex border border-white/[0.14] divide-x divide-white/[0.14] overflow-x-auto max-w-full">
              {(['all', 'stocks', 'etfs', 'commodities'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    categoryFilter === cat
                      ? 'bg-[#F5F2EB] text-[#060607]'
                      : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                  }`}
                >
                  {cat === 'all' ? 'All RWAs' : CATEGORY_META[cat].label}
                </button>
              ))}
            </div>

            <div className="inline-flex border border-white/[0.14] divide-x divide-white/[0.14] overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setMarketFilter('all')}
                className={`px-2.5 py-1.5 text-[11.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  marketFilter === 'all'
                    ? 'bg-[#FF4F00] text-[#060607]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                All markets
              </button>
              {marketNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setMarketFilter(name)}
                  className={`px-2.5 py-1.5 text-[11.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    marketFilter === name
                      ? 'bg-[#FF4F00] text-[#060607]'
                      : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          {/* Markets List */}
          {marketsLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="h-16 ravee-skeleton" />
              ))}
            </div>
          ) : filteredMarkets.length === 0 ? (
            <HardwareEmptyState
              variant="search"
              title="No eligible Kamino RWA markets"
              description="Try clearing the category or market filter to see all live RWA leverage pairs."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setMarketFilter('all');
                  }}
                  className="te-btn-orange px-4 py-2 text-[13px] font-bold cursor-pointer"
                >
                  Reset filters
                </button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.11] bg-[#08090B] text-[12px] text-[#7C8391]">
                    <th className="py-3 px-5 text-left font-medium">RWA &amp; Kamino Market</th>
                    <th className="py-3 px-3 text-right font-medium">Price</th>
                    <th className="py-3 px-3 text-right font-medium">Max Leverage</th>
                    <th className="py-3 px-3 text-right font-medium">Borrow APY</th>
                    <th className="py-3 px-5 text-right font-medium hidden sm:table-cell">
                      Available / TVL
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredMarkets.map((m) => {
                    const clean = getCleanAssetDisplay(m.asset);
                    const selected = activeMarket?.id === m.id;
                    const lowRate = m.debtBorrowApy < 0.03;

                    return (
                      <tr
                        key={m.id}
                        onClick={() => handleSelectMarket(m)}
                        className={`relative cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#111317]'
                            : 'bg-[#060607] hover:bg-[#0B0C0E]'
                        }`}
                      >
                        <td className="py-3.5 px-5 relative">
                          {selected && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-0 left-0 w-[3px] bg-[#FF4F00]"
                            />
                          )}
                          <div className="flex items-center gap-3">
                            <AssetAvatar
                              src={m.asset.image_url}
                              symbol={clean.displaySymbol}
                              name={clean.displayName}
                              size={32}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[14.5px] font-semibold text-[#F5F5F7]">
                                  {clean.displayName}
                                </span>
                                <span className="text-[11.5px] font-semibold text-[#7C8391] uppercase">
                                  {m.collateralSymbol}
                                </span>
                                {m.bestRateForUnderlying && (
                                  <span className="px-1.5 py-0.5 bg-[#00DC82]/12 border border-[#00DC82]/35 text-[#00DC82] text-[10px] font-bold uppercase">
                                    Best rate
                                  </span>
                                )}
                              </div>
                              <div className="text-[12px] text-[#7C8391] truncate">
                                {m.marketName} · Debt {m.debtSymbol}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-3 text-right tabular-nums">
                          <div className="text-[14px] font-semibold text-[#F5F5F7]">
                            {formatPrice(m.asset.price_usd)}
                          </div>
                          <div className="mt-0.5">
                            <ChangePill value={m.asset.price_change_24h} size="sm" />
                          </div>
                        </td>

                        <td className="py-3.5 px-3 text-right tabular-nums">
                          <div className="font-pixel text-[16px] font-bold text-[#FF4F00]">
                            {m.maxLeverage.toFixed(2)}x
                          </div>
                          <div className="text-[11.5px] text-[#7C8391]">
                            {(m.maxLtv * 100).toFixed(0)}% LTV
                          </div>
                        </td>

                        <td className="py-3.5 px-3 text-right tabular-nums">
                          <div
                            className={`text-[14.5px] font-bold ${
                              lowRate ? 'text-[#00DC82]' : 'text-[#F5F5F7]'
                            }`}
                          >
                            {(m.debtBorrowApy * 100).toFixed(2)}%
                          </div>
                          <div className="text-[11.5px] text-[#7C8391]">{m.debtSymbol}</div>
                        </td>

                        <td className="py-3.5 px-5 text-right tabular-nums hidden sm:table-cell">
                          <div className="text-[13.5px] font-semibold text-[#F5F5F7]">
                            {formatCompactUsd(m.availableBorrowUsd)}
                          </div>
                          <div className="text-[11.5px] text-[#7C8391]">
                            TVL {formatCompactUsd(m.totalSupplyUsd)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Sticky Multiply & Borrow Simulator Ticket */}
        <div className="lg:col-span-5 xl:col-span-4 bg-[#060607]">
          <div className="lg:sticky lg:top-0">
            {activeMarket ? (
              <div>
                {/* Mode Toggle */}
                <div className="px-5 py-4 bg-[#0B0C0E] border-b border-white/[0.11] flex items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Kamino strategy mode"
                    className="inline-flex border border-white/[0.18] divide-x divide-white/[0.18]"
                  >
                    <button
                      type="button"
                      onClick={() => setMode('multiply')}
                      className={`px-3.5 py-1.5 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        mode === 'multiply'
                          ? 'bg-[#FF4F00] text-[#060607]'
                          : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Multiply</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('borrow')}
                      className={`px-3.5 py-1.5 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        mode === 'borrow'
                          ? 'bg-[#00DC82] text-[#060607]'
                          : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <Landmark className="w-3.5 h-3.5" />
                      <span>Borrow Cash</span>
                    </button>
                  </div>

                  <span className="text-[12px] text-[#A1A7B3] truncate">
                    {activeMarket.marketName}
                  </span>
                </div>

                <div className="p-5 sm:p-6 space-y-4">
                  {/* Rate-Routing Banner */}
                  {cheaperAlternative && (
                    <button
                      type="button"
                      onClick={() => handleSelectMarket(cheaperAlternative)}
                      className="w-full px-3.5 py-2.5 border border-[#00DC82] bg-[#00DC82]/10 hover:bg-[#00DC82] text-[#F5F5F7] hover:text-[#060607] flex items-center justify-between gap-2 text-[12.5px] font-semibold transition-colors cursor-pointer group"
                    >
                      <span className="text-left">
                        Save{' '}
                        {(
                          (activeMarket.debtBorrowApy - cheaperAlternative.debtBorrowApy) *
                          100
                        ).toFixed(2)}
                        % APY on {cheaperAlternative.marketName} (
                        {(cheaperAlternative.debtBorrowApy * 100).toFixed(2)}%{' '}
                        {cheaperAlternative.debtSymbol})
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[#00DC82] group-hover:text-[#060607] shrink-0">
                        Switch <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  )}

                  {/* Selected Pair Header */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AssetAvatar
                        src={activeMarket.asset.image_url}
                        symbol={getCleanAssetDisplay(activeMarket.asset).displaySymbol}
                        name={getCleanAssetDisplay(activeMarket.asset).displayName}
                        size={32}
                      />
                      <div className="min-w-0">
                        <div className="font-pixel text-[17px] font-bold text-[#F5F5F7] truncate">
                          {getCleanAssetDisplay(activeMarket.asset).displayName}
                        </div>
                        <div className="text-[12px] text-[#7C8391]">
                          {activeMarket.collateralSymbol} / {activeMarket.debtSymbol} ·{' '}
                          {formatPrice(activeMarket.asset.price_usd)}
                        </div>
                      </div>
                    </div>
                    <ChangePill value={activeMarket.asset.price_change_24h} size="sm" />
                  </div>

                  {/* Collateral Input */}
                  <div className="te-dashed-slot p-4">
                    <div className="flex items-center justify-between text-[12px] text-[#7C8391] mb-1.5">
                      <label htmlFor="kamino-collateral-input">
                        {mode === 'multiply'
                          ? 'Initial equity (USD)'
                          : `Collateral deposited (${activeMarket.collateralSymbol} USD)`}
                      </label>
                      <span className="tabular-nums text-[#A1A7B3]">
                        Max {(activeMarket.maxLtv * 100).toFixed(0)}% LTV
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="font-pixel text-[26px] text-[#7C8391]">$</span>
                      <input
                        id="kamino-collateral-input"
                        type="text"
                        inputMode="decimal"
                        value={collateralInput}
                        onChange={(e) =>
                          setCollateralInput(e.target.value.replace(/[^0-9.]/g, ''))
                        }
                        placeholder="0"
                        className="w-full bg-transparent font-pixel text-[30px] font-bold text-[#F5F5F7] focus:outline-none"
                      />
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex items-center gap-1.5 flex-wrap">
                      {COLLATERAL_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setCollateralInput(preset)}
                          className={`px-2.5 py-1 text-[12px] font-semibold tabular-nums border transition-colors cursor-pointer ${
                            collateralInput === preset
                              ? 'bg-[#F5F2EB] text-[#060607] border-[#F5F2EB]'
                              : 'bg-[#0B0C0E] text-[#A1A7B3] border-white/[0.14] hover:border-white/35 hover:text-[#F5F5F7]'
                          }`}
                        >
                          ${preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Leverage or Borrow LTV Slider */}
                  <div className="p-4 bg-[#08090B] border border-white/[0.11] space-y-2.5">
                    {mode === 'multiply' ? (
                      <>
                        <div className="flex items-center justify-between text-[12.5px] tabular-nums">
                          <span className="text-[#7C8391]">Target leverage</span>
                          <span className="font-pixel text-[18px] font-bold text-[#FF4F00]">
                            {effectiveLeverage.toFixed(2)}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1.1}
                          max={maxSafeLeverage}
                          step={0.05}
                          value={effectiveLeverage}
                          onChange={(e) => setLeverageSlider(Number(e.target.value))}
                          className="w-full accent-[#FF4F00] cursor-pointer"
                        />
                        <div className="flex items-center justify-between text-[11px] text-[#7C8391] tabular-nums">
                          <span>1.1x (Safe)</span>
                          <span>Max {maxSafeLeverage.toFixed(2)}x</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-[12.5px] tabular-nums">
                          <span className="text-[#7C8391]">Borrow LTV</span>
                          <span className="font-pixel text-[18px] font-bold text-[#00DC82]">
                            {effectiveBorrowLtvPct}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={maxSafeLtvPct}
                          step={1}
                          value={effectiveBorrowLtvPct}
                          onChange={(e) => setBorrowLtvPct(Number(e.target.value))}
                          className="w-full accent-[#00DC82] cursor-pointer"
                        />
                        <div className="flex items-center justify-between text-[11px] text-[#7C8391] tabular-nums">
                          <span>5% (Conservative)</span>
                          <span>Max {maxSafeLtvPct}%</span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Live Position Risk Telemetry */}
                  {sim && (
                    <div className="p-4 bg-[#08090B] border border-white/[0.11] space-y-2.5 text-[12.5px] tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="text-[#7C8391]">
                          {mode === 'multiply' ? 'Total RWA exposure' : 'Cash borrowed'}
                        </span>
                        <span className="text-[#F5F5F7] font-semibold">
                          {mode === 'multiply'
                            ? `${formatPrice(sim.totalExposureUsd)} (${sim.totalShares.toFixed(2)} ${activeMarket.collateralSymbol})`
                            : `${formatPrice(sim.borrowedUsd)} ${activeMarket.debtSymbol}`}
                        </span>
                      </div>

                      {mode === 'multiply' && (
                        <div className="flex items-center justify-between">
                          <span className="text-[#7C8391]">Borrowed debt</span>
                          <span className="text-[#F5F5F7] font-semibold">
                            {formatPrice(sim.borrowedUsd)} {activeMarket.debtSymbol}
                          </span>
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <span className="text-[#7C8391]">Borrow rate &amp; cost</span>
                        <span className="text-[#F5F5F7] font-semibold">
                          {(activeMarket.debtBorrowApy * 100).toFixed(2)}% APY (~
                          {formatPrice(sim.monthlyBorrowCostUsd)}/mo)
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                        <span className="text-[#7C8391]">Est. liquidation price</span>
                        <span
                          className={`font-pixel text-[15px] font-bold ${
                            sim.riskTier === 'healthy'
                              ? 'text-[#00DC82]'
                              : sim.riskTier === 'caution'
                                ? 'text-[#F5B800]'
                                : 'text-[#FF453A]'
                          }`}
                        >
                          {sim.liquidationPrice !== null
                            ? formatPrice(sim.liquidationPrice)
                            : '—'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[#7C8391]">Price drop buffer</span>
                        <span
                          className={`font-semibold ${
                            sim.riskTier === 'healthy'
                              ? 'text-[#00DC82]'
                              : sim.riskTier === 'caution'
                                ? 'text-[#F5B800]'
                                : 'text-[#FF453A]'
                          }`}
                        >
                          -{sim.dropBufferPct.toFixed(1)}% · HF {sim.healthFactor.toFixed(2)}
                        </span>
                      </div>

                      <div className="h-1.5 w-full bg-white/[0.1] overflow-hidden mt-1">
                        <div
                          className={`h-full transition-all ${
                            sim.riskTier === 'healthy'
                              ? 'bg-[#00DC82]'
                              : sim.riskTier === 'caution'
                                ? 'bg-[#F5B800]'
                                : 'bg-[#FF453A]'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(8, sim.dropBufferPct * 1.6))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {sim && sim.riskTier === 'high' && (
                    <div className="px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 flex items-start gap-2 text-[12px] text-[#FF453A]">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Tight liquidation buffer (-{sim.dropBufferPct.toFixed(1)}%). Consider lowering leverage to protect against after-hours RWA price swings.
                      </span>
                    </div>
                  )}

                  <div className="flex items-start gap-2 text-[12px] text-[#A1A7B3] leading-relaxed">
                    <ShieldCheck className="w-4 h-4 text-[#00DC82] shrink-0 mt-0.5" />
                    <span>
                      Live rates &amp; LTVs sourced directly from Kamino Lend on Solana. Acquire collateral via Jupiter on Ravee, then open your position on Kamino.
                    </span>
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2.5 pt-1">
                    <a
                      href={activeMarket.kaminoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="te-btn-orange w-full min-h-[46px] py-3.5 px-5 text-[14px] font-bold flex items-center justify-center gap-2"
                    >
                      <span>
                        {mode === 'multiply'
                          ? `Open ${activeMarket.collateralSymbol} Multiply on Kamino`
                          : `Borrow ${activeMarket.debtSymbol} on Kamino`}
                      </span>
                      <ExternalLink className="w-4 h-4" />
                    </a>

                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        href={`/asset/${getAssetRouteSlug(activeMarket.asset)}`}
                        className="te-btn-outline py-2.5 px-3 text-[12.5px] font-semibold flex items-center justify-center gap-1"
                      >
                        <span>Buy {activeMarket.collateralSymbol}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                      {!connected ? (
                        <button
                          type="button"
                          onClick={openWalletModal}
                          className="te-btn-outline py-2.5 px-3 text-[12.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>Track Positions</span>
                        </button>
                      ) : (
                        <Link
                          href="/portfolio"
                          className="te-btn-outline py-2.5 px-3 text-[12.5px] font-semibold flex items-center justify-center gap-1"
                        >
                          <span>Portfolio</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
