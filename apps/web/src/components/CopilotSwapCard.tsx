'use client';

import React, { useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import type { CopilotCitation, SwapOrderResponse } from '@ravee/shared';
import { ArrowRightLeft, Check, ExternalLink, Loader2, X } from 'lucide-react';
import { createSwapOrder, executeSwapOrder } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { useUI } from './Providers';

function base64ToBytes(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

interface CopilotSwapCardProps {
  citation: CopilotCitation;
  solanaMint: string;
  onClose: () => void;
}

export function CopilotSwapCard({ citation, solanaMint, onClose }: CopilotSwapCardProps) {
  const { publicKey, connected, signTransaction } = useWallet();
  const { openWalletModal } = useUI();

  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amountInput, setAmountInput] = useState('50');
  const [quote, setQuote] = useState<SwapOrderResponse | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedAmount = Number(amountInput.replace(/[^0-9.]/g, ''));
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  const fetchLiveQuote = async (withTaker: boolean): Promise<SwapOrderResponse | null> => {
    if (validAmount <= 0) return null;
    setLoadingQuote(true);
    setErrorMsg(null);
    try {
      const order = await createSwapOrder({
        side,
        assetMint: solanaMint,
        amountUi: validAmount,
        taker: withTaker && publicKey ? publicKey.toBase58() : undefined,
      });
      setQuote(order);
      return order;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch Jupiter quote.');
      setQuote(null);
      return null;
    } finally {
      setLoadingQuote(false);
    }
  };

  const handleSwap = async () => {
    if (!connected || !publicKey || !signTransaction) {
      openWalletModal();
      return;
    }
    if (validAmount <= 0) return;

    setExecuting(true);
    setErrorMsg(null);
    setTxSignature(null);

    try {
      const order = await createSwapOrder({
        side,
        assetMint: solanaMint,
        amountUi: validAmount,
        taker: publicKey.toBase58(),
      });
      setQuote(order);

      if (!order.transaction || !order.requestId) {
        setErrorMsg('Insufficient balance or route unavailable for this wallet.');
        return;
      }

      const tx = VersionedTransaction.deserialize(base64ToBytes(order.transaction));
      const signed = await signTransaction(tx);
      const signedBase64 = bytesToBase64(signed.serialize());

      const res = await executeSwapOrder({
        signedTransaction: signedBase64,
        requestId: order.requestId,
        lastValidBlockHeight: order.lastValidBlockHeight,
      });

      if (!res.signature) {
        setErrorMsg(res.error ?? 'Swap did not land on Solana.');
        return;
      }
      setTxSignature(res.signature);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Swap cancelled or failed.');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="mt-2 p-3.5 bg-[#0B0C0E] border border-[#FF4F00]/45 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#F5F5F7]">
          <ArrowRightLeft className="w-3.5 h-3.5 text-[#FF4F00]" />
          <span>Quick Swap · {citation.symbol}</span>
          {citation.price_usd ? (
            <span className="text-[#7C8391] tabular-nums">{formatPrice(citation.price_usd)}</span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close swap card"
          className="text-[#7C8391] hover:text-[#F5F5F7] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="inline-flex border border-white/[0.16] divide-x divide-white/[0.16] shrink-0">
          <button
            type="button"
            onClick={() => {
              setSide('buy');
              setAmountInput('50');
              setQuote(null);
              setErrorMsg(null);
            }}
            className={`px-2.5 py-1 text-[11.5px] font-bold cursor-pointer ${
              side === 'buy' ? 'bg-[#FF4F00] text-[#060607]' : 'bg-[#08090B] text-[#A1A7B3]'
            }`}
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => {
              setSide('sell');
              setAmountInput('1');
              setQuote(null);
              setErrorMsg(null);
            }}
            className={`px-2.5 py-1 text-[11.5px] font-bold cursor-pointer ${
              side === 'sell' ? 'bg-[#F5F2EB] text-[#060607]' : 'bg-[#08090B] text-[#A1A7B3]'
            }`}
          >
            Sell
          </button>
        </div>

        <div className="flex-1 flex items-center bg-[#08090B] border border-white/[0.14] px-2.5 py-1">
          <input
            type="text"
            inputMode="decimal"
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value.replace(/[^0-9.]/g, ''));
              setQuote(null);
            }}
            className="w-full bg-transparent text-[13px] font-semibold text-[#F5F5F7] tabular-nums focus:outline-none"
            placeholder="0"
          />
          <span className="text-[11px] font-semibold text-[#7C8391] ml-1.5">
            {side === 'buy' ? 'USDC' : citation.symbol}
          </span>
        </div>

        <button
          type="button"
          disabled={validAmount <= 0 || loadingQuote}
          onClick={() => void fetchLiveQuote(false)}
          className="te-btn-outline px-2.5 py-1.5 text-[11.5px] font-semibold cursor-pointer disabled:opacity-40"
        >
          {loadingQuote ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Quote'}
        </button>
      </div>

      {quote && (
        <div className="px-2.5 py-2 bg-[#08090B] border border-white/[0.08] text-[12px] tabular-nums space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[#7C8391]">Live Jupiter output</span>
            <span className="font-semibold text-[#F5F5F7]">
              {side === 'buy'
                ? `${quote.outAmountUi.toFixed(quote.outAmountUi >= 1 ? 4 : 6)} ${citation.symbol}`
                : `$${quote.outAmountUi.toFixed(2)} USDC`}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#7C8391]">
            <span>Route</span>
            <span className="text-[#A1A7B3]">
              {quote.routeLabels.length > 0 ? quote.routeLabels.join(' → ') : (quote.router ?? 'Jupiter V2')}
              {quote.gasless ? ' · Gasless' : ''}
            </span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="px-2.5 py-2 border border-[#FF453A]/40 bg-[#FF453A]/10 text-[11.5px] text-[#FF453A]">
          {errorMsg}
        </div>
      )}

      {txSignature ? (
        <div className="px-2.5 py-2 border border-[#00DC82]/40 bg-[#00DC82]/10 flex items-center justify-between gap-2 text-[12px] text-[#00DC82]">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Check className="w-3.5 h-3.5" />
            Swap confirmed
          </span>
          <a
            href={`https://solscan.io/tx/${txSignature}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline hover:text-white"
          >
            Solscan <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      ) : (
        <button
          type="button"
          disabled={validAmount <= 0 || executing}
          onClick={() => void handleSwap()}
          className="te-btn-orange w-full py-2 px-3 text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          {executing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Signing &amp; Executing...</span>
            </>
          ) : !connected ? (
            <span>Connect Wallet to Swap</span>
          ) : (
            <span>
              {side === 'buy'
                ? `Swap $${validAmount} USDC → ${citation.symbol}`
                : `Swap ${validAmount} ${citation.symbol} → USDC`}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
