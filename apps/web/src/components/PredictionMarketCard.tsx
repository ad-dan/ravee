'use client';

import React, { useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import type { RwaPredictionMarket } from '@ravee/shared';
import { ArrowUpRight, Check, Loader2, X } from 'lucide-react';
import { createPredictionOrder } from '@/lib/api';
import { formatCompactUsd, formatPrice } from '@/lib/format';
import { useUI } from './Providers';

interface PredictionMarketCardProps {
  market: RwaPredictionMarket;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function PredictionMarketCard({ market }: PredictionMarketCardProps) {
  const { connection } = useConnection();
  const { publicKey, connected, sendTransaction } = useWallet();
  const { openWalletModal } = useUI();

  const [selectedSide, setSelectedSide] = useState<'yes' | 'no' | null>(null);
  const [amountInput, setAmountInput] = useState('10');
  const [submitting, setSubmitting] = useState(false);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedAmount = Number(amountInput.replace(/[^0-9.]/g, ''));
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount >= 1 ? parsedAmount : 0;

  const sidePct = selectedSide === 'no' ? market.no_pct : market.yes_pct;
  const estPayout = validAmount > 0 && sidePct > 0 ? validAmount / (sidePct / 100) : 0;

  const handleToggleSide = (side: 'yes' | 'no') => {
    setErrorMsg(null);
    setTxSignature(null);
    setSelectedSide((prev) => (prev === side ? null : side));
  };

  const handlePlaceOrder = async () => {
    if (!selectedSide) return;
    if (!connected || !publicKey) {
      openWalletModal();
      return;
    }
    if (validAmount < 1) {
      setErrorMsg('Enter at least $1 USDC.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setTxSignature(null);

    try {
      const res = await createPredictionOrder({
        ownerPubkey: publicKey.toBase58(),
        marketId: market.market_id,
        isYes: selectedSide === 'yes',
        amountUsd: validAmount,
      });

      if (!res.transaction) {
        setErrorMsg(
          `Need at least $${validAmount} USDC in your Solana wallet to place this order.`
        );
        return;
      }

      const tx = VersionedTransaction.deserialize(base64ToBytes(res.transaction));
      const signature = await sendTransaction(tx, connection);
      setTxSignature(signature);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transaction cancelled or failed.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="px-5 sm:px-6 py-4">
      {/* Header row */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <a
          href={market.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[14px] font-medium text-[#F5F5F7] hover:text-[#FF4F00] leading-snug transition-colors"
        >
          {market.title}
        </a>
        <a
          href={market.url}
          target="_blank"
          rel="noopener noreferrer"
          title="Open market"
          aria-label="Open external prediction market"
          className="text-[#7C8391] hover:text-[#F5F5F7] transition-colors shrink-0 mt-0.5"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Split Yes / No Probability Bar */}
      <div className="h-[4px] w-full bg-white/[0.08] flex gap-[2px] mt-2.5 mb-3">
        <div className="h-full bg-[#00DC82]" style={{ width: `${market.yes_pct}%` }} />
        <div className="h-full bg-[#FF453A]" style={{ width: `${market.no_pct}%` }} />
      </div>

      {/* Direct Yes / No Trade Buttons */}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <button
          type="button"
          onClick={() => handleToggleSide('yes')}
          className={`min-h-[38px] py-2 px-3 text-[13px] font-semibold tabular-nums border transition-colors cursor-pointer ${
            selectedSide === 'yes'
              ? 'bg-[#00DC82] text-[#060607] border-[#00DC82]'
              : 'bg-[#08090B] text-[#00DC82] border-[#00DC82]/35 hover:border-[#00DC82] hover:bg-[#00DC82]/10'
          }`}
        >
          Yes {market.yes_pct}%
        </button>

        <button
          type="button"
          onClick={() => handleToggleSide('no')}
          className={`min-h-[38px] py-2 px-3 text-[13px] font-semibold tabular-nums border transition-colors cursor-pointer ${
            selectedSide === 'no'
              ? 'bg-[#FF453A] text-[#060607] border-[#FF453A]'
              : 'bg-[#08090B] text-[#FF453A] border-[#FF453A]/35 hover:border-[#FF453A] hover:bg-[#FF453A]/10'
          }`}
        >
          No {market.no_pct}%
        </button>
      </div>

      {market.volume_usd > 0 && !selectedSide && (
        <div className="text-[12px] text-[#7C8391] tabular-nums">
          {formatCompactUsd(market.volume_usd)} volume · {market.venue}
        </div>
      )}

      {/* Expandable Inline Quick-Trade Ticket */}
      {selectedSide && (
        <div className="mt-3 pt-3 border-t border-dashed border-white/[0.2] space-y-3">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[#A1A7B3]">
              Position:{' '}
              <span
                className={`font-semibold uppercase ${
                  selectedSide === 'yes' ? 'text-[#00DC82]' : 'text-[#FF453A]'
                }`}
              >
                {selectedSide} ({sidePct}¢ implied)
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedSide(null)}
              className="p-1 text-[#7C8391] hover:text-[#F5F5F7] cursor-pointer"
              aria-label="Close prediction ticket"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 px-3 py-2 te-dashed-slot">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[14px] text-[#7C8391]">$</span>
              <input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9.]/g, ''))}
                aria-label="USDC amount"
                className="w-20 bg-transparent text-[15px] font-semibold text-[#F5F5F7] tabular-nums focus:outline-none"
              />
              <span className="text-[12px] text-[#7C8391]">USDC</span>
            </div>
            <div className="text-right text-[12px] tabular-nums">
              <span className="text-[#7C8391]">Max payout </span>
              <span className="text-[#F5F5F7] font-semibold">
                {estPayout > 0 ? formatPrice(estPayout) : '$0.00'}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handlePlaceOrder()}
            className="te-btn-orange w-full min-h-[40px] py-2.5 px-4 text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Preparing transaction...</span>
              </>
            ) : !connected ? (
              <span>Connect wallet to trade</span>
            ) : (
              <span>
                Buy {selectedSide.toUpperCase()} · ${validAmount || 0} USDC
              </span>
            )}
          </button>

          {errorMsg && (
            <p className="text-[12px] text-[#FF453A] leading-snug">{errorMsg}</p>
          )}

          {txSignature && (
            <div className="px-3 py-2 border border-[#00DC82]/40 bg-[#00DC82]/10 flex items-center justify-between text-[12px]">
              <span className="inline-flex items-center gap-1.5 text-[#00DC82] font-semibold">
                <Check className="w-3.5 h-3.5" /> Order submitted
              </span>
              <a
                href={`https://solscan.io/tx/${encodeURIComponent(txSignature)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#F5F5F7] hover:underline"
              >
                Solscan <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
