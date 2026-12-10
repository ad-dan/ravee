'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, ArrowRight, CornerDownLeft } from 'lucide-react';
import { fetchAssets } from '@/lib/api';
import { formatPercent, formatPrice } from '@/lib/format';
import { AssetAvatar } from './AssetAvatar';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const { data: assets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 250 }),
    staleTime: 60_000,
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return assets.slice(0, 8);
    return assets
      .filter((a) => {
        return (
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.issuer.toLowerCase().includes(q) ||
          (a.underlying_ticker?.toLowerCase().includes(q) ?? false) ||
          a.solana_mint.toLowerCase().includes(q)
        );
      })
      .slice(0, 10);
  }, [assets, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        router.push(`/asset/${filtered[activeIndex].coingecko_id}`);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, router, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/85"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Search markets"
    >
      <div
        className="w-full max-w-[580px] bg-black border border-white/25"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/[0.14]">
          <Search className="w-4 h-4 text-[#FF5500] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Nvidia, S&P 500, Gold, or any ticker..."
            className="w-full bg-transparent text-[15px] text-white placeholder:text-[#767b85] focus:outline-none"
          />
          <kbd className="text-[13px] px-2 py-0.5 border border-dashed border-white/30 text-[#a8adb8]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto divide-y divide-white/[0.08]">
          {filtered.length === 0 ? (
            <div className="px-5 py-10 text-center text-[15px] text-[#767b85]">
              No matching assets found.
            </div>
          ) : (
            filtered.map((asset, idx) => {
              const active = idx === activeIndex;
              const up = (asset.price_change_24h ?? 0) >= 0;
              return (
                <button
                  key={asset.coingecko_id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    router.push(`/asset/${asset.coingecko_id}`);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between px-5 py-3.5 text-left transition-colors cursor-pointer ${
                    active ? 'bg-white text-black' : 'bg-black text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AssetAvatar
                      src={asset.image_url}
                      symbol={asset.symbol}
                      name={asset.name}
                      size={28}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[15px] font-semibold uppercase">
                          {asset.symbol}
                        </span>
                        <span
                          className={`text-[13px] truncate ${
                            active ? 'text-black/70' : 'text-[#a8adb8]'
                          }`}
                        >
                          {asset.issuer}
                        </span>
                      </div>
                      <p
                        className={`text-[13px] truncate ${
                          active ? 'text-black/60' : 'text-[#767b85]'
                        }`}
                      >
                        {asset.name}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="text-[15px] font-semibold">
                        {formatPrice(asset.price_usd)}
                      </div>
                      <div
                        className={`text-[13px] font-semibold ${
                          active
                            ? up
                              ? 'text-emerald-700'
                              : 'text-red-700'
                            : up
                              ? 'text-[#00E676]'
                              : 'text-[#FF3B30]'
                        }`}
                      >
                        {formatPercent(asset.price_change_24h)}
                      </div>
                    </div>
                    <ArrowRight
                      className={`w-4 h-4 ${
                        active ? 'text-black opacity-100' : 'opacity-0'
                      }`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-white/[0.14] flex items-center justify-between text-[13px] text-[#767b85]">
          <span className="flex items-center gap-1.5">
            <CornerDownLeft className="w-3.5 h-3.5 text-[#FF5500]" /> Press Enter to open
          </span>
          <span className="lowercase text-white font-semibold">ravee</span>
        </div>
      </div>
    </div>
  );
}
