'use client';

import React from 'react';

export function RaveeMark({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="1" y="1" width="22" height="22" fill="#FF5500" />
      <circle cx="12" cy="11" r="4.5" fill="#000000" />
      <rect x="4" y="16" width="16" height="2.2" fill="#000000" />
    </svg>
  );
}
