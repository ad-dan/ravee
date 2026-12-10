'use client';

import React, { useState } from 'react';

interface AssetAvatarProps {
  src: string | null | undefined;
  symbol: string;
  name: string;
  size?: number;
}

export function AssetAvatar({ src, symbol, name, size = 32 }: AssetAvatarProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full border border-white/10 bg-[#15181d] flex items-center justify-center font-mono-telemetry text-[10px] tracking-wider text-[#E8A838] select-none"
        aria-label={name}
      >
        {symbol.slice(0, 3).toUpperCase()}
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="shrink-0 rounded-full overflow-hidden border border-white/10 bg-[#15181d] flex items-center justify-center"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
