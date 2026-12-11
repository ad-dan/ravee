'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { RwaCategory } from '@ravee/shared';
import { formatPercent } from '@/lib/format';

/**
 * Displays a formatted price and flashes green or crimson briefly when the live
 * numeric value changes on refresh (never flashes on initial mount).
 */
export function PriceFlash({
  value,
  formatted,
  className = '',
}: {
  value: number | null | undefined;
  formatted: string;
  className?: string;
}) {
  const prevRef = useRef<number | null>(null);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (value === null || value === undefined || !Number.isFinite(value)) return;
    const prev = prevRef.current;
    prevRef.current = value;

    if (prev !== null && prev !== value) {
      setFlash(value > prev ? 'up' : 'down');
      const timer = setTimeout(() => setFlash(null), 540);
      return () => clearTimeout(timer);
    }
  }, [value]);

  const flashCls =
    flash === 'up' ? 'te-tick-up' : flash === 'down' ? 'te-tick-down' : '';

  return (
    <span className={`inline-block rounded-[1px] transition-colors ${flashCls} ${className}`}>
      {formatted}
    </span>
  );
}

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: RwaCategory | 'all';
  className?: string;
}) {
  switch (category) {
    case 'all':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" stroke="currentColor" strokeWidth="1.4" />
          <rect x="9" y="2" width="5" height="5" stroke="currentColor" strokeWidth="1.4" />
          <rect x="2" y="9" width="5" height="5" stroke="currentColor" strokeWidth="1.4" />
          <rect x="9" y="9" width="5" height="5" fill="currentColor" />
        </svg>
      );
    case 'stocks':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path
            d="M2.5 11.5L6 8L8.5 10L13.5 4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
          <path
            d="M10.5 4.5H13.5V7.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
      );
    case 'etfs':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path d="M2 5L8 2.5L14 5L8 7.5L2 5Z" stroke="currentColor" strokeWidth="1.35" />
          <path d="M2 8.2L8 10.7L14 8.2" stroke="currentColor" strokeWidth="1.35" />
          <path d="M2 11.4L8 13.9L14 11.4" stroke="currentColor" strokeWidth="1.35" />
        </svg>
      );
    case 'treasuries':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path d="M2 5.5L8 2.5L14 5.5H2Z" stroke="currentColor" strokeWidth="1.35" />
          <line x1="4.5" y1="5.5" x2="4.5" y2="12" stroke="currentColor" strokeWidth="1.35" />
          <line x1="8" y1="5.5" x2="8" y2="12" stroke="currentColor" strokeWidth="1.35" />
          <line x1="11.5" y1="5.5" x2="11.5" y2="12" stroke="currentColor" strokeWidth="1.35" />
          <line x1="2" y1="13" x2="14" y2="13" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'commodities':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path d="M4.2 5H11.8L13.5 11.5H2.5L4.2 5Z" stroke="currentColor" strokeWidth="1.4" />
          <line x1="5.5" y1="7.5" x2="10.5" y2="7.5" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
  }
}

export function ChangePill({
  value,
  size = 'md',
  showArrow = true,
  className = '',
}: {
  value: number | null | undefined;
  size?: 'sm' | 'md';
  showArrow?: boolean;
  className?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="text-[13px] text-[#7C8391] tabular-nums">—</span>;
  }

  const up = value >= 0;
  const sizeCls =
    size === 'sm' ? 'px-1.5 py-0.5 text-[12px]' : 'px-2.5 py-1 text-[13px] min-w-[78px]';

  return (
    <span
      className={`inline-flex items-center justify-center gap-1 font-semibold tabular-nums border ${sizeCls} ${
        up
          ? 'bg-[#00DC82]/10 border-[#00DC82]/30 text-[#00DC82]'
          : 'bg-[#FF3B5C]/10 border-[#FF3B5C]/30 text-[#FF3B5C]'
      } ${className}`}
    >
      {showArrow && (
        <span aria-hidden="true" className="text-[9px] leading-none">
          {up ? '▲' : '▼'}
        </span>
      )}
      <span>{formatPercent(value)}</span>
    </span>
  );
}

