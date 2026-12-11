'use client';

import React, { useEffect, useRef } from 'react';
import type { RwaCategory } from '@ravee/shared';

export interface OscilloscopeChannelSignal {
  category: RwaCategory;
  /** Normalized 0..1 curve derived from live market sparklines */
  samples: number[];
  /** Average 24h % change for semantic harmonic trace color */
  avgChange24h: number;
  /** Top asset label */
  leadSymbol: string;
}

interface LandingOscilloscopeProps {
  signal: OscilloscopeChannelSignal;
  className?: string;
}

const SAMPLE_COUNT = 72;

const CALIBRATION_NODES = [
  { x: 0.14, y: 0.24 },
  { x: 0.28, y: 0.64 },
  { x: 0.62, y: 0.2 },
  { x: 0.81, y: 0.56 },
  { x: 0.88, y: 0.28 },
];

function resampleCurve(input: number[], count: number): number[] {
  if (!input || input.length < 2) {
    return Array.from({ length: count }, (_, i) => {
      const t = i / (count - 1);
      return (
        0.5 +
        0.22 * Math.sin(t * Math.PI * 3.5) +
        0.11 * Math.cos(t * Math.PI * 7.2) +
        0.06 * Math.sin(t * Math.PI * 13.0)
      );
    });
  }

  let min = Infinity;
  let max = -Infinity;
  for (const v of input) {
    if (Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const span = max - min || 1;
  const normalized = input.map((v) => (Number.isFinite(v) ? (v - min) / span : 0.5));

  const out: number[] = new Array(count);
  const last = normalized.length - 1;
  for (let i = 0; i < count; i++) {
    const pos = (i / (count - 1)) * last;
    const lo = Math.floor(pos);
    const hi = Math.min(last, lo + 1);
    const frac = pos - lo;
    out[i] = normalized[lo] * (1 - frac) + normalized[hi] * frac;
  }
  return out;
}

const CATEGORY_FREQ: Record<RwaCategory, { carrier: number; mod: number; speed: number }> = {
  stocks: { carrier: 2.2, mod: 5.0, speed: 0.72 },
  etfs: { carrier: 1.5, mod: 3.4, speed: 0.54 },
  treasuries: { carrier: 0.9, mod: 2.1, speed: 0.36 },
  commodities: { carrier: 1.8, mod: 4.2, speed: 0.62 },
};

export function LandingOscilloscope({ signal, className = '' }: LandingOscilloscopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetCurveRef = useRef<number[]>(resampleCurve(signal.samples, SAMPLE_COUNT));
  const currentCurveRef = useRef<number[]>([...targetCurveRef.current]);
  const signalMetaRef = useRef(signal);

  useEffect(() => {
    targetCurveRef.current = resampleCurve(signal.samples, SAMPLE_COUNT);
    signalMetaRef.current = signal;
  }, [signal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId: number | null = null;
    let isVisible = true;
    let isDocumentVisible = !document.hidden;
    const startTime = performance.now();

    const pointer = {
      x: 0.68,
      y: 0.55,
      targetX: 0.68,
      targetY: 0.55,
      active: false,
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const evaluateY = (
      curve: number[],
      normX: number,
      time: number,
      baseY: number,
      amp: number,
      phaseOffset: number,
      harmonicScale: number,
      freq: { carrier: number; mod: number; speed: number },
      pointerPull: number
    ) => {
      const idxFloat = normX * (curve.length - 1);
      const lo = Math.max(0, Math.min(curve.length - 1, Math.floor(idxFloat)));
      const hi = Math.min(curve.length - 1, lo + 1);
      const frac = idxFloat - lo;
      const sample = curve[lo] * (1 - frac) + curve[hi] * frac;

      const edgeEnv = Math.sin(Math.PI * normX);
      const env = Math.pow(Math.max(0, edgeEnv), 0.42);

      const wave =
        Math.sin(normX * Math.PI * 2 * freq.carrier + time * freq.speed + phaseOffset) * 0.18 +
        Math.cos(normX * Math.PI * 2 * freq.mod - time * freq.speed * 0.65 + phaseOffset) * 0.08;

      const dist = Math.abs(normX - pointer.x);
      const resonance =
        pointerPull *
        Math.exp(-(dist * dist) / 0.012) *
        Math.sin(normX * 26 - time * 3.2) *
        0.15;

      const centered = (sample - 0.5) * 1.42 + wave * harmonicScale + resonance;
      return baseY - centered * amp * env;
    };

    const drawFrame = (nowMs: number) => {
      const time = reducedMotion ? 0 : nowMs * 0.001;
      const drawProgress = reducedMotion ? 1 : Math.min(1, (nowMs - startTime) / 850);
      const meta = signalMetaRef.current;
      const freq = CATEGORY_FREQ[meta.category] ?? CATEGORY_FREQ.stocks;
      const target = targetCurveRef.current;
      const current = currentCurveRef.current;

      for (let i = 0; i < SAMPLE_COUNT; i++) {
        current[i] += (target[i] - current[i]) * (reducedMotion ? 1 : 0.1);
      }

      pointer.x += (pointer.targetX - pointer.x) * (reducedMotion ? 1 : 0.14);
      pointer.y += (pointer.targetY - pointer.y) * (reducedMotion ? 1 : 0.14);

      ctx.clearRect(0, 0, width, height);

      // 1. Matte obsidian radial depth
      const cx = width * 0.5;
      const cy = height * 0.41;
      const bgGrad = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(width, height) * 0.72);
      bgGrad.addColorStop(0, 'rgba(255, 122, 0, 0.045)');
      bgGrad.addColorStop(0.45, 'rgba(17, 19, 23, 0.24)');
      bgGrad.addColorStop(1, 'rgba(6, 6, 7, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Precision 48px orange crosshair matrix (OP-1 / Juice CAD field)
      const crossStep = width < 640 ? 44 : 52;
      const arm = 2.5;
      ctx.strokeStyle = 'rgba(255, 122, 0, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = crossStep; x < width; x += crossStep) {
        const px = Math.round(x) + 0.5;
        for (let y = crossStep; y < height; y += crossStep) {
          const py = Math.round(y) + 0.5;
          ctx.moveTo(px - arm, py);
          ctx.lineTo(px + arm, py);
          ctx.moveTo(px, py - arm);
          ctx.lineTo(px, py + arm);
        }
      }
      ctx.stroke();

      // Scattered solid orange calibration nodes
      ctx.fillStyle = 'rgba(255, 122, 0, 0.72)';
      for (const node of CALIBRATION_NODES) {
        ctx.beginPath();
        ctx.arc(node.x * width, node.y * height, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Macro Ravee Encoder Calibration Rings
      const ringRadius = Math.min(width, height) * (width < 640 ? 0.34 : 0.29);
      ctx.save();
      ctx.translate(cx, cy);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.arc(0, 0, ringRadius * 0.68, 0, Math.PI * 2);
      ctx.stroke();

      const rot = reducedMotion ? 0 : Math.sin(time * 0.18) * 0.08 + (pointer.x - 0.5) * 0.14;
      ctx.rotate(rot);
      ctx.strokeStyle = 'rgba(255, 122, 0, 0.24)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const r0 = ringRadius - 10;
        const r1 = ringRadius + 10;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
        ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Millimeter edge calibration rulers
      const rulerStep = 16;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = 76; y < height - 56; y += rulerStep) {
        const py = Math.round(y) + 0.5;
        const major = (Math.round(y - 76) / rulerStep) % 5 === 0;
        const len = major ? 12 : 6;
        ctx.moveTo(0, py);
        ctx.lineTo(len, py);
        ctx.moveTo(width, py);
        ctx.lineTo(width - len, py);
      }
      ctx.stroke();

      // 5. Oscilloscope Horizon Baseline
      const oscBaseY = height * (width < 640 ? 0.77 : 0.785);
      const oscAmp = Math.min(96, height * (width < 640 ? 0.1 : 0.115));
      const padX = width < 640 ? 20 : 44;
      const plotW = Math.max(10, width - padX * 2);

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, Math.round(oscBaseY) + 0.5);
      ctx.lineTo(width - padX, Math.round(oscBaseY) + 0.5);
      ctx.stroke();
      ctx.restore();

      const steps = width < 640 ? 96 : 160;
      const visibleSteps = Math.max(2, Math.floor(steps * drawProgress));
      const pointerPull = pointer.active ? 1 : 0.25;

      // Trace 3: Ghost reference envelope
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 242, 235, 0.16)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      for (let i = 0; i <= visibleSteps; i++) {
        const nx = i / steps;
        const x = padX + nx * plotW;
        const y = evaluateY(
          current,
          nx,
          time,
          oscBaseY,
          oscAmp * 0.72,
          1.4,
          1.35,
          freq,
          pointerPull * 0.4
        );
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Trace 2: Semantic market drift harmonic
      const isUp = meta.avgChange24h >= 0;
      ctx.save();
      ctx.strokeStyle = isUp ? 'rgba(0, 220, 130, 0.46)' : 'rgba(255, 59, 92, 0.46)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i <= visibleSteps; i++) {
        const nx = i / steps;
        const x = padX + nx * plotW;
        const y = evaluateY(
          current,
          nx,
          time,
          oscBaseY,
          oscAmp * 0.9,
          0.65,
          0.9,
          freq,
          pointerPull * 0.7
        );
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Subtle orange area wash beneath primary trace
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padX, height);
      for (let i = 0; i <= visibleSteps; i++) {
        const nx = i / steps;
        const x = padX + nx * plotW;
        const y = evaluateY(current, nx, time, oscBaseY, oscAmp, 0, 0.65, freq, pointerPull);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(padX + (visibleSteps / steps) * plotW, height);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, oscBaseY - oscAmp, 0, height);
      fillGrad.addColorStop(0, 'rgba(255, 122, 0, 0.085)');
      fillGrad.addColorStop(1, 'rgba(255, 122, 0, 0)');
      ctx.fillStyle = fillGrad;
      ctx.fill();
      ctx.restore();

      // Discrete OP-1 sample stems
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 122, 0, 0.16)';
      ctx.lineWidth = 1;
      const stemCount = width < 640 ? 24 : 44;
      ctx.beginPath();
      for (let i = 1; i < stemCount; i++) {
        const nx = i / stemCount;
        if (nx > drawProgress) break;
        const x = Math.round(padX + nx * plotW) + 0.5;
        const y = evaluateY(current, nx, time, oscBaseY, oscAmp, 0, 0.65, freq, pointerPull);
        ctx.moveTo(x, oscBaseY);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Trace 1: Primary Electric Orange Vector Beam
      ctx.save();
      ctx.strokeStyle = '#FF7A00';
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(255, 122, 0, 0.55)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      for (let i = 0; i <= visibleSteps; i++) {
        const nx = i / steps;
        const x = padX + nx * plotW;
        const y = evaluateY(current, nx, time, oscBaseY, oscAmp, 0, 0.65, freq, pointerPull);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // 6. Interactive Oscilloscope Reticle & Live Node Lock
      if (drawProgress > 0.75) {
        const lockNx = Math.max(0.06, Math.min(0.94, pointer.x));
        const lockX = padX + lockNx * plotW;
        const lockY = evaluateY(
          current,
          lockNx,
          time,
          oscBaseY,
          oscAmp,
          0,
          0.65,
          freq,
          pointerPull
        );

        ctx.save();
        ctx.strokeStyle = 'rgba(255, 122, 0, 0.28)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(Math.round(lockX) + 0.5, oscBaseY - oscAmp - 16);
        ctx.lineTo(Math.round(lockX) + 0.5, oscBaseY + oscAmp + 16);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(245, 242, 235, 0.16)';
        ctx.beginPath();
        ctx.moveTo(lockX + 10, Math.round(lockY) + 0.5);
        ctx.lineTo(width - 14, Math.round(lockY) + 0.5);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = '#FF7A00';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(lockX, lockY, 6.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#F5F2EB';
        ctx.beginPath();
        ctx.arc(lockX, lockY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      if (!isVisible || !isDocumentVisible) {
        rafId = null;
        return;
      }
      drawFrame(now);
      if (!reducedMotion) {
        rafId = requestAnimationFrame(loop);
      } else {
        rafId = null;
      }
    };

    const start = () => {
      if (rafId !== null) return;
      if (reducedMotion) {
        drawFrame(performance.now());
        return;
      }
      if (isVisible && isDocumentVisible) {
        rafId = requestAnimationFrame(loop);
      }
    };

    const stop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
        pointer.targetX = nx;
        pointer.targetY = ny;
        pointer.active = true;
        if (reducedMotion) drawFrame(performance.now());
      } else {
        pointer.active = false;
      }
    };

    const handleVisibility = () => {
      isDocumentVisible = !document.hidden;
      if (isDocumentVisible) start();
      else stop();
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      stop();
      start();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) start();
        else stop();
      },
      { threshold: 0.05 }
    );

    resize();
    observer.observe(canvas);
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery.addEventListener('change', handleMotionChange);

    start();

    return () => {
      stop();
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block w-full h-full ${className}`}
    />
  );
}
