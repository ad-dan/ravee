'use client';

import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { formatPercent, formatPrice } from '@/lib/format';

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
  heightClass?: string;
  showRangeBar?: boolean;
  rightSlot?: React.ReactNode;
}

const RANGES: Array<{ value: ChartRange; label: string }> = [
  { value: '1', label: '1D' },
  { value: '7', label: '1W' },
  { value: '30', label: '1M' },
  { value: '90', label: '3M' },
];

const TIME_FMT = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});

const DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

const TOOLTIP_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function formatAxisTick(ts: number, range: ChartRange): string {
  const date = new Date(ts);
  return range === '1' ? TIME_FMT.format(date) : DATE_FMT.format(date);
}

function formatTooltipTime(ts: number): string {
  return TOOLTIP_FMT.format(new Date(ts));
}

export function ScrubbablePriceChart({
  prices,
  loading,
  range,
  onRangeChange,
  onScrub,
  heightClass = 'h-[230px] sm:h-[275px]',
  showRangeBar = true,
  rightSlot,
}: ScrubbablePriceChartProps) {
  const gradId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 820;
  const height = 260;
  const padTop = 28;
  const padBottom = 18;
  const padX = 2;

  const { coords, baseY, minPrice, maxPrice, midPrice, axisTicks } = useMemo(() => {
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
        midPrice: 0,
        axisTicks: [] as string[],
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

    const tickIndices = [
      0,
      Math.floor((pts.length - 1) * 0.33),
      Math.floor((pts.length - 1) * 0.67),
      pts.length - 1,
    ];
    const ticks = tickIndices.map((idx) => formatAxisTick(pts[idx].ts, range));

    return {
      coords: pts,
      baseY: startY,
      minPrice: min,
      maxPrice: max,
      midPrice: (min + max) / 2,
      axisTicks: ticks,
    };
  }, [prices, range]);

  const activePoint = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const activeColor = useMemo(() => {
    if (coords.length < 2) return '#FF7A00';
    const comparePrice = activePoint ? activePoint.price : coords[coords.length - 1].price;
    return comparePrice >= coords[0].price ? '#00DC82' : '#FF3B5C';
  }, [coords, activePoint]);

  const { leftPath, areaPath, rightPath } = useMemo(() => {
    if (coords.length < 2) {
      return { leftPath: '', areaPath: '', rightPath: '' };
    }

    const split = hoverIdx !== null ? hoverIdx : coords.length - 1;
    const leftPts = coords.slice(0, split + 1);
    const rightPts = coords.slice(split);

    const toPath = (pts: typeof coords) =>
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');

    const lp = toPath(leftPts);
    const firstPt = leftPts[0];
    const lastPt = leftPts[leftPts.length - 1];
    const area =
      leftPts.length > 1
        ? `${lp} L${lastPt.x.toFixed(1)},${height} L${firstPt.x.toFixed(1)},${height} Z`
        : '';

    return {
      leftPath: lp,
      areaPath: area,
      rightPath: rightPts.length > 1 ? toPath(rightPts) : '',
    };
  }, [coords, hoverIdx]);

  const selectIndex = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(coords.length - 1, idx));
      setHoverIdx(clamped);
      const pt = coords[clamped];
      if (pt) {
        onScrub({ timestamp: pt.ts, price: pt.price });
      }
    },
    [coords, onScrub]
  );

  const handlePointer = useCallback(
    (clientX: number) => {
      if (!svgRef.current || coords.length < 2) return;
      const rect = svgRef.current.getBoundingClientRect();
      const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(relX * (coords.length - 1));
      selectIndex(idx);
    },
    [coords.length, selectIndex]
  );

  const handleLeave = useCallback(() => {
    setHoverIdx(null);
    onScrub(null);
  }, [onScrub]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<SVGSVGElement>) => {
      if (coords.length < 2) return;
      const step = Math.max(1, Math.round(coords.length / 24));
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const cur = hoverIdx ?? coords.length - 1;
        selectIndex(cur - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const cur = hoverIdx ?? 0;
        selectIndex(cur + step);
      } else if (e.key === 'Escape') {
        handleLeave();
      }
    },
    [coords.length, hoverIdx, selectIndex, handleLeave]
  );

  const lastCoord = coords.length > 0 ? coords[coords.length - 1] : null;
  const marker = activePoint ?? lastCoord;

  const activeDeltaPct = useMemo(() => {
    if (!activePoint || coords.length < 2 || coords[0].price <= 0) return null;
    return ((activePoint.price - coords[0].price) / coords[0].price) * 100;
  }, [activePoint, coords]);

  const gridRows = [
    { y: padTop, label: formatPrice(maxPrice) },
    { y: padTop + (height - padTop - padBottom) / 2, label: formatPrice(midPrice) },
    { y: height - padBottom, label: formatPrice(minPrice) },
  ];

  return (
    <div className="select-none">
      <div className={`relative w-full ${heightClass}`}>
        {loading ? (
          <div className="w-full h-full flex flex-col justify-between py-4">
            <div className="h-[1px] w-full bg-white/[0.06]" />
            <div className="flex items-center justify-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#FF7A00] animate-pulse" />
              <span className="text-[13px] text-[#7C8391]">Loading...</span>
            </div>
            <div className="h-[1px] w-full bg-white/[0.06]" />
          </div>
        ) : coords.length < 2 ? (
          <div className="w-full h-full flex items-center justify-center border border-dashed border-white/[0.12] bg-[#08090B]">
            <span className="text-[13px] text-[#7C8391]">No data</span>
          </div>
        ) : (
          <>
            <svg
              ref={svgRef}
              tabIndex={0}
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="none"
              className="w-full h-full cursor-crosshair touch-none overflow-visible focus:outline-none"
              onPointerMove={(e) => handlePointer(e.clientX)}
              onPointerDown={(e) => handlePointer(e.clientX)}
              onPointerLeave={handleLeave}
              onKeyDown={handleKeyDown}
              role="img"
              aria-label="Price chart. Use left and right arrow keys to inspect prices."
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={activeColor} stopOpacity="0.18" />
                  <stop offset="85%" stopColor={activeColor} stopOpacity="0.02" />
                  <stop offset="100%" stopColor={activeColor} stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Horizontal Gridlines */}
              {gridRows.map((row, idx) => (
                <line
                  key={idx}
                  x1={padX}
                  y1={row.y}
                  x2={width - padX}
                  y2={row.y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              ))}

              {/* Opening Baseline */}
              <line
                x1={padX}
                y1={baseY}
                x2={width - padX}
                y2={baseY}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1"
                strokeDasharray="3 5"
                vectorEffect="non-scaling-stroke"
              />

              {/* Area Fill */}
              {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

              {/* Trailing Path */}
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

              {/* Active Curve */}
              {leftPath && (
                <path
                  d={leftPath}
                  fill="none"
                  stroke={activeColor}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {/* Crosshair */}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={0}
                  x2={activePoint.x}
                  y2={height}
                  stroke="#FF7A00"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>

            {/* Right-aligned Y-Axis Reference Labels */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-1 flex flex-col justify-between py-2 text-[11px] text-[#7C8391] tabular-nums text-right"
            >
              <span className="bg-[#060607]/85 px-1">{gridRows[0].label}</span>
              <span className="bg-[#060607]/85 px-1 hidden sm:inline">{gridRows[1].label}</span>
              <span className="bg-[#060607]/85 px-1">{gridRows[2].label}</span>
            </div>

            {/* Active Point Marker */}
            {marker && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${(marker.x / width) * 100}%`,
                  top: `${(marker.y / height) * 100}%`,
                }}
              >
                {!activePoint && (
                  <span
                    className="te-chart-ring absolute inset-0 rounded-full"
                    style={{
                      border: `1.5px solid ${activeColor}`,
                    }}
                  />
                )}
                <span
                  className="relative block rounded-full"
                  style={{
                    width: activePoint ? 10 : 8,
                    height: activePoint ? 10 : 8,
                    backgroundColor: activePoint ? '#060607' : activeColor,
                    border: activePoint ? `2.5px solid ${activeColor}` : 'none',
                    boxShadow: `0 0 0 4px ${activeColor}26`,
                  }}
                />
              </div>
            )}

            {/* Floating Crosshair Readout Pill */}
            {activePoint && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 -translate-x-1/2 px-2.5 py-1 bg-[#111317]/95 border border-white/[0.18] text-[12px] tabular-nums whitespace-nowrap flex items-center gap-2 shadow-lg"
                style={{
                  left: `${Math.min(84, Math.max(16, (activePoint.x / width) * 100))}%`,
                }}
              >
                <span className="font-semibold text-[#F5F5F7]">
                  {formatPrice(activePoint.price)}
                </span>
                {activeDeltaPct !== null && (
                  <span
                    className={`font-semibold ${
                      activeDeltaPct >= 0 ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                    }`}
                  >
                    {formatPercent(activeDeltaPct)}
                  </span>
                )}
                <span className="text-[#7C8391] hidden sm:inline">
                  {formatTooltipTime(activePoint.ts)}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Time Axis */}
      {!loading && axisTicks.length >= 2 && (
        <div
          aria-hidden="true"
          className="mt-1.5 flex items-center justify-between text-[11px] text-[#7C8391] tabular-nums"
        >
          {axisTicks.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
      )}

      {/* Connected Timeframe Switcher + Range Summary */}
      {showRangeBar && (
        <div className="mt-4 pt-4 border-t border-white/[0.11] flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Chart timeframe"
            className="inline-flex items-center border border-white/[0.18] divide-x divide-white/[0.18]"
          >
            {RANGES.map((r) => {
              const active = range === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => onRangeChange(r.value)}
                  className={`min-h-[34px] px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#F5F2EB] text-[#060607]'
                      : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7] hover:bg-[#111317]'
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4 text-[12.5px] text-[#7C8391] tabular-nums">
            {!loading && coords.length >= 2 && (
              <span>
                Range{' '}
                <span className="text-[#A1A7B3] font-medium">
                  {formatPrice(minPrice)} – {formatPrice(maxPrice)}
                </span>
              </span>
            )}
            {rightSlot}
          </div>
        </div>
      )}
    </div>
  );
}
