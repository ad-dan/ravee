'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import { Wallet, Search, Star, X, ArrowUpRight } from 'lucide-react';
import { fetchAssets } from '@/lib/api';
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

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

const CATEGORY_COLORS: Record<RwaCategory, string> = {
  stocks: '#FF5500',
  etfs: '#FFFFFF',
  treasuries: '#00E676',
  commodities: '#FFB800',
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

export function PortfolioView() {
  const router = useRouter();
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const { openWalletModal } = useUI();
  const { ids: watchlistIds } = useWatchlist();

  const [watchInput, setWatchInput] = useState('');
  const [watchAddress, setWatchAddress] = useState<string | null>(null);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [sampleMode, setSampleMode] = useState(false);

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
          (a) => a.category === t.category && a.price_usd && a.price_usd > 0
        );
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
      setWatchError(null);
    } catch {
      setWatchError('Please enter a valid Solana wallet address.');
    }
  };

  const showPortfolioView = Boolean(activeAddress) || sampleMode;

  return (
    <div className="w-full">
      {/* Header Strip */}
      <div className="border-b border-white/[0.14] px-5 sm:px-8 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <h1 className="font-pixel text-[34px] sm:text-[48px] tracking-[-0.03em] leading-none text-white">
            {showPortfolioView ? formatPrice(totalValue) : 'Your portfolio'}
          </h1>

          {showPortfolioView ? (
            <div className="mt-3 flex items-center gap-3 flex-wrap text-[15px] tabular-nums">
              {totalValue > 0 && (
                <span
                  className={`font-semibold ${
                    weightedChange24h >= 0 ? 'text-[#00E676]' : 'text-[#FF3B30]'
                  }`}
                >
                  {dollarChange24h >= 0 ? '+' : '-'}
                  {formatPrice(Math.abs(dollarChange24h))} ({formatPercent(weightedChange24h)}) today
                </span>
              )}
              {sampleMode && (
                <span className="px-2 py-0.5 bg-[#FF5500] text-black text-[12px] font-bold">
                  Demo portfolio · live prices
                </span>
              )}
              {watchAddress && !sampleMode && (
                <span className="text-[13px] text-[#a8adb8]">
                  Viewing {shortAddress(watchAddress, 5)}
                </span>
              )}
            </div>
          ) : (
            <p className="mt-3 text-[15px] text-[#a8adb8] max-w-[52ch]">
              See your US stocks, ETFs, treasuries, and gold in one place.
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {(sampleMode || watchAddress) && (
            <button
              type="button"
              onClick={() => {
                setSampleMode(false);
                setWatchAddress(null);
                setWatchInput('');
              }}
              className="te-btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px] cursor-pointer"
            >
              <X className="w-4 h-4" /> Exit preview
            </button>
          )}
          {!connected && showPortfolioView && (
            <button
              type="button"
              onClick={openWalletModal}
              className="te-btn-orange inline-flex items-center gap-2 px-5 py-2 text-[14px] font-bold cursor-pointer"
            >
              <Wallet className="w-4 h-4" /> Connect wallet
            </button>
          )}
        </div>
      </div>

      {/* Disconnected / Entry Grid */}
      {!showPortfolioView ? (
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 p-6 sm:p-10">
            <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-white mb-3 leading-snug">
              Connect your Solana wallet to track your holdings.
            </h2>
            <p className="text-[15px] text-[#a8adb8] leading-relaxed mb-8 max-w-[52ch]">
              Ravee reads your balances directly from Solana and updates your portfolio value with live market prices.
            </p>

            <div className="flex flex-wrap items-center gap-5 mb-10">
              <button
                type="button"
                onClick={openWalletModal}
                className="te-btn-orange inline-flex items-center gap-2 px-6 py-3.5 text-[15px] font-bold cursor-pointer"
              >
                <Wallet className="w-4 h-4" /> Connect wallet
              </button>

              <button
                type="button"
                onClick={() => setSampleMode(true)}
                className="text-[15px] font-semibold text-white hover:text-[#FF5500] underline underline-offset-4 decoration-white/30 hover:decoration-[#FF5500] transition-colors cursor-pointer"
              >
                Try demo portfolio
              </button>
            </div>

            <form
              onSubmit={handleInspectAddress}
              className="pt-8 border-t border-white/[0.14]"
            >
              <label
                htmlFor="watch-wallet-input"
                className="block text-[13px] font-medium text-[#a8adb8] mb-3"
              >
                Or check any Solana wallet address
              </label>
              <div className="flex">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#767b85] absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    id="watch-wallet-input"
                    type="text"
                    value={watchInput}
                    onChange={(e) => {
                      setWatchInput(e.target.value);
                      if (watchError) setWatchError(null);
                    }}
                    placeholder="Paste a Solana address..."
                    className="w-full pl-11 pr-4 py-3 te-dashed-slot text-[15px] text-white placeholder:text-[#767b85] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="te-btn-white px-6 py-3 text-[14px] font-bold cursor-pointer"
                >
                  View
                </button>
              </div>
              {watchError && (
                <p className="mt-2 text-[13px] text-[#FF5500]">{watchError}</p>
              )}
            </form>
          </div>

          {/* Saved Watchlist Column */}
          <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-white/[0.14]">
            <div className="px-6 py-4 border-b border-white/[0.14] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 fill-[#FF5500] text-[#FF5500]" />
                <h2 className="text-[15px] font-semibold text-white">Your watchlist</h2>
              </div>
              <span className="text-[13px] text-[#767b85]">
                {watchedAssets.length} saved
              </span>
            </div>
            <div className="divide-y divide-white/[0.08]">
              {watchedAssets.length === 0 ? (
                <div className="p-8 text-center text-[15px] text-[#767b85]">
                  No watched assets yet.{' '}
                  <Link href="/" className="text-[#FF5500] hover:underline">
                    Browse markets
                  </Link>
                </div>
              ) : (
                watchedAssets.map((a) => {
                  const clean = getCleanAssetDisplay(a);
                  const up = (a.price_change_24h ?? 0) >= 0;
                  return (
                    <Link
                      key={a.coingecko_id}
                      href={`/asset/${getAssetRouteSlug(a)}`}
                      className="px-6 py-4 flex items-center justify-between hover:bg-white/[0.05] transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <AssetAvatar
                          src={a.image_url}
                          symbol={clean.displaySymbol}
                          name={clean.displayName}
                          size={30}
                        />
                        <div>
                          <div className="text-[15px] font-semibold text-white">
                            {clean.displayName}
                          </div>
                          <div className="text-[13px] text-[#767b85]">
                            {clean.displaySymbol} · via {clean.providerShort}
                          </div>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-[15px] font-medium text-white">
                          {formatPrice(a.price_usd)}
                        </div>
                        <div
                          className={`text-[13px] font-semibold ${
                            up ? 'text-[#00E676]' : 'text-[#FF3B30]'
                          }`}
                        >
                          {formatPercent(a.price_change_24h)}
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
        <div className="divide-y divide-white/[0.14]">
          {/* Category Breakdown */}
          {allocation.length > 0 && (
            <section className="px-5 sm:px-8 py-6">
              <h2 className="text-[15px] font-semibold text-white mb-4">
                Portfolio breakdown
              </h2>
              <div className="h-[10px] w-full bg-white/[0.1] flex gap-[2px] mb-5">
                {allocation.map((item) => (
                  <div
                    key={item.category}
                    style={{
                      width: `${item.pct}%`,
                      backgroundColor: CATEGORY_COLORS[item.category],
                    }}
                    className="h-full"
                    title={`${CATEGORY_META[item.category].label}: ${item.pct.toFixed(1)}%`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-6">
                {allocation.map((item) => (
                  <div key={item.category} className="flex items-center gap-2 text-[14px]">
                    <span
                      className="w-2.5 h-2.5"
                      style={{ backgroundColor: CATEGORY_COLORS[item.category] }}
                    />
                    <span className="text-white font-semibold">
                      {CATEGORY_META[item.category].label}
                    </span>
                    <span className="text-[#a8adb8] tabular-nums">
                      {item.pct.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Holdings Table */}
          <section>
            <div className="px-5 sm:px-8 py-4 border-b border-white/[0.14]">
              <h2 className="text-[15px] font-semibold text-white">Your holdings</h2>
            </div>

            {balancesLoading || assetsLoading ? (
              <div className="py-16 text-center text-[15px] text-[#767b85] animate-pulse">
                Loading your Solana balances...
              </div>
            ) : balancesError ? (
              <div className="p-8 text-[15px] text-[#a8adb8]">
                Could not reach Solana right now. Try again in a moment or{' '}
                <button
                  type="button"
                  onClick={() => setSampleMode(true)}
                  className="text-[#FF5500] hover:underline cursor-pointer"
                >
                  try the demo portfolio
                </button>
                .
              </div>
            ) : holdings.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-[15px] font-semibold text-white mb-2">
                  No stocks, ETFs, or gold in this wallet yet.
                </p>
                <p className="text-[15px] text-[#a8adb8] mb-6">
                  Browse live markets on Ravee or try a demo portfolio.
                </p>
                <div className="flex items-center justify-center gap-4">
                  <Link
                    href="/"
                    className="te-btn-orange inline-flex items-center gap-1.5 px-5 py-2.5 text-[15px] font-bold"
                  >
                    Browse markets <ArrowUpRight className="w-4 h-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSampleMode(true)}
                    className="text-[15px] font-semibold text-white hover:text-[#FF5500] underline underline-offset-4 cursor-pointer"
                  >
                    Try demo portfolio
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.14] text-[13px] text-[#767b85]">
                      <th className="py-3.5 px-5 sm:px-8 text-left font-medium">Asset</th>
                      <th className="py-3.5 px-4 text-right font-medium">Shares</th>
                      <th className="py-3.5 px-4 text-right font-medium">Price</th>
                      <th className="py-3.5 px-4 text-right font-medium hidden sm:table-cell">
                        Last 7 days
                      </th>
                      <th className="py-3.5 px-4 text-right font-medium">Today</th>
                      <th className="py-3.5 px-5 sm:px-8 text-right font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.08]">
                    {holdings.map(({ asset, balance, valueUsd }) => {
                      const clean = getCleanAssetDisplay(asset);
                      const up = (asset.price_change_24h ?? 0) >= 0;
                      return (
                        <tr
                          key={asset.coingecko_id}
                          onClick={() => router.push(`/asset/${getAssetRouteSlug(asset)}`)}
                          className="hover:bg-white/[0.05] transition-colors cursor-pointer"
                        >
                          <td className="py-4 px-5 sm:px-8">
                            <div className="flex items-center gap-3">
                              <AssetAvatar
                                src={asset.image_url}
                                symbol={clean.displaySymbol}
                                name={clean.displayName}
                                size={32}
                              />
                              <div>
                                <div className="text-[15px] font-semibold text-white">
                                  {clean.displayName}
                                </div>
                                <div className="text-[13px] text-[#767b85]">
                                  {clean.displaySymbol} · via {clean.providerShort}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-4 px-4 text-right tabular-nums text-[15px] text-[#a8adb8]">
                            {formatNumber(balance)}
                          </td>
                          <td className="py-4 px-4 text-right tabular-nums text-[15px] text-white">
                            {formatPrice(asset.price_usd)}
                          </td>
                          <td className="py-4 px-4 text-right hidden sm:table-cell">
                            <div className="inline-flex justify-end">
                              <Sparkline
                                data={asset.sparkline_7d}
                                positive={up}
                                width={72}
                                height={22}
                              />
                            </div>
                          </td>
                          <td
                            className={`py-4 px-4 text-right tabular-nums text-[15px] font-semibold ${
                              up ? 'text-[#00E676]' : 'text-[#FF3B30]'
                            }`}
                          >
                            {formatPercent(asset.price_change_24h)}
                          </td>
                          <td className="py-4 px-5 sm:px-8 text-right tabular-nums text-[15px] font-semibold text-white">
                            {formatPrice(valueUsd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
