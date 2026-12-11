'use client';

import React, { useId, useMemo } from 'react';

interface SparklineProps {
  data: number[];
  positive?: boolean;
  width?: number;
  height?: number;
  strokeWidth?: number;
  showFill?: boolean;
  className?: string;
}

export function Sparkline({
  data,
  positive,
  width = 88,
  height = 28,
  strokeWidth = 1.45,
  showFill = true,
  className = '',
}: SparklineProps) {
  const gradId = useId();

  const { path, areaPath, lastPoint, isUp } = useMemo(() => {
    const valid = Array.isArray(data)
      ? data.filter((v) => typeof v === 'number' && Number.isFinite(v))
      : [];

    if (valid.length < 2) {
      return { path: '', areaPath: '', lastPoint: null, isUp: positive ?? true };
    }

    const step = valid.length > 40 ? valid.length / 40 : 1;
    const sampled: number[] = [];
    for (let i = 0; i < valid.length; i += step) {
      sampled.push(valid[Math.floor(i)]);
    }
    if (sampled[sampled.length - 1] !== valid[valid.length - 1]) {
      sampled.push(valid[valid.length - 1]);
    }

    const min = Math.min(...sampled);
    const max = Math.max(...sampled);
    const range = max - min || 1;
    const padY = 3;
    const padX = 2;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const points = sampled.map((val, idx) => {
      const x = padX + (idx / (sampled.length - 1)) * innerW;
      const y = padY + innerH - ((val - min) / range) * innerH;
      return [x, y] as const;
    });

    const d = points
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');

    const first = points[0];
    const last = points[points.length - 1];
    const area = `${d} L${last[0].toFixed(1)},${height} L${first[0].toFixed(1)},${height} Z`;

    const trendUp =
      positive !== undefined ? positive : sampled[sampled.length - 1] >= sampled[0];

    return {
      path: d,
      areaPath: area,
      lastPoint: last,
      isUp: trendUp,
    };
  }, [data, positive, width, height]);

  const stroke = isUp ? '#00DC82' : '#FF3B5C';

  if (!path) {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={className}
        aria-hidden="true"
      >
        <line
          x1="2"
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
          strokeDasharray="2 3"
        />
      </svg>
    );
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`overflow-visible ${className}`}
      aria-hidden="true"
    >
      {showFill && (
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
      )}
      {showFill && areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
      <path
        d={path}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {lastPoint && (
        <circle cx={lastPoint[0]} cy={lastPoint[1]} r="2" fill={stroke} />
      )}
    </svg>
  );
}
