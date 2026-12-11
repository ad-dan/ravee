'use client';

import React, { useEffect, useRef, useState } from 'react';

interface RaveeMarkProps {
  size?: number;
  inverted?: boolean;
  /** Enables cursor-tracking pupil, occasional mechanical blink, and hover detent rotation */
  interactive?: boolean;
  className?: string;
}

const REST_OFFSET = { x: 1.55, y: -1.55 };
const MAX_TRAVEL = 2.1;

export function RaveeMark({
  size = 22,
  inverted = false,
  interactive = false,
  className = '',
}: RaveeMarkProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pupilGroupRef = useRef<SVGGElement | null>(null);
  const [blinking, setBlinking] = useState(false);

  useEffect(() => {
    if (!interactive) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) return;

    let rafId: number | null = null;
    let targetX = REST_OFFSET.x;
    let targetY = REST_OFFSET.y;
    let currentX = REST_OFFSET.x;
    let currentY = REST_OFFSET.y;

    const applyTransform = () => {
      if (pupilGroupRef.current) {
        pupilGroupRef.current.style.transform = `translate3d(${currentX.toFixed(2)}px, ${currentY.toFixed(2)}px, 0)`;
      }
    };

    const tick = () => {
      const dx = targetX - currentX;
      const dy = targetY - currentY;

      if (Math.abs(dx) < 0.02 && Math.abs(dy) < 0.02) {
        currentX = targetX;
        currentY = targetY;
        applyTransform();
        rafId = null;
        return;
      }

      currentX += dx * 0.22;
      currentY += dy * 0.22;
      applyTransform();
      rafId = requestAnimationFrame(tick);
    };

    const scheduleTick = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const el = svgRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);

      if (dist < 4) {
        targetX = 0;
        targetY = 0;
      } else {
        // Ease travel smoothly with distance so nearby movements feel tactile
        const strength = Math.min(1, dist / 180);
        const travel = MAX_TRAVEL * strength;
        targetX = (dx / dist) * travel;
        targetY = (dy / dist) * travel;
      }

      scheduleTick();
    };

    const handlePointerLeave = () => {
      targetX = REST_OFFSET.x;
      targetY = REST_OFFSET.y;
      scheduleTick();
    };

    applyTransform();
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', handlePointerLeave);

    // Subtle periodic mechanical blink (4.5s - 8s)
    let blinkTimeout: ReturnType<typeof setTimeout>;
    let unblinkTimeout: ReturnType<typeof setTimeout>;

    const scheduleBlink = () => {
      const delay = 4500 + Math.random() * 3500;
      blinkTimeout = setTimeout(() => {
        setBlinking(true);
        unblinkTimeout = setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 135);
      }, delay);
    };

    scheduleBlink();

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.documentElement.removeEventListener('pointerleave', handlePointerLeave);
      if (rafId !== null) cancelAnimationFrame(rafId);
      clearTimeout(blinkTimeout);
      clearTimeout(unblinkTimeout);
    };
  }, [interactive]);

  const fg = '#060607';
  const accent = '#FF7A00';

  const markContent = (
    <>
      {/* 8 Flat-Ended TE Encoder Calibration Ticks */}
      <g
        stroke={fg}
        strokeWidth="1.8"
        strokeLinecap="butt"
        className={
          interactive
            ? 'origin-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-45'
            : undefined
        }
        style={{ transformOrigin: '12px 12px' }}
      >
        <line x1="12" y1="1.5" x2="12" y2="4.8" />
        <line x1="12" y1="19.2" x2="12" y2="22.5" />
        <line x1="1.5" y1="12" x2="4.8" y2="12" />
        <line x1="19.2" y1="12" x2="22.5" y2="12" />
        <line x1="17.1" y1="6.9" x2="19.2" y2="4.8" />
        <line x1="17.1" y1="17.1" x2="19.2" y2="19.2" />
        <line x1="6.9" y1="17.1" x2="4.8" y2="19.2" />
        <line x1="6.9" y1="6.9" x2="4.8" y2="4.8" />
      </g>

      {/* Solid Solar Core */}
      <circle cx="12" cy="12" r="4.9" fill={fg} />

      {/* Mechanical Encoder Pip / Living Eye */}
      <g
        ref={pupilGroupRef}
        style={{
          transform: `translate3d(${REST_OFFSET.x}px, ${REST_OFFSET.y}px, 0)`,
        }}
      >
        <circle
          cx="12"
          cy="12"
          r="1.25"
          fill={accent}
          style={{
            transformOrigin: '12px 12px',
            transform: blinking ? 'scaleY(0.12)' : 'scaleY(1)',
            transition: 'transform 90ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </g>
    </>
  );

  if (inverted) {
    return (
      <svg
        ref={svgRef}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
      >
        {markContent}
      </svg>
    );
  }

  return (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="24" height="24" fill={accent} />
      <g transform="translate(12 12) scale(0.84) translate(-12 -12)">
        {markContent}
      </g>
    </svg>
  );
}
