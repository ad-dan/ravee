'use client';

import React from 'react';
import { formatCompactUsd } from '@/lib/format';

interface LiquidityMeterProps {
  liquidityUsd: number | null | undefined;
  showValue?: boolean;
  segments?: number;
}

function getLitSegments(liquidityUsd: number | null | undefined, total: number): number {
  if (!liquidityUsd || liquidityUsd <= 0) return 0;
  const score = Math.log10(Math.max(liquidityUsd, 1000)) - 3;
  const ratio = Math.max(0.1, Math.min(1, score / 3.7));
  return Math.max(1, Math.min(total, Math.round(ratio * total)));
}

export function LiquidityMeter({
  liquidityUsd,
  showValue = true,
  segments = 8,
}: LiquidityMeterProps) {
  const lit = getLitSegments(liquidityUsd, segments);

  return (
    <div
      className="inline-flex items-center gap-2.5"
      title={`How much can be traded right now with minimal price impact (${formatCompactUsd(liquidityUsd)})`}
    >
      <div
        className="inline-flex items-end gap-[2px] h-[11px]"
        aria-label={`Market depth ${lit} of ${segments}`}
      >
        {Array.from({ length: segments }).map((_, i) => {
          const active = i < lit;
          const highPeak = active && i >= segments - 2;
          return (
            <span
              key={i}
              className={`w-[3px] h-[10px] ${
                highPeak
                  ? 'bg-[#FF5500]'
                  : active
                    ? 'bg-white'
                    : 'bg-white/[0.16]'
              }`}
            />
          );
        })}
      </div>
      {showValue && (
        <span className="tabular-nums text-[13px] text-[#a8adb8]">
          {formatCompactUsd(liquidityUsd)}
        </span>
      )}
    </div>
  );
}
