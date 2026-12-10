'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';

export type ChartRange = '1' | '7' | '30' | '90';

export interface ScrubPoint {
  timestamp: number;
  price: number;
}

interface ScrubbablePriceChartProps {
  prices: [number, number][];
  loading?: boolean;
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  onScrub: (point: ScrubPoint | null) => void;
}

const RANGES: Array<{ value: ChartRange; label: string }> = [
  { value: '1', label: '1D' },
  { value: '7', label: '1W' },
  { value: '30', label: '1M' },
  { value: '90', label: '3M' },
];

export function ScrubbablePriceChart({
  prices,
  loading,
  range,
  onRangeChange,
  onScrub,
}: ScrubbablePriceChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 820;
  const height = 270;
  const padTop = 20;
  const padBottom = 20;
  const padX = 2;

  const { coords, baseY, minPrice, maxPrice } = useMemo(() => {
    const valid = prices.filter(
      (p) =>
        Array.isArray(p) &&
        p.length >= 2 &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1])
    );

    if (valid.length < 2) {
      return {
        coords: [] as Array<{ x: number; y: number; ts: number; price: number }>,
        baseY: height / 2,
        minPrice: 0,
        maxPrice: 0,
      };
    }

    const vals = valid.map((p) => p[1]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || max * 0.01 || 1;
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;

    const pts = valid.map(([ts, price], idx) => {
      const x = padX + (idx / (valid.length - 1)) * innerW;
      const y = padTop + innerH - ((price - min) / span) * innerH;
      return { x, y, ts, price };
    });

    const first = valid[0][1];
    const startY = padTop + innerH - ((first - min) / span) * innerH;

    return {
      coords: pts,
      baseY: startY,
      minPrice: min,
      maxPrice: max,
    };
  }, [prices]);

  const activePoint = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const activeColor = useMemo(() => {
    if (coords.length < 2) return '#FF5500';
    const comparePrice = activePoint ? activePoint.price : coords[coords.length - 1].price;
    return comparePrice >= coords[0].price ? '#00E676' : '#FF3B30';
  }, [coords, activePoint]);

  const { leftPath, rightPath } = useMemo(() => {
    if (coords.length < 2) {
      return { leftPath: '', rightPath: '' };
    }

    const split = hoverIdx !== null ? hoverIdx : coords.length - 1;
    const leftPts = coords.slice(0, split + 1);
    const rightPts = coords.slice(split);

    const toPath = (pts: typeof coords) =>
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');

    return {
      leftPath: toPath(leftPts),
      rightPath: rightPts.length > 1 ? toPath(rightPts) : '',
    };
  }, [coords, hoverIdx]);

  const handlePointer = useCallback(
    (clientX: number) => {
      if (!svgRef.current || coords.length < 2) return;
      const rect = svgRef.current.getBoundingClientRect();
      const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(relX * (coords.length - 1));
      setHoverIdx(idx);
      const pt = coords[idx];
      if (pt) {
        onScrub({ timestamp: pt.ts, price: pt.price });
      }
    },
    [coords, onScrub]
  );

  const handleLeave = useCallback(() => {
    setHoverIdx(null);
    onScrub(null);
  }, [onScrub]);

  const lastCoord = coords.length > 0 ? coords[coords.length - 1] : null;
  const marker = activePoint ?? lastCoord;

  return (
    <div className="select-none">
      <div className="relative w-full h-[240px] sm:h-[270px]">
        {loading ? (
          <div className="w-full h-full flex items-center justify-center">
            <span className="text-[14px] text-[#767b85] animate-pulse">
              Loading price chart...
            </span>
          </div>
        ) : coords.length < 2 ? (
          <div className="w-full h-full flex items-center justify-center">
            <span className="text-[14px] text-[#767b85]">
              Price history is not available for this timeframe yet.
            </span>
          </div>
        ) : (
          <>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="none"
              className="w-full h-full cursor-crosshair touch-none overflow-visible"
              onPointerMove={(e) => handlePointer(e.clientX)}
              onPointerDown={(e) => handlePointer(e.clientX)}
              onPointerLeave={handleLeave}
              role="img"
              aria-label="Interactive price history chart"
            >
              <line
                x1={padX}
                y1={baseY}
                x2={width - padX}
                y2={baseY}
                stroke="rgba(255,255,255,0.18)"
                strokeWidth="1"
                strokeDasharray="3 5"
                vectorEffect="non-scaling-stroke"
              />

              {rightPath && (
                <path
                  d={rightPath}
                  fill="none"
                  stroke={activeColor}
                  strokeOpacity="0.22"
                  strokeWidth="1.8"
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {leftPath && (
                <path
                  d={leftPath}
                  fill="none"
                  stroke={activeColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={0}
                  x2={activePoint.x}
                  y2={height}
                  stroke="#FF5500"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>

            {marker && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${(marker.x / width) * 100}%`,
                  top: `${(marker.y / height) * 100}%`,
                  width: activePoint ? 9 : 7,
                  height: activePoint ? 9 : 7,
                  backgroundColor: activePoint ? '#000000' : activeColor,
                  border: activePoint ? `2px solid ${activeColor}` : 'none',
                }}
              />
            )}
          </>
        )}

        {!loading && coords.length >= 2 && (
          <div className="pointer-events-none absolute top-1 right-0 text-[13px] text-[#767b85] tabular-nums">
            High ${maxPrice.toFixed(maxPrice >= 10 ? 2 : 4)} · Low $
            {minPrice.toFixed(minPrice >= 10 ? 2 : 4)}
          </div>
        )}
      </div>

      {/* Sharp connected timeframe strip */}
      <div className="mt-6 pt-5 border-t border-white/[0.14] flex items-center justify-between">
        <div className="inline-flex items-center border border-white/[0.2] divide-x divide-white/[0.2]">
          {RANGES.map((r) => {
            const active = range === r.value;
            return (
              <button
                key={r.value}
                type="button"
                onClick={() => onRangeChange(r.value)}
                className={`px-4 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-black text-[#a8adb8] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
