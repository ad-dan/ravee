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
    <div className="px-6 py-4">
      {/* Header row: title + external link */}
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <a
          href={market.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[14px] font-medium text-white hover:text-[#FF5500] leading-snug transition-colors"
        >
          {market.title}
        </a>
        <a
          href={market.url}
          target="_blank"
          rel="noopener noreferrer"
          title="Open market"
          aria-label="Open market"
          className="text-[#767b85] hover:text-white transition-colors shrink-0 mt-0.5"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Split Yes / No Probability Bar */}
      <div className="h-[3px] w-full bg-white/[0.1] flex mt-2.5 mb-3">
        <div className="h-full bg-[#00E676]" style={{ width: `${market.yes_pct}%` }} />
        <div className="h-full bg-[#FF3B30]" style={{ width: `${market.no_pct}%` }} />
      </div>

      {/* Direct Yes / No Trade Buttons */}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <button
          type="button"
          onClick={() => handleToggleSide('yes')}
          className={`py-2 px-3 text-[13px] font-semibold tabular-nums border transition-colors cursor-pointer ${
            selectedSide === 'yes'
              ? 'bg-[#00E676] text-black border-[#00E676]'
              : 'bg-black text-[#00E676] border-[#00E676]/40 hover:border-[#00E676] hover:bg-[#00E676]/10'
          }`}
        >
          Buy Yes {market.yes_pct}%
        </button>

        <button
          type="button"
          onClick={() => handleToggleSide('no')}
          className={`py-2 px-3 text-[13px] font-semibold tabular-nums border transition-colors cursor-pointer ${
            selectedSide === 'no'
              ? 'bg-[#FF3B30] text-black border-[#FF3B30]'
              : 'bg-black text-[#FF3B30] border-[#FF3B30]/40 hover:border-[#FF3B30] hover:bg-[#FF3B30]/10'
          }`}
        >
          Buy No {market.no_pct}%
        </button>
      </div>

      {market.volume_usd > 0 && !selectedSide && (
        <div className="text-[12px] text-[#767b85] tabular-nums">
          {formatCompactUsd(market.volume_usd)} vol
        </div>
      )}

      {/* Expandable Inline Quick-Trade Drawer */}
      {selectedSide && (
        <div className="mt-3 pt-3 border-t border-dashed border-white/[0.2] space-y-3">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[#a8adb8]">
              Order:{' '}
              <span
                className={`font-semibold uppercase ${
                  selectedSide === 'yes' ? 'text-[#00E676]' : 'text-[#FF3B30]'
                }`}
              >
                {selectedSide} ({sidePct}¢)
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedSide(null)}
              className="text-[#767b85] hover:text-white cursor-pointer"
              aria-label="Close trade ticket"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Custom USDC Input + Est. Payout */}
          <div className="flex items-center justify-between gap-3 px-3 py-2 border border-white/[0.16] bg-black">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[14px] text-[#767b85]">$</span>
              <input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9.]/g, ''))}
                aria-label="USDC amount"
                className="w-20 bg-transparent text-[15px] font-semibold text-white tabular-nums focus:outline-none"
              />
              <span className="text-[12px] text-[#767b85]">USDC</span>
            </div>
            <div className="text-right text-[12px] tabular-nums">
              <span className="text-[#767b85]">Est. payout </span>
              <span className="text-white font-semibold">
                {estPayout > 0 ? formatPrice(estPayout) : '$0.00'}
              </span>
            </div>
          </div>

          {/* Execute Button */}
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handlePlaceOrder()}
            className="te-btn-orange w-full py-2.5 px-4 text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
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
            <p className="text-[12px] text-[#FF3B30] leading-snug">{errorMsg}</p>
          )}

          {txSignature && (
            <div className="px-3 py-2 border border-[#00E676]/40 bg-[#00E676]/10 flex items-center justify-between text-[12px]">
              <span className="inline-flex items-center gap-1.5 text-[#00E676] font-semibold">
                <Check className="w-3.5 h-3.5" /> Order submitted
              </span>
              <a
                href={`https://solscan.io/tx/${encodeURIComponent(txSignature)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-white hover:underline"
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
