'use client';

import React, { useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import type { WalletName } from '@solana/wallet-adapter-base';
import { X, ArrowUpRight, ShieldCheck, Check, Copy, LogOut } from 'lucide-react';
import { RaveeMark } from './RaveeMark';
import { ModalDialog } from './ui/Primitives';
import { shortAddress } from '@/lib/format';

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
}

export function WalletModal({ open, onClose }: WalletModalProps) {
  const { wallets, select, connecting, connected, publicKey, disconnect } = useWallet();
  const [copied, setCopied] = useState(false);

  const handleSelect = (name: WalletName) => {
    select(name);
    onClose();
  };

  const handleCopy = async () => {
    if (!publicKey) return;
    try {
      await navigator.clipboard.writeText(publicKey.toBase58());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Solana Wallet"
      maxWidthClass="max-w-[420px]"
    >
      <div className="w-full bg-[#060607] border border-white/[0.22] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-[#FF4F00] text-[#060607]">
          <div className="flex items-center gap-2.5">
            <RaveeMark size={18} inverted />
            <h2 className="font-pixel text-[15px] font-bold">
              {connected ? 'Wallet connected' : 'Connect wallet'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-black/15 transition-colors cursor-pointer"
            aria-label="Close wallet dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {connected && publicKey ? (
            <div className="space-y-4">
              <div className="p-4 bg-[#0B0C0E] border border-white/[0.14]">
                <div className="flex items-center gap-2 text-[12px] text-[#00DC82] font-semibold mb-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#00DC82]" />
                  <span>Solana Mainnet · Active</span>
                </div>
                <div className="font-pixel text-[18px] text-[#F5F5F7] tabular-nums">
                  {shortAddress(publicKey.toBase58(), 8)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="te-btn-outline py-2.5 px-3 text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                      <span className="text-[#00DC82]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy address</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void disconnect();
                    onClose();
                  }}
                  className="te-btn-outline py-2.5 px-3 text-[13px] font-semibold flex items-center justify-center gap-1.5 text-[#FF453A] hover:border-[#FF453A]/60 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-[14px] text-[#A1A7B3] leading-relaxed mb-5">
                Connect Phantom or Solflare to read your Solana RWA balances and sync your watchlist across sessions.
              </p>

              <div className="border border-white/[0.12] divide-y divide-white/[0.1]">
                {wallets.map((w) => {
                  const installed =
                    w.readyState === 'Installed' || w.readyState === 'Loadable';
                  return (
                    <button
                      key={w.adapter.name}
                      type="button"
                      disabled={connecting}
                      onClick={() => handleSelect(w.adapter.name)}
                      className="w-full flex items-center justify-between px-4 py-3.5 bg-[#0B0C0E] hover:bg-[#F5F2EB] text-[#F5F5F7] hover:text-[#060607] transition-colors duration-150 group cursor-pointer"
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
                        <span
                          className={`text-[12px] font-medium ${
                            installed
                              ? 'text-[#00DC82] group-hover:text-emerald-800'
                              : 'text-[#7C8391] group-hover:text-black/70'
                          }`}
                        >
                          {installed ? 'Detected' : 'Get wallet'}
                        </span>
                        <ArrowUpRight className="w-4 h-4 text-[#FF4F00] group-hover:text-[#060607]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.11] bg-[#08090B] flex items-center gap-2 text-[12.5px] text-[#A1A7B3]">
          <ShieldCheck className="w-4 h-4 text-[#00DC82] shrink-0" />
          <span>Read-only portfolio access. Transactions always require your signature.</span>
        </div>
      </div>
    </ModalDialog>
  );
}
