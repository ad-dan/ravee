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
  const [loaded, setLoaded] = useState(false);

  const monogram = symbol.slice(0, 3).toUpperCase();

  return (
    <div
      style={{ width: size, height: size }}
      className="relative shrink-0 rounded-full overflow-hidden border border-white/[0.14] bg-[#111317] flex items-center justify-center select-none"
      aria-label={!src || failed ? name : undefined}
    >
      <span
        aria-hidden="true"
        className={`font-pixel text-[11px] font-bold tracking-tight text-[#FF7A00] transition-opacity duration-150 ${
          src && !failed && loaded ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {monogram}
      </span>

      {src && !failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={name}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-150 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}
