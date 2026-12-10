'use client';

import React from 'react';
import { formatCompactUsd } from '@/lib/format';

interface LiquidityMeterProps {
  liquidityUsd: number | null | undefined;
  showValue?: boolean;
  showTier?: boolean;
  segments?: number;
}

function getLitSegments(liquidityUsd: number | null | undefined, total: number): number {
  if (!liquidityUsd || liquidityUsd <= 0) return 0;
  const score = Math.log10(Math.max(liquidityUsd, 1000)) - 3;
  const ratio = Math.max(0.1, Math.min(1, score / 3.7));
  return Math.max(1, Math.min(total, Math.round(ratio * total)));
}

function getTierLabel(liquidityUsd: number | null | undefined): {
  label: string;
  tone: string;
} {
  if (!liquidityUsd || liquidityUsd < 15_000) {
    return { label: 'Thin', tone: 'text-[#F5B800]' };
  }
  if (liquidityUsd >= 250_000) {
    return { label: 'Deep', tone: 'text-[#00DC82]' };
  }
  return { label: 'Liquid', tone: 'text-[#A1A7B3]' };
}

export function LiquidityMeter({
  liquidityUsd,
  showValue = true,
  showTier = false,
  segments = 8,
}: LiquidityMeterProps) {
  const lit = getLitSegments(liquidityUsd, segments);
  const tier = getTierLabel(liquidityUsd);

  return (
    <div
      className="inline-flex items-center gap-2"
      title={`On-chain Solana DEX pool depth (${formatCompactUsd(liquidityUsd)})`}
    >
      <div
        className="inline-flex items-end gap-[2px] h-[12px]"
        aria-label={`Market depth ${lit} of ${segments}`}
      >
        {Array.from({ length: segments }).map((_, i) => {
          const active = i < lit;
          const highPeak = active && i >= segments - 2;
          const barHeight = 5 + Math.round((i / Math.max(1, segments - 1)) * 7);
          return (
            <span
              key={i}
              style={{ height: barHeight }}
              className={`w-[3px] ${
                highPeak
                  ? 'bg-[#FF4F00]'
                  : active
                    ? 'bg-[#F5F5F7]'
                    : 'bg-white/[0.14]'
              }`}
            />
          );
        })}
      </div>
      {showValue && (
        <span className="tabular-nums text-[13px] text-[#A1A7B3]">
          {formatCompactUsd(liquidityUsd)}
        </span>
      )}
      {showTier && (
        <span className={`text-[11px] font-semibold ${tier.tone}`}>{tier.label}</span>
      )}
    </div>
  );
}
