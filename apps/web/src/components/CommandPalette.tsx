'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  getAssetRouteSlug,
  getCleanAssetDisplay,
  groupAssetsByUnderlying,
  type RwaCategory,
} from '@ravee/shared';
import { Search, ArrowRight, CornerDownLeft, Terminal, Star, X } from 'lucide-react';
import { fetchAssets } from '@/lib/api';
import { CATEGORY_META, formatPrice } from '@/lib/format';
import { useWatchlist } from '@/hooks/useWatchlist';
import { AssetAvatar } from './AssetAvatar';
import { Sparkline } from './Sparkline';
import { useUI } from './Providers';
import { CategoryIcon, ChangePill, HardwareEmptyState, ModalDialog } from './ui/Primitives';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

const FILTER_CATEGORIES: Array<RwaCategory | 'all'> = [
  'all',
  'stocks',
  'etfs',
  'treasuries',
  'commodities',
];

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const { openCopilot } = useUI();
  const { isWatched, toggle: toggleWatch } = useWatchlist();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<RwaCategory | 'all'>('all');
  const [activeIndex, setActiveIndex] = useState(0);

  const { data: assets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 60_000,
    enabled: open,
  });

  const groups = useMemo(() => groupAssetsByUnderlying(assets), [assets]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCatFilter('all');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byCategory =
      catFilter === 'all' ? groups : groups.filter((g) => g.primary.category === catFilter);

    if (!q) {
      return [...byCategory]
        .sort((a, b) => (b.primary.volume_24h ?? 0) - (a.primary.volume_24h ?? 0))
        .slice(0, 10);
    }

    return byCategory
      .filter((g) => {
        const clean = getCleanAssetDisplay(g.primary);
        return (
          clean.displayName.toLowerCase().includes(q) ||
          clean.displaySymbol.toLowerCase().includes(q) ||
          g.providers.some(
            (p) =>
              p.symbol.toLowerCase().includes(q) ||
              p.name.toLowerCase().includes(q) ||
              p.issuer.toLowerCase().includes(q) ||
              p.solana_mint.toLowerCase().includes(q)
          )
        );
      })
      .slice(0, 12);
  }, [groups, query, catFilter]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, catFilter]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        router.push(`/asset/${getAssetRouteSlug(filtered[activeIndex].primary)}`);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, router, onClose]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Search RWA markets"
      maxWidthClass="max-w-[620px]"
    >
      <div className="w-full bg-[#060607] border border-white/[0.22] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Search Header */}
        <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5 border-b border-white/[0.11] bg-[#0B0C0E]">
          <Search className="w-4 h-4 text-[#FF4F00] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Nvidia, S&P 500, Gold, treasuries, or mint..."
            className="w-full bg-transparent text-[15px] text-[#F5F5F7] placeholder:text-[#7C8391] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 text-[#7C8391] hover:text-[#F5F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="te-keycap cursor-pointer hover:border-white/40"
            aria-label="Close search"
          >
            Esc
          </button>
        </div>

        {/* Category Filter Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-white/[0.11] flex items-center gap-1.5 overflow-x-auto bg-[#08090B]">
          {FILTER_CATEGORIES.map((cat) => {
            const active = catFilter === cat;
            const label = cat === 'all' ? 'All' : CATEGORY_META[cat].label;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold shrink-0 border transition-colors duration-150 cursor-pointer ${
                  active
                    ? 'bg-[#F5F2EB] text-[#060607] border-[#F5F2EB]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] border-white/[0.12] hover:text-[#F5F5F7] hover:border-white/30'
                }`}
              >
                <CategoryIcon category={cat} className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Results */}
        <div className="max-h-[380px] overflow-y-auto divide-y divide-white/[0.06]">
          {filtered.length === 0 ? (
            <HardwareEmptyState
              variant="search"
              title="No matching markets"
              description="Try another ticker, issuer name, or switch categories above."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCatFilter('all');
                  }}
                  className="te-btn-outline px-3.5 py-1.5 text-[13px] font-semibold cursor-pointer"
                >
                  Reset search
                </button>
              }
            />
          ) : (
            filtered.map((group, idx) => {
              const asset = group.primary;
              const clean = getCleanAssetDisplay(asset);
              const active = idx === activeIndex;
              const up = (asset.price_change_24h ?? 0) >= 0;
              const watched = isWatched(asset.coingecko_id);

              return (
                <div
                  key={group.key}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    router.push(`/asset/${getAssetRouteSlug(asset)}`);
                    onClose();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      router.push(`/asset/${getAssetRouteSlug(asset)}`);
                      onClose();
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3 text-left transition-colors duration-100 cursor-pointer ${
                    active ? 'bg-[#111317]' : 'bg-[#060607] hover:bg-[#0B0C0E]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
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
                      className="p-1.5 -ml-1 text-[#7C8391] hover:text-[#FF4F00] transition-colors cursor-pointer shrink-0"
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
                      size={30}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[14.5px] font-semibold truncate ${
                            active ? 'text-[#FF4F00]' : 'text-[#F5F5F7]'
                          }`}
                        >
                          {clean.displayName}
                        </span>
                        <span className="text-[12px] font-semibold text-[#7C8391] uppercase shrink-0">
                          {clean.displaySymbol}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#7C8391] truncate">
                        {CATEGORY_META[asset.category].label} ·{' '}
                        {group.providers.length > 1
                          ? `${group.providers.length} providers · Best via ${clean.providerShort}`
                          : `via ${clean.providerShort}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3.5 shrink-0">
                    <div className="hidden sm:block">
                      <Sparkline
                        data={asset.sparkline_7d}
                        positive={up}
                        width={54}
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
                    <ArrowRight
                      className={`w-4 h-4 transition-opacity ${
                        active ? 'text-[#FF4F00] opacity-100' : 'opacity-0'
                      }`}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Ask Copilot Row */}
        {query.trim().length > 0 && (
          <button
            type="button"
            onClick={() => {
              const q = query.trim();
              onClose();
              openCopilot({ initialPrompt: q });
            }}
            className="w-full px-5 py-3 border-t border-white/[0.11] bg-[#0B0C0E] hover:bg-[#FF4F00] text-[#FF4F00] hover:text-[#060607] flex items-center justify-between text-[13px] font-semibold transition-colors duration-150 cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <Terminal className="w-4 h-4 shrink-0" />
              <span className="truncate">Ask Ravee Copilot: “{query.trim()}”</span>
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        )}

        {/* Footer Hints */}
        <div className="px-5 py-3 border-t border-white/[0.11] bg-[#08090B] flex items-center justify-between text-[12px] text-[#7C8391]">
          <span className="flex items-center gap-1.5">
            <CornerDownLeft className="w-3.5 h-3.5 text-[#FF4F00]" />
            <span>Enter to open · Star to watch · ⌘J Copilot</span>
          </span>
          <span className="font-pixel lowercase text-[#F5F5F7] text-[13px]">ravee</span>
        </div>
      </div>
    </ModalDialog>
  );
}
