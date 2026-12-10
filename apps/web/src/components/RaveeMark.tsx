'use client';

import React from 'react';

export function RaveeMark({
  size = 22,
  inverted = false,
  className = '',
}: {
  size?: number;
  inverted?: boolean;
  className?: string;
}) {
  if (inverted) {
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
        <circle cx="12" cy="10.2" r="5" fill="#060607" />
        <circle cx="13.5" cy="8.8" r="1.3" fill="#FF4F00" />
        <rect x="3" y="17.2" width="18" height="2.4" fill="#060607" />
      </svg>
    );
  }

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
      <rect x="1" y="1" width="22" height="22" fill="#FF4F00" />
      <circle cx="12" cy="10.5" r="4.6" fill="#060607" />
      <circle cx="13.4" cy="9.2" r="1.15" fill="#FF4F00" />
      <rect x="4" y="16.8" width="16" height="2.2" fill="#060607" />
    </svg>
  );
}