export function HardwareEmptyState({
  title,
  description,
  variant = 'search',
  action,
}: {
  title: string;
  description?: string;
  variant?: 'search' | 'watchlist' | 'wallet' | 'signal';
  action?: React.ReactNode;
}) {
  return (
    <div className="px-6 py-12 flex flex-col items-center justify-center text-center">
      <div className="mb-4 p-3 border border-dashed border-white/[0.18] bg-[#08090B]">
        {variant === 'search' && (
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
            <rect x="6" y="6" width="32" height="32" stroke="rgba(255,255,255,0.16)" strokeDasharray="2 3" />
            <circle cx="20" cy="20" r="7" stroke="#FF7A00" strokeWidth="1.8" />
            <line x1="25.2" y1="25.2" x2="32" y2="32" stroke="#F5F5F7" strokeWidth="2" />
            <rect x="19" y="19" width="2" height="2" fill="#FF7A00" />
          </svg>
        )}
        {variant === 'watchlist' && (
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
            <rect x="6" y="6" width="32" height="32" stroke="rgba(255,255,255,0.16)" strokeDasharray="2 3" />
            <path
              d="M22 11L25.1 17.6L32.4 18.6L27.1 23.7L28.4 31L22 27.5L15.6 31L16.9 23.7L11.6 18.6L18.9 17.6L22 11Z"
              stroke="#FF7A00"
              strokeWidth="1.6"
              fill="rgba(255,122,0,0.1)"
            />
          </svg>
        )}
        {variant === 'wallet' && (
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
            <rect x="8" y="12" width="28" height="20" stroke="#F5F5F7" strokeWidth="1.6" />
            <rect x="24" y="19" width="12" height="6" fill="#FF7A00" />
            <rect x="27" y="21" width="2" height="2" fill="#060607" />
            <line x1="12" y1="12" x2="28" y2="8" stroke="rgba(255,255,255,0.3)" strokeWidth="1.4" />
          </svg>
        )}
        {variant === 'signal' && (
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
            <rect x="6" y="6" width="32" height="32" stroke="rgba(255,255,255,0.16)" strokeDasharray="2 3" />
            <path
              d="M10 23H16L19 15L24 30L28 21H34"
              stroke="#FF7A00"
              strokeWidth="1.8"
              strokeLinecap="square"
            />
          </svg>
        )}
      </div>
      <h3 className="text-[16px] font-semibold text-[#F5F5F7] mb-1.5">{title}</h3>
      {description && (
        <p className="text-[13.5px] text-[#A1A7B3] max-w-[40ch] leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ModalDialog({
  open,
  onClose,
  ariaLabel,
  variant = 'modal',
  maxWidthClass = 'max-w-[520px]',
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  variant?: 'modal' | 'sheet';
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const [renderContent, setRenderContent] = useState(open);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    let cancelled = false;

    if (open) {
      setRenderContent(true);
      dialog.removeAttribute('data-closing');
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }

    if (!dialog.open) {
      setRenderContent(false);
      return;
    }

    // Smooth exit animation across all browsers (Chrome, Safari, Firefox)
    dialog.setAttribute('data-closing', '');
    const finishClose = () => {
      if (cancelled) return;
      dialog.removeAttribute('data-closing');
      if (dialog.open) dialog.close();
      setRenderContent(false);
    };

    const animations = dialog.getAnimations?.({ subtree: false }) ?? [];
    if (animations.length > 0) {
      void Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 200)),
      ]).then(finishClose);
    } else {
      const timer = setTimeout(finishClose, 165);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [open]);

  const isPointerOutside = (e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const containerCls =
    variant === 'sheet'
      ? `w-[calc(100%-1.5rem)] ${maxWidthClass} max-sm:fixed max-sm:bottom-0 max-sm:inset-x-0 max-sm:m-0 max-sm:w-full max-sm:max-w-full max-sm:max-h-[90dvh]`
      : `w-[calc(100%-1.5rem)] ${maxWidthClass}`;

  return (
    <dialog
      ref={dialogRef}
      data-variant={variant}
      aria-label={ariaLabel}
      onClose={() => {
        if (open) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        pressedOutsideRef.current = isPointerOutside(e, dialog);
      }}
      onPointerUp={(e) => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (pressedOutsideRef.current && isPointerOutside(e, dialog)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={containerCls}
    >
      {renderContent ? children : null}
    </dialog>
  );
}
