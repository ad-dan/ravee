'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, X, Zap } from 'lucide-react';
import { ModalDialog } from './ui/Primitives';

export interface ShareBlinkTarget {
  kind: 'asset' | 'basket';
  /** Coingecko ID for assets, or basket slug/id for baskets */
  actionId: string;
  /** Canonical web route path, e.g. /asset/nvda?provider=... or /baskets/mag-7 */
  pagePath: string;
  title: string;
  subtitle: string;
  /** Pre-filled X post copy */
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
  const [copied, setCopied] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  const share = useMemo(() => {
    if (!target) return null;
    const origin = getRuntimeOrigin();
    const encodedId = encodeURIComponent(target.actionId);
    const imagePath =
      target.kind === 'asset'
        ? `/api/actions/image/asset/${encodedId}`
        : `/api/actions/image/basket/${encodedId}`;
    const pageUrl = `${origin}${target.pagePath.startsWith('/') ? target.pagePath : `/${target.pagePath}`}`;
    const xParams = new URLSearchParams({
      text: target.shareText,
      url: pageUrl,
    });
    const xIntentUrl = `https://x.com/intent/tweet?${xParams.toString()}`;

    return {
      imagePath,
      pageUrl,
      xIntentUrl,
    };
  }, [target]);

  const handleCopy = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.pageUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <ModalDialog
      open={open && Boolean(target)}
      onClose={onClose}
      ariaLabel="Share"
      maxWidthClass="max-w-[360px]"
      variant="modal"
    >
      {target && share && (
        <div className="bg-[#060607] border border-white/[0.16] text-[#F5F5F7]">
          {/* Header */}
          <div className="px-4 py-3 border-b border-white/[0.11] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-5 h-5 bg-[#FF7A00] text-[#060607] flex items-center justify-center shrink-0">
                <Zap className="w-3 h-3" />
              </span>
              <h2 className="text-[13.5px] font-bold text-[#F5F5F7] truncate">
                {target.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-6 h-6 flex items-center justify-center text-[#7C8391] hover:text-[#F5F5F7] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 space-y-3">
            <div className="relative w-full aspect-[1200/630] bg-[#0B0C0E] border border-white/[0.11] overflow-hidden">
              {!imgLoaded && (
                <div className="absolute inset-0 flex items-center justify-center text-[11.5px] text-[#7C8391]">
                  Loading...
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={share.imagePath}
                alt={target.title}
                onLoad={() => setImgLoaded(true)}
                className={`w-full h-full object-cover transition-opacity duration-150 ${
                  imgLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="te-btn-outline py-2 px-3 text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                    <span className="text-[#00DC82]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#A1A7B3]" />
                    <span>Copy link</span>
                  </>
                )}
              </button>

              <a
                href={share.xIntentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-orange py-2 px-3 text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5"
              >
                <span>Post on X</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
