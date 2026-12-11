'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, X, Zap } from 'lucide-react';
import { ModalDialog } from './ui/Primitives';

export interface ShareBlinkTarget {
  kind: 'asset' | 'basket';
  /** Coingecko ID for assets, or basket slug/id for baskets */
  actionId: string;
  /** Canonical web route path, e.g. /asset/nvda?provider=... or /baskets/mag-7 */
  pagePath: string;
  title: string;
  subtitle: string;
  /** Optional custom X post copy (e.g. Pulse alert headline) */
  shareText: string;
}

interface ShareBlinkModalProps {
  open: boolean;
  onClose: () => void;
  target: ShareBlinkTarget | null;
}

function getRuntimeOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://ravee.app').replace(/\/+$/, '');
}

export function ShareBlinkModal({ open, onClose, target }: ShareBlinkModalProps) {
  const [copiedKey, setCopiedKey] = useState<'blink' | 'page' | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  const urls = useMemo(() => {
    if (!target) return null;
    const origin = getRuntimeOrigin();
    const encodedId = encodeURIComponent(target.actionId);
    const actionPath =
      target.kind === 'asset'
        ? `/api/actions/asset/${encodedId}`
        : `/api/actions/basket/${encodedId}`;
    const imagePath =
      target.kind === 'asset'
        ? `/api/actions/image/asset/${encodedId}`
        : `/api/actions/image/basket/${encodedId}`;

    const actionUrl = `${origin}${actionPath}`;
    const pageUrl = `${origin}${target.pagePath.startsWith('/') ? target.pagePath : `/${target.pagePath}`}`;
    const dialToUrl = `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}`;
    const xParams = new URLSearchParams({
      text: target.shareText,
      url: dialToUrl,
    });
    const xIntentUrl = `https://x.com/intent/tweet?${xParams.toString()}`;

    return {
      actionUrl,
      imagePath,
      pageUrl,
      dialToUrl,
      xIntentUrl,
    };
  }, [target]);

  const previewPills = useMemo(() => {
    if (!target) return [];
    return target.kind === 'asset'
      ? ['Buy $50 USDC', 'Buy $250 USDC', 'Buy 0.5 SOL', 'Buy 1 SOL']
      : ['Buy $100 USDC', 'Buy $500 USDC', 'Buy 1 SOL'];
  }, [target]);

  const handleCopy = async (key: 'blink' | 'page', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <ModalDialog
      open={open && Boolean(target)}
      onClose={onClose}
      ariaLabel="Share Solana Blink"
      maxWidthClass="max-w-[540px]"
      variant="sheet"
    >
      {target && urls && (
        <div className="bg-[#060607] border border-white/[0.16] text-[#F5F5F7] overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-white/[0.11] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 bg-[#FF7A00] text-[#060607] flex items-center justify-center shrink-0">
                <Zap className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-bold text-[#F5F5F7] leading-tight truncate">
                  Share Blink
                </h2>
                <p className="text-[11.5px] text-[#7C8391] leading-tight mt-0.5 truncate">
                  Buy card for X or chat
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close share modal"
              className="w-7 h-7 flex items-center justify-center border border-white/[0.14] text-[#A1A7B3] hover:text-[#F5F5F7] hover:border-white/[0.3] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-4 max-h-[78dvh] overflow-y-auto">
            {/* Live Blink Preview Card */}
            <div className="bg-[#0B0C0E] border border-white/[0.12] overflow-hidden">
              <div className="relative w-full aspect-[1200/630] bg-[#060607] border-b border-white/[0.1] overflow-hidden">
                {!imgLoaded && (
                  <div className="absolute inset-0 flex items-center justify-center text-[12px] text-[#7C8391]">
                    Loading card...
                  </div>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={urls.imagePath}
                  alt={target.title}
                  onLoad={() => setImgLoaded(true)}
                  className={`w-full h-full object-cover transition-opacity duration-200 ${
                    imgLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </div>

              <div className="p-3.5 space-y-2.5">
                <div>
                  <div className="text-[13.5px] font-bold text-[#F5F5F7] leading-snug">
                    {target.title}
                  </div>
                  <div className="text-[12px] text-[#A1A7B3] leading-snug mt-0.5 line-clamp-2">
                    {target.subtitle}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-0.5">
                  {previewPills.map((label) => (
                    <div
                      key={label}
                      className="px-2 py-1.5 bg-[#060607] border border-white/[0.13] text-[11px] font-semibold text-[#D4D8E0] text-center truncate tabular-nums"
                    >
                      {label}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#7C8391] pt-0.5">
                  <span>Custom amount supported</span>
                  <span className="text-[#00DC82] font-semibold">Jupiter</span>
                </div>
              </div>
            </div>

            {/* Copyable URLs */}
            <div className="space-y-2.5">
              {/* Instant dial.to Blink Link */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A7B3]">
                    Blink link
                  </span>
                  <span className="text-[11px] text-[#7C8391]">Works anywhere</span>
                </div>
                <div className="flex items-stretch border border-white/[0.14] bg-[#0B0C0E]">
                  <div className="flex-1 min-w-0 px-3 py-2 text-[12px] font-mono text-[#D4D8E0] truncate select-all">
                    {urls.dialToUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('blink', urls.dialToUrl)}
                    className="px-3 border-l border-white/[0.14] text-[12px] font-semibold inline-flex items-center gap-1.5 text-[#F5F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                  >
                    {copiedKey === 'blink' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                        <span className="text-[#00DC82]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#A1A7B3]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Canonical Ravee Link */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A7B3]">
                    Page link
                  </span>
                </div>
                <div className="flex items-stretch border border-white/[0.14] bg-[#0B0C0E]">
                  <div className="flex-1 min-w-0 px-3 py-2 text-[12px] font-mono text-[#A1A7B3] truncate select-all">
                    {urls.pageUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('page', urls.pageUrl)}
                    className="px-3 border-l border-white/[0.14] text-[12px] font-semibold inline-flex items-center gap-1.5 text-[#F5F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                  >
                    {copiedKey === 'page' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                        <span className="text-[#00DC82]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#A1A7B3]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Footer CTAs */}
          <div className="px-5 py-3.5 border-t border-white/[0.11] bg-[#0B0C0E] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <a
              href={urls.dialToUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="te-btn-outline px-3.5 py-2 text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <span>Open on dial.to</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#A1A7B3]" />
            </a>

            <a
              href={urls.xIntentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="te-btn-orange px-4 py-2 text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Post on X</span>
            </a>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
