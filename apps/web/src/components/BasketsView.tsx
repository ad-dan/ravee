'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  getCleanAssetDisplay,
  type EnrichedBasket,
  type RwaAsset,
} from '@ravee/shared';
import {
  Layers,
  Plus,
  Trash2,
  ArrowUpRight,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import {
  createCustomBasket,
  deleteCustomBasket,
  fetchAssets,
  fetchBaskets,
} from '@/lib/api';
import { formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';
import { ChangePill, HardwareEmptyState, ModalDialog } from './ui/Primitives';

type BasketFilter = 'all' | 'curated' | 'custom';

export function BasketsView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { publicKey, connected } = useWallet();
  const { openWalletModal } = useUI();

  const walletAddress = connected && publicKey ? publicKey.toBase58() : undefined;

  const [filter, setFilter] = useState<BasketFilter>('all');

  // Builder modal state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderName, setBuilderName] = useState('');
  const [builderDesc, setBuilderDesc] = useState('');
  const [builderSearch, setBuilderSearch] = useState('');
  const [builderLegs, setBuilderLegs] = useState<Array<{ asset: RwaAsset; weight: number }>>([]);
  const [builderSaving, setBuilderSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const { data: baskets = [], isLoading: basketsLoading } = useQuery({
    queryKey: ['ravee-baskets', walletAddress ?? 'anon'],
    queryFn: () => fetchBaskets(walletAddress),
    staleTime: 60_000,
  });

  const { data: allAssets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 60_000,
    enabled: builderOpen,
  });

  const filteredBaskets = useMemo(() => {
    if (filter === 'all') return baskets;
    return baskets.filter((b) => b.kind === filter);
  }, [baskets, filter]);

  // Builder helpers
  const builderWeightSum = useMemo(
    () => builderLegs.reduce((sum, l) => sum + l.weight, 0),
    [builderLegs]
  );

  const builderCandidates = useMemo(() => {
    const selectedIds = new Set(builderLegs.map((l) => l.asset.coingecko_id));
    const q = builderSearch.trim().toLowerCase();
    return allAssets
      .filter((a) => {
        if (selectedIds.has(a.coingecko_id)) return false;
        if (!a.price_usd || a.price_usd <= 0) return false;
        if (!q) return true;
        return (
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          (a.underlying_ticker?.toLowerCase().includes(q) ?? false) ||
          a.issuer.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
      .slice(0, 24);
  }, [allAssets, builderLegs, builderSearch]);

  const addBuilderAsset = (asset: RwaAsset) => {
    if (builderLegs.length >= 8) return;
    setBuilderLegs((prev) => {
      const next = [...prev, { asset, weight: 0 }];
      const equal = Math.floor(100 / next.length);
      const rem = 100 - equal * next.length;
      return next.map((item, idx) => ({
        ...item,
        weight: equal + (idx === 0 ? rem : 0),
      }));
    });
  };

  const removeBuilderAsset = (coingeckoId: string) => {
    setBuilderLegs((prev) => prev.filter((l) => l.asset.coingecko_id !== coingeckoId));
  };

  const equalWeightBuilder = () => {
    setBuilderLegs((prev) => {
      if (prev.length === 0) return prev;
      const equal = Math.floor(100 / prev.length);
      const rem = 100 - equal * prev.length;
      return prev.map((item, idx) => ({
        ...item,
        weight: equal + (idx === 0 ? rem : 0),
      }));
    });
  };

  const handleSaveBasket = async () => {
    if (!connected || !publicKey) {
      openWalletModal();
      return;
    }
    if (!builderName.trim()) {
      setBuilderError('Give your basket a name.');
      return;
    }
    if (builderLegs.length < 2) {
      setBuilderError('Select at least 2 RWA assets.');
      return;
    }
    if (Math.abs(builderWeightSum - 100) > 0.5) {
      setBuilderError(`Weights must total 100% (currently ${builderWeightSum}%).`);
      return;
    }

    setBuilderSaving(true);
    setBuilderError(null);
    try {
      const created = await createCustomBasket({
        wallet_address: publicKey.toBase58(),
        name: builderName.trim(),
        description: builderDesc.trim(),
        legs: builderLegs.map((l) => ({
          coingecko_id: l.asset.coingecko_id,
          weight_pct: l.weight,
        })),
      });
      await queryClient.invalidateQueries({
        queryKey: ['ravee-baskets', publicKey.toBase58()],
      });
      setBuilderOpen(false);
      setBuilderName('');
      setBuilderDesc('');
      setBuilderLegs([]);
      router.push(`/baskets/${encodeURIComponent(created.slug)}`);
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'Failed to save basket.');
    } finally {
      setBuilderSaving(false);
    }
  };

  const handleDeleteBasket = async (basket: EnrichedBasket) => {
    if (!walletAddress || basket.kind !== 'custom') return;
    await deleteCustomBasket(basket.id, walletAddress);
    await queryClient.invalidateQueries({ queryKey: ['ravee-baskets', walletAddress] });
  };

  return (
    <div className="w-full pb-20 lg:pb-8">
      {/* Top Discovery Header */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-5 sm:px-8 py-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#FF4F00] mb-1.5">
            <Layers className="w-3.5 h-3.5" />
            <span>Solana RWA Baskets</span>
          </div>
          <h1 className="font-pixel text-[26px] sm:text-[34px] font-bold tracking-[-0.02em] leading-none text-[#F5F5F7]">
            Discover Baskets
          </h1>
          <p className="text-[13.5px] text-[#A1A7B3] mt-2 max-w-[58ch]">
            Curated real-world themes and custom portfolios on Solana. Select any basket to view its chart, composition, and one-click buy or DCA.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex border border-white/[0.14] divide-x divide-white/[0.14]">
            {(['all', 'curated', 'custom'] as BasketFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-2 text-[12.5px] font-semibold capitalize cursor-pointer transition-colors ${
                  filter === tab
                    ? 'bg-[#F5F2EB] text-[#060607]'
                    : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
                }`}
              >
                {tab === 'custom' ? 'My Baskets' : tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!connected) {
                openWalletModal();
                return;
              }
              setBuilderError(null);
              setBuilderOpen(true);
            }}
            className="te-btn-orange px-4 py-2 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Basket</span>
          </button>
        </div>
      </div>

      {/* Compact Multi-Column Discovery Grid */}
      {basketsLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 border-b border-white/[0.11] divide-y md:divide-y-0 divide-white/[0.11]">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="p-5 sm:p-6 border-r border-b border-white/[0.11]">
              <div className="h-[148px] ravee-skeleton" />
            </div>
          ))}
        </div>
      ) : filteredBaskets.length === 0 ? (
        <HardwareEmptyState
          variant="watchlist"
          title={filter === 'custom' ? 'No custom baskets yet' : 'No baskets available'}
          description={
            filter === 'custom'
              ? 'Build a custom weighted basket of tokenized stocks, ETFs, treasuries, and gold.'
              : 'Waiting for live Solana RWA market data to load.'
          }
          action={
            <button
              type="button"
              onClick={() => {
                if (!connected) openWalletModal();
                else setBuilderOpen(true);
              }}
              className="te-btn-orange px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Create custom basket
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 bg-[#060607]">
          {filteredBaskets.map((basket) => {
            const up7d = (basket.change_7d ?? basket.change_24h ?? 0) >= 0;

            return (
              <Link
                key={basket.id}
                href={`/baskets/${encodeURIComponent(basket.slug)}`}
                className="group p-5 sm:p-6 bg-[#060607] hover:bg-[#0B0C0E] border-b border-r border-white/[0.11] transition-colors flex flex-col justify-between gap-4 min-w-0"
              >
                {/* Top Meta + 24h Pill */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                          basket.kind === 'custom'
                            ? 'border-[#00DC82]/40 bg-[#00DC82]/10 text-[#00DC82]'
                            : 'border-[#FF4F00]/40 bg-[#FF4F00]/10 text-[#FF4F00]'
                        }`}
                      >
                        {basket.kind === 'custom' ? 'Custom' : 'Curated'}
                      </span>
                      <span className="text-[11.5px] text-[#7C8391] tabular-nums">
                        {basket.legs.length} assets
                      </span>
                    </div>

                    <h2 className="font-pixel text-[19px] font-bold text-[#F5F5F7] group-hover:text-[#FF4F00] transition-colors leading-tight truncate">
                      {basket.name}
                    </h2>
                    <p className="text-[12.5px] text-[#A1A7B3] mt-1 line-clamp-1">
                      {basket.tagline}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <ChangePill value={basket.change_24h} size="sm" />
                    {basket.kind === 'custom' && walletAddress && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleDeleteBasket(basket);
                        }}
                        title="Delete custom basket"
                        aria-label={`Delete ${basket.name}`}
                        className="p-1 text-[#7C8391] hover:text-[#FF453A] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Compact 7D Index Sparkline */}
                {basket.sparkline_7d.length >= 2 && (
                  <div className="w-full overflow-hidden py-1">
                    <Sparkline
                      data={basket.sparkline_7d}
                      positive={up7d}
                      width={280}
                      height={42}
                      strokeWidth={1.6}
                    />
                  </div>
                )}

                {/* Compact Footer Telemetry */}
                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2 text-[12px] tabular-nums">
                  <div className="flex items-center gap-3 text-[#7C8391]">
                    <span>
                      7D{' '}
                      <span
                        className={`font-semibold ${
                          up7d ? 'text-[#00DC82]' : 'text-[#FF453A]'
                        }`}
                      >
                        {basket.change_7d !== null ? formatPercent(basket.change_7d) : '—'}
                      </span>
                    </span>
                    <span>·</span>
                    <span>
                      Min pool{' '}
                      <span className="text-[#A1A7B3] font-medium">
                        {formatCompactUsd(basket.min_liquidity_usd)}
                      </span>
                    </span>
                  </div>

                  <span className="inline-flex items-center gap-1 font-semibold text-[#A1A7B3] group-hover:text-[#FF4F00] transition-colors shrink-0">
                    <span>Open</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Custom Basket Builder Modal */}
      <ModalDialog
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        ariaLabel="Create custom RWA basket"
        maxWidthClass="max-w-[600px]"
      >
        <div className="w-full bg-[#060607] border border-white/[0.22] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
          <div className="px-5 py-4 bg-[#FF4F00] text-[#060607] flex items-center justify-between">
            <h2 className="font-pixel text-[15px] font-bold">Create Custom RWA Basket</h2>
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              aria-label="Close builder"
              className="p-1 hover:bg-black/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[#A1A7B3] mb-1">Basket name</label>
                <input
                  type="text"
                  maxLength={64}
                  value={builderName}
                  onChange={(e) => setBuilderName(e.target.value)}
                  placeholder="e.g. Tech & Gold Barbell"
                  className="w-full px-3 py-2 bg-[#0B0C0E] border border-white/[0.16] text-[13.5px] text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[#A1A7B3] mb-1">
                  Thesis (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={builderDesc}
                  onChange={(e) => setBuilderDesc(e.target.value)}
                  placeholder="e.g. 60% AI leaders + 40% gold"
                  className="w-full px-3 py-2 bg-[#0B0C0E] border border-white/[0.16] text-[13.5px] text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                />
              </div>
            </div>

            {/* Selected Legs */}
            <div className="border border-white/[0.12] bg-[#08090B]">
              <div className="px-3.5 py-2.5 border-b border-white/[0.1] flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#F5F5F7]">
                  Constituents ({builderLegs.length}/8)
                </span>
                <div className="flex items-center gap-3">
                  {builderLegs.length >= 2 && (
                    <button
                      type="button"
                      onClick={equalWeightBuilder}
                      className="text-[11.5px] font-semibold text-[#FF4F00] hover:underline cursor-pointer"
                    >
                      Equal weight
                    </button>
                  )}
                  <span
                    className={`text-[12px] font-bold tabular-nums ${
                      Math.abs(builderWeightSum - 100) <= 0.5
                        ? 'text-[#00DC82]'
                        : 'text-[#F5B800]'
                    }`}
                  >
                    Total: {builderWeightSum}%
                  </span>
                </div>
              </div>

              {builderLegs.length === 0 ? (
                <div className="px-4 py-6 text-center text-[12.5px] text-[#7C8391]">
                  Pick 2–8 Solana RWAs below to build your basket.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08]">
                  {builderLegs.map((leg, idx) => {
                    const clean = getCleanAssetDisplay(leg.asset);
                    return (
                      <div
                        key={leg.asset.coingecko_id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AssetAvatar
                            src={leg.asset.image_url}
                            symbol={clean.displaySymbol}
                            name={clean.displayName}
                            size={24}
                          />
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[#F5F5F7] truncate">
                              {clean.displayName}
                            </div>
                            <div className="text-[11px] text-[#7C8391]">
                              {clean.displaySymbol} · {clean.providerShort}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={leg.weight}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setBuilderLegs((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, weight: val } : item))
                              );
                            }}
                            className="w-16 px-2 py-1 bg-[#0B0C0E] border border-white/[0.16] text-right text-[13px] font-semibold tabular-nums text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                          />
                          <span className="text-[12px] text-[#7C8391]">%</span>
                          <button
                            type="button"
                            onClick={() => removeBuilderAsset(leg.asset.coingecko_id)}
                            aria-label={`Remove ${clean.displaySymbol}`}
                            className="p-1 text-[#7C8391] hover:text-[#FF453A] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Search & Add Assets */}
            <div>
              <div className="relative mb-2">
                <Search className="w-3.5 h-3.5 text-[#7C8391] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={builderSearch}
                  onChange={(e) => setBuilderSearch(e.target.value)}
                  placeholder="Search stocks, ETFs, treasuries, gold..."
                  className="w-full pl-8 pr-3 py-2 bg-[#0B0C0E] border border-white/[0.14] text-[13px] text-[#F5F5F7] focus:outline-none focus:border-[#FF4F00]"
                />
              </div>

              <div className="max-h-48 overflow-y-auto border border-white/[0.1] divide-y divide-white/[0.06] bg-[#08090B]">
                {builderCandidates.map((asset) => {
                  const clean = getCleanAssetDisplay(asset);
                  return (
                    <button
                      key={asset.coingecko_id}
                      type="button"
                      disabled={builderLegs.length >= 8}
                      onClick={() => addBuilderAsset(asset)}
                      className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#111317] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AssetAvatar
                          src={asset.image_url}
                          symbol={clean.displaySymbol}
                          name={clean.displayName}
                          size={22}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-[#F5F5F7] truncate">
                            {clean.displayName}{' '}
                            <span className="text-[#7C8391] font-normal">
                              {clean.displaySymbol}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#7C8391] truncate">
                            {clean.providerShort} · Pool {formatCompactUsd(asset.dex_liquidity_usd)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-[12.5px] text-[#A1A7B3]">
                          {formatPrice(asset.price_usd)}
                        </span>
                        <Plus className="w-3.5 h-3.5 text-[#FF4F00]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {builderError && (
              <div className="px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 text-[12.5px] text-[#FF453A]">
                {builderError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="te-btn-outline px-4 py-2.5 text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={builderSaving || builderLegs.length < 2}
                onClick={() => void handleSaveBasket()}
                className="te-btn-orange px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
              >
                {builderSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Basket</span>
                )}
              </button>
            </div>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
