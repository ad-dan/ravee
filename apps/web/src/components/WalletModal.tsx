'use client';

import React, { useEffect } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import type { WalletName } from '@solana/wallet-adapter-base';
import { X, ArrowUpRight, ShieldCheck } from 'lucide-react';

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
}

export function WalletModal({ open, onClose }: WalletModalProps) {
  const { wallets, select, connecting } = useWallet();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSelect = (name: WalletName) => {
    select(name);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Connect wallet"
    >
      <div
        className="w-full max-w-[420px] bg-black border border-white/25"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[#FF5500] text-black">
          <h2 className="text-[15px] font-bold">Connect a wallet</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-black/15 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <p className="text-[14px] text-[#a8adb8] leading-relaxed mb-5">
            Connect Phantom or Solflare to view your holdings and sync your watchlist.
          </p>

          <div className="border border-white/[0.14] divide-y divide-white/[0.14]">
            {wallets.map((w) => {
              const installed = w.readyState === 'Installed' || w.readyState === 'Loadable';
              return (
                <button
                  key={w.adapter.name}
                  type="button"
                  disabled={connecting}
                  onClick={() => handleSelect(w.adapter.name)}
                  className="w-full flex items-center justify-between px-4 py-3.5 bg-black hover:bg-white hover:text-black transition-colors duration-150 group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    {w.adapter.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={w.adapter.icon}
                        alt={w.adapter.name}
                        className="w-6 h-6"
                      />
                    ) : (
                      <div className="w-6 h-6 bg-white/10" />
                    )}
                    <span className="text-[15px] font-semibold">{w.adapter.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] text-[#767b85] group-hover:text-black/70">
                      {installed ? 'Ready' : 'Get wallet'}
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-[#FF5500] group-hover:text-black" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.14] flex items-center gap-2 text-[13px] text-[#767b85]">
          <ShieldCheck className="w-4 h-4 text-[#00E676] shrink-0" />
          <span>Read-only access. Ravee never touches your funds.</span>
        </div>
      </div>
    </div>
  );
}
