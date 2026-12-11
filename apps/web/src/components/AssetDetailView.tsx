'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import {
  ArrowLeft,
  Star,
  Share2,
  Check,
  Copy,
  ExternalLink,
  ArrowUpRight,
  Terminal,
  AlertTriangle,
  ShieldCheck,
  X,
  Loader2,
  RefreshCw,
  Zap,
} from 'lucide-react';
import {
  getCleanAssetDisplay,
  scoreGroupExecution,
  type RwaAsset,
  type SwapOrderResponse,
} from '@ravee/shared';
import {
  createDcaOrder,
  createSwapOrder,
  executeDcaOrder,
  executeSwapOrder,
  fetchAssetChart,
  fetchAssetDetail,
  fetchAssetNews,
  fetchAssetPredictions,
  fetchAssetTechnicals,
  fetchKaminoMarkets,
} from '@/lib/api';
import {
  CATEGORY_META,
  formatCompactUsd,
  formatDexName,
  formatNumber,
  formatPercent,
  formatPrice,
  shortAddress,
} from '@/lib/format';
import { useWatchlist } from '@/hooks/useWatchlist';
import { useUI } from './Providers';
import { AssetAvatar } from './AssetAvatar';
import { LiquidityMeter } from './LiquidityMeter';
import { PredictionMarketCard } from './PredictionMarketCard';
import {
  ScrubbablePriceChart,
  type ChartRange,
  type ScrubPoint,
} from './ScrubbablePriceChart';
import { HardwareEmptyState, ModalDialog } from './ui/Primitives';

interface AssetDetailViewProps {
  id: string;
}

type TradeSide = 'buy' | 'sell' | 'dca';

const DCA_FREQUENCIES = [
  { id: 'hourly', label: 'Hourly', seconds: 3600, unit: 'hr' },
  { id: 'daily', label: 'Daily', seconds: 86_400, unit: 'day' },
  { id: 'weekly', label: 'Weekly', seconds: 604_800, unit: 'wk' },
  { id: 'monthly', label: 'Monthly', seconds: 2_592_000, unit: 'mo' },
] as const;

const DCA_ORDER_COUNTS = [2, 4, 7, 12, 30];
const DCA_PRESETS = ['100', '250', '500', '1000'];
const MIN_DCA_USDC = 100;

const RANGE_LABELS: Record<ChartRange, string> = {
  '1': 'today',
  '7': 'past week',
  '30': 'past month',
  '90': 'past 3 months',
};

const BUY_PRESETS = ['50', '100', '250', '1000'];
const SELL_PRESETS = ['1', '5', '10', '25'];

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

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

export function AssetDetailView({ id }: AssetDetailViewProps) {
  const [range, setRange] = useState<ChartRange>('7');
  const [scrubPoint, setScrubPoint] = useState<ScrubPoint | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const [tradeSide, setTradeSide] = useState<TradeSide>('buy');
  const [amountInput, setAmountInput] = useState('250');
  const [dcaFrequencyIdx, setDcaFrequencyIdx] = useState(2); // Weekly
  const [dcaOrderCount, setDcaOrderCount] = useState(4);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [swapQuote, setSwapQuote] = useState<SwapOrderResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [swapExecuting, setSwapExecuting] = useState(false);
  const [swapTxSignature, setSwapTxSignature] = useState<string | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [mobileTradeOpen, setMobileTradeOpen] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);

  const { publicKey, connected, signTransaction } = useWallet();
  const { isWatched, toggle: toggleWatch } = useWatchlist();
  const { openCopilot, openWalletModal } = useUI();

  const {
    data: detail,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['ravee-asset', id],
    queryFn: () => fetchAssetDetail(id),
    staleTime: 120_000,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const providerParam = params.get('provider');
    if (providerParam) {
      setSelectedVariantId(providerParam);
    } else {
      setSelectedVariantId(null);
    }
  }, [id]);

  const allVariants = useMemo(
    () => (detail?.asset ? [detail.asset, ...(detail.peers ?? [])] : []),
    [detail]
  );

  const asset = useMemo(() => {
    if (!detail?.asset) return undefined;
    if (!selectedVariantId) return detail.asset;
    return (
      allVariants.find((v) => v.coingecko_id === selectedVariantId) ?? detail.asset
    );
  }, [detail?.asset, allVariants, selectedVariantId]);

  const peers = useMemo(
    () => (asset ? allVariants.filter((v) => v.coingecko_id !== asset.coingecko_id) : []),
    [allVariants, asset]
  );

  const canonicalId = detail?.asset?.coingecko_id ?? id;

  const handleSelectVariant = (coingeckoId: string) => {
    setSelectedVariantId(coingeckoId);
    setScrubPoint(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (coingeckoId === detail?.asset?.coingecko_id) {
        url.searchParams.delete('provider');
      } else {
        url.searchParams.set('provider', coingeckoId);
      }
      window.history.replaceState({}, '', url.toString());
    }
  };

  const { data: chartData, isLoading: chartLoading } = useQuery({
    queryKey: ['ravee-chart', asset?.coingecko_id ?? id, range],
    queryFn: () =>
      fetchAssetChart(asset?.coingecko_id ?? id, range, asset?.sparkline_7d),
    enabled: Boolean(asset),
    staleTime: 180_000,
  });

  const { data: predictions = [], isLoading: predictionsLoading } = useQuery({
    queryKey: ['ravee-predictions', canonicalId],
    queryFn: () => fetchAssetPredictions(canonicalId),
    enabled: Boolean(detail?.asset),
    staleTime: 600_000,
  });

  const { data: newsItems = [], isLoading: newsLoading } = useQuery({
    queryKey: ['ravee-asset-news', canonicalId],
    queryFn: () => fetchAssetNews(canonicalId),
    enabled: Boolean(detail?.asset),
    staleTime: 600_000,
  });

  const { data: technicals, isLoading: technicalsLoading } = useQuery({
    queryKey: ['ravee-technicals', asset?.coingecko_id ?? id],
    queryFn: () => fetchAssetTechnicals(asset?.coingecko_id ?? id),
    enabled: Boolean(asset),
    staleTime: 600_000,
  });

  const { data: kaminoMarkets = [] } = useQuery({
    queryKey: ['ravee-kamino-markets'],
    queryFn: fetchKaminoMarkets,
    staleTime: 120_000,
  });

  const bestKaminoMatch = useMemo(() => {
    if (!asset || kaminoMarkets.length === 0) return null;
    const underlying = (asset.underlying_ticker ?? asset.symbol).toUpperCase();
    const matches = kaminoMarkets.filter(
      (m) =>
        m.collateralMint === asset.solana_mint ||
        (m.asset.underlying_ticker ?? m.asset.symbol).toUpperCase() === underlying
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => a.debtBorrowApy - b.debtBorrowApy);
    return matches[0];
  }, [asset, kaminoMarkets]);

  const prices = chartData?.prices ?? [];

  const displayStats = useMemo(() => {
    const basePrice = prices.length > 0 ? prices[0][1] : null;
    const currentPrice = scrubPoint?.price ?? asset?.price_usd ?? null;

    let deltaUsd: number | null = null;
    let deltaPct: number | null = null;

    if (currentPrice !== null && basePrice !== null && basePrice > 0) {
      deltaUsd = currentPrice - basePrice;
      deltaPct = ((currentPrice - basePrice) / basePrice) * 100;
    } else if (
      !scrubPoint &&
      asset?.price_change_24h !== null &&
      asset?.price_change_24h !== undefined
    ) {
      deltaPct = asset.price_change_24h;
    }

    const timeLabel = scrubPoint
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(scrubPoint.timestamp))
      : RANGE_LABELS[range];

    return {
      price: currentPrice,
      deltaUsd,
      deltaPct,
      timeLabel,
      isUp: (deltaPct ?? 0) >= 0,
    };
  }, [prices, scrubPoint, asset, range]);

  const executionScores = useMemo(() => {
    if (allVariants.length === 0) return new Map();
    const scored = scoreGroupExecution(allVariants);
    return new Map(scored.map((s) => [s.coingecko_id, s]));
  }, [allVariants]);

  const providerComparison = useMemo(() => {
    if (!asset || peers.length === 0) return [];
    const all = [asset, ...peers].filter((a) => a.price_usd !== null && a.price_usd > 0);
    if (all.length < 2) return [];
    const liquid = all.filter((a) => (a.dex_liquidity_usd ?? 0) >= 25_000);
    const bestLiquidPrice =
      liquid.length > 0 ? Math.min(...liquid.map((a) => a.price_usd ?? Infinity)) : null;
    const basePrice = asset.price_usd ?? bestLiquidPrice ?? 0;

    return all
      .sort((a, b) => {
        const sa = executionScores.get(a.coingecko_id)?.score ?? 0;
        const sb = executionScores.get(b.coingecko_id)?.score ?? 0;
        return sb - sa;
      })
      .map((item) => {
        const diffPct =
          basePrice > 0 && item.price_usd !== null
            ? ((item.price_usd - basePrice) / basePrice) * 100
            : 0;
        const isLiquid = (item.dex_liquidity_usd ?? 0) >= 25_000;
        const exec = executionScores.get(item.coingecko_id);
        return {
          item,
          isCurrent: item.coingecko_id === asset.coingecko_id,
          isBestPrice:
            isLiquid && bestLiquidPrice !== null && item.price_usd === bestLiquidPrice,
          exec,
          diffPct,
        };
      });
  }, [asset, peers, executionScores]);

  const cheaperPeer = useMemo(() => {
    if (!asset?.price_usd || asset.price_usd <= 0 || peers.length === 0) return null;
    let best: { peer: RwaAsset; savePct: number } | null = null;
    for (const peer of peers) {
      if (
        peer.price_usd &&
        peer.price_usd > 0 &&
        (peer.dex_liquidity_usd ?? 0) >= 25_000 &&
        peer.price_usd < asset.price_usd
      ) {
        const savePct = ((asset.price_usd - peer.price_usd) / asset.price_usd) * 100;
        if (savePct >= 0.25 && savePct < 15 && (!best || savePct > best.savePct)) {
          best = { peer, savePct };
        }
      }
    }
    return best;
  }, [asset?.price_usd, peers]);

  const liveSignals = useMemo(() => {
    if (!asset || !technicals) return null;

    let score = 0;
    if (technicals.trend_positive === true) score += 1;
    else if (technicals.trend_positive === false) score -= 1;

    const mom = technicals.return_30d ?? asset.price_change_7d ?? 0;
    if (mom > 2) score += 1;
    else if (mom < -2) score -= 1;

    if (technicals.range_52w_pct !== null) {
      if (technicals.range_52w_pct >= 65) score += 1;
      else if (technicals.range_52w_pct <= 35) score -= 1;
    }

    type VerdictTone = 'bullish' | 'bearish' | 'oversold' | 'neutral';
    let verdict = 'NEUTRAL';
    let tone: VerdictTone = 'neutral';

    if (technicals.rsi_14 !== null && technicals.rsi_14 <= 32) {
      verdict = 'OVERSOLD';
      tone = 'oversold';
    } else if (score >= 1) {
      verdict = 'BULLISH';
      tone = 'bullish';
    } else if (score <= -1) {
      verdict = 'BEARISH';
      tone = 'bearish';
    }

    const strength =
      tone === 'oversold'
        ? 4
        : Math.max(1, Math.min(5, Math.abs(score) + 2));

    const chips: Array<{
      label: string;
      tone: 'up' | 'down' | 'accent' | 'neutral';
    }> = [];

    if (technicals.trend_label) {
      chips.push({
        label: technicals.trend_label,
        tone: technicals.trend_positive ? 'up' : 'down',
      });
    }

    if (technicals.rsi_14 !== null && technicals.rsi_14 <= 32) {
      chips.push({ label: `Oversold · RSI ${technicals.rsi_14.toFixed(1)}`, tone: 'up' });
    } else if (technicals.rsi_14 !== null && technicals.rsi_14 >= 68) {
      chips.push({ label: `Overbought · RSI ${technicals.rsi_14.toFixed(1)}`, tone: 'accent' });
    } else if (technicals.rsi_14 !== null) {
      chips.push({ label: `RSI ${technicals.rsi_14.toFixed(1)}`, tone: 'neutral' });
    }

    if (technicals.range_52w_pct !== null && technicals.range_52w_pct >= 85) {
      chips.push({ label: 'Near 52W high', tone: 'up' });
    } else if (technicals.range_52w_pct !== null && technicals.range_52w_pct <= 20) {
      chips.push({ label: 'Near 52W low', tone: 'accent' });
    } else if (technicals.volatility_30d !== null && technicals.volatility_30d >= 40) {
      chips.push({
        label: `High vol ${technicals.volatility_30d.toFixed(0)}%`,
        tone: 'neutral',
      });
    }

    return {
      verdict,
      tone,
      strength,
      chips: chips.slice(0, 3),
    };
  }, [asset, technicals]);

  const parsedInput = Number(amountInput.replace(/[^0-9.]/g, ''));
  const validInput = Number.isFinite(parsedInput) && parsedInput > 0 ? parsedInput : 0;

  const fetchSwapQuote = useCallback(async () => {
    if (tradeSide === 'dca') return null;
    if (!asset?.solana_mint || validInput <= 0) return null;
    setQuoteLoading(true);
    setSwapError(null);
    try {
      const order = await createSwapOrder({
        side: tradeSide,
        assetMint: asset.solana_mint,
        amountUi: validInput,
        taker: connected && publicKey ? publicKey.toBase58() : undefined,
      });
      setSwapQuote(order);
      return order;
    } catch (err) {
      setSwapQuote(null);
      setSwapError(err instanceof Error ? err.message : 'Unable to fetch live Jupiter quote.');
      return null;
    } finally {
      setQuoteLoading(false);
    }
  }, [asset?.solana_mint, validInput, tradeSide, connected, publicKey]);

  useEffect(() => {
    if (!reviewOpen || swapTxSignature || tradeSide === 'dca') return;
    void fetchSwapQuote();
  }, [reviewOpen, connected, publicKey, fetchSwapQuote, swapTxSignature, tradeSide]);

  if (isLoading) {
    return (
      <div className="p-5 sm:p-8 space-y-6">
        <div className="h-7 w-44 ravee-skeleton" />
        <div className="h-14 w-64 ravee-skeleton" />
        <div className="h-[340px] w-full ravee-skeleton" />
      </div>
    );
  }

  if (isError || !asset) {
    return (
      <div className="px-6 py-20">
        <HardwareEmptyState
          variant="search"
          title="Asset not found"
          description="This market may have moved to another ticker or is no longer tracked."
          action={
            <Link
              href="/"
              className="te-btn-orange inline-flex items-center gap-2 px-5 py-3 text-[14px] font-bold"
            >
              <ArrowLeft className="w-4 h-4" /> Back to markets
            </Link>
          }
        />
      </div>
    );
  }

  const clean = getCleanAssetDisplay(asset);
  const watched = isWatched(asset.coingecko_id);
  const catMeta = CATEGORY_META[asset.category];

  const estShares =
    (tradeSide === 'buy' || tradeSide === 'dca') &&
    validInput > 0 &&
    asset.price_usd &&
    asset.price_usd > 0
      ? validInput / asset.price_usd
      : tradeSide === 'sell'
        ? validInput
        : 0;

  const estUsdc =
    tradeSide === 'sell' && validInput > 0 && asset.price_usd && asset.price_usd > 0
      ? validInput * asset.price_usd
      : tradeSide === 'buy' || tradeSide === 'dca'
        ? validInput
        : 0;

  const activeDcaFreq = DCA_FREQUENCIES[dcaFrequencyIdx] ?? DCA_FREQUENCIES[2];
  const dcaPerOrderUsdc = dcaOrderCount > 0 ? validInput / dcaOrderCount : 0;
  const dcaBelowMin = tradeSide === 'dca' && validInput > 0 && validInput < MIN_DCA_USDC;

  const jupiterUrl =
    tradeSide === 'dca'
      ? `https://jup.ag/recurring/USDC-${encodeURIComponent(asset.solana_mint)}`
      : tradeSide === 'buy'
        ? `https://jup.ag/swap/USDC-${encodeURIComponent(asset.solana_mint)}`
        : `https://jup.ag/swap/${encodeURIComponent(asset.solana_mint)}-USDC`;

  const solscanUrl = `https://solscan.io/token/${encodeURIComponent(asset.solana_mint)}`;
  const geckoTerminalUrl = asset.top_pool_address
    ? `https://www.geckoterminal.com/solana/pools/${encodeURIComponent(asset.top_pool_address)}`
    : `https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(asset.solana_mint)}`;

  const isThinPool = (asset.dex_liquidity_usd ?? 0) < 25_000;

  const handleCopyMint = async () => {
    try {
      await navigator.clipboard.writeText(asset.solana_mint);
      setCopiedMint(true);
      setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    const text = `${clean.displayName} (${clean.displaySymbol}) is ${formatPrice(asset.price_usd)} (${formatPercent(asset.price_change_24h)} today) on Solana. View on Ravee: ${url}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore
    }
  };

  const switchSide = (next: TradeSide) => {
    setTradeSide(next);
    setAmountInput(next === 'sell' ? '5' : next === 'dca' ? '400' : '250');
    setSwapQuote(null);
    setSwapTxSignature(null);
    setSwapError(null);
  };

  const openOrderReview = () => {
    if (validInput <= 0 || dcaBelowMin) return;
    setMobileTradeOpen(false);
    setSwapTxSignature(null);
    setSwapError(null);
    setSwapQuote(null);
    setReviewOpen(true);
  };

  const handleExecuteSwap = async () => {
    if (!connected || !publicKey || !signTransaction) {
      openWalletModal();
      return;
    }
    if (!asset?.solana_mint || validInput <= 0) return;

    setSwapExecuting(true);
    setSwapError(null);
    try {
      if (tradeSide === 'dca') {
        const dcaOrder = await createDcaOrder({
          user: publicKey.toBase58(),
          assetMint: asset.solana_mint,
          totalUsdcUi: validInput,
          numberOfOrders: dcaOrderCount,
          intervalSeconds: activeDcaFreq.seconds,
        });

        if (!dcaOrder.transaction || !dcaOrder.requestId) {
          setSwapError(
            dcaOrder.error ?? 'Insufficient USDC balance or Jupiter Recurring unavailable.'
          );
          return;
        }

        const tx = VersionedTransaction.deserialize(base64ToBytes(dcaOrder.transaction));
        const signedTx = await signTransaction(tx);
        const signedBase64 = bytesToBase64(signedTx.serialize());

        const execRes = await executeDcaOrder({
          signedTransaction: signedBase64,
          requestId: dcaOrder.requestId,
        });

        if (!execRes.signature) {
          setSwapError(execRes.error ?? 'DCA order failed to land on Solana.');
          return;
        }

        setSwapTxSignature(execRes.signature);
        return;
      }

      const freshOrder = await createSwapOrder({
        side: tradeSide,
        assetMint: asset.solana_mint,
        amountUi: validInput,
        taker: publicKey.toBase58(),
      });
      setSwapQuote(freshOrder);

      if (!freshOrder.transaction || !freshOrder.requestId) {
        setSwapError(
          `Insufficient ${tradeSide === 'buy' ? 'USDC' : clean.rawSymbol} balance in your wallet or route unavailable.`
        );
        return;
      }

      const tx = VersionedTransaction.deserialize(base64ToBytes(freshOrder.transaction));
      const signedTx = await signTransaction(tx);
      const signedBase64 = bytesToBase64(signedTx.serialize());

      const execRes = await executeSwapOrder({
        signedTransaction: signedBase64,
        requestId: freshOrder.requestId,
        lastValidBlockHeight: freshOrder.lastValidBlockHeight,
      });

      if (!execRes.signature) {
        setSwapError(execRes.error ?? 'Transaction failed to land on Solana.');
        return;
      }

      setSwapTxSignature(execRes.signature);
    } catch (err) {
      setSwapError(err instanceof Error ? err.message : 'Transaction cancelled or failed.');
    } finally {
      setSwapExecuting(false);
    }
  };

  const renderTradeTicket = () => (
    <div>
      {/* Segmented Buy / Sell / DCA Control */}
      <div className="px-5 py-4 bg-[#0B0C0E] border-b border-white/[0.11] flex items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Order mode"
          className="inline-flex border border-white/[0.18] divide-x divide-white/[0.18]"
        >
          <button
            type="button"
            onClick={() => switchSide('buy')}
            className={`px-3.5 py-1.5 text-[13px] font-bold cursor-pointer transition-colors ${
              tradeSide === 'buy'
                ? 'bg-[#FF4F00] text-[#060607]'
                : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
            }`}
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => switchSide('sell')}
            className={`px-3.5 py-1.5 text-[13px] font-bold cursor-pointer transition-colors ${
              tradeSide === 'sell'
                ? 'bg-[#F5F2EB] text-[#060607]'
                : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
            }`}
          >
            Sell
          </button>
          <button
            type="button"
            onClick={() => switchSide('dca')}
            className={`px-3.5 py-1.5 text-[13px] font-bold cursor-pointer transition-colors ${
              tradeSide === 'dca'
                ? 'bg-[#00DC82] text-[#060607]'
                : 'bg-[#08090B] text-[#A1A7B3] hover:text-[#F5F5F7]'
            }`}
          >
            DCA
          </button>
        </div>

        <span className="text-[12px] text-[#A1A7B3] truncate">
          via <span className="text-[#F5F5F7] font-semibold">{clean.providerShort}</span>
        </span>
      </div>

      <div className="p-5 sm:p-6">
        {(tradeSide === 'buy' || tradeSide === 'dca') && cheaperPeer && (
          <button
            type="button"
            onClick={() => handleSelectVariant(cheaperPeer.peer.coingecko_id)}
            className="w-full mb-4 px-3.5 py-2.5 border border-[#FF4F00] bg-[#FF4F00]/10 hover:bg-[#FF4F00] text-[#F5F5F7] hover:text-[#060607] flex items-center justify-between text-[13px] font-semibold transition-colors group cursor-pointer"
          >
            <span>
              {getCleanAssetDisplay(cheaperPeer.peer).providerShort} is quoted{' '}
              {cheaperPeer.savePct.toFixed(2)}% lower
            </span>
            <span className="inline-flex items-center gap-1 text-[#FF4F00] group-hover:text-[#060607]">
              Switch <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </button>
        )}

        {/* Recessed Hardware Order Input */}
        <div className="te-dashed-slot p-4 mb-3">
          <div className="flex items-center justify-between text-[12.5px] text-[#7C8391] mb-1.5">
            <label htmlFor="order-amount-input">
              {tradeSide === 'dca'
                ? 'Total deposit (USDC)'
                : tradeSide === 'buy'
                  ? 'Pay amount (USDC)'
                  : `Sell amount (${clean.displaySymbol})`}
            </label>
            <span className="tabular-nums text-[#A1A7B3]">
              {formatPrice(asset.price_usd)} / share
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {(tradeSide === 'buy' || tradeSide === 'dca') && (
              <span className="font-pixel text-[26px] text-[#7C8391]">$</span>
            )}
            <input
              id="order-amount-input"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                setAmountInput(cleaned);
              }}
              placeholder="0"
              className="w-full bg-transparent font-pixel text-[32px] font-bold text-[#F5F5F7] focus:outline-none"
            />
            {tradeSide === 'sell' && (
              <span className="text-[13px] font-semibold text-[#7C8391] uppercase">
                {clean.displaySymbol}
              </span>
            )}
          </div>

          {/* Quick Preset Amounts */}
          <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex items-center gap-1.5 flex-wrap">
            {(tradeSide === 'dca'
              ? DCA_PRESETS
              : tradeSide === 'buy'
                ? BUY_PRESETS
                : SELL_PRESETS
            ).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmountInput(preset)}
                className={`px-2.5 py-1 text-[12px] font-semibold tabular-nums border transition-colors cursor-pointer ${
                  amountInput === preset
                    ? 'bg-[#F5F2EB] text-[#060607] border-[#F5F2EB]'
                    : 'bg-[#0B0C0E] text-[#A1A7B3] border-white/[0.14] hover:border-white/35 hover:text-[#F5F5F7]'
                }`}
              >
                {tradeSide === 'sell' ? `${preset} ${clean.displaySymbol}` : `$${preset}`}
              </button>
            ))}
          </div>
        </div>

        {/* DCA Schedule Controls */}
        {tradeSide === 'dca' && (
          <div className="mb-3 p-3.5 bg-[#08090B] border border-white/[0.11] space-y-3">
            <div>
              <div className="text-[11.5px] text-[#7C8391] mb-1.5">Frequency</div>
              <div className="grid grid-cols-4 border border-white/[0.14] divide-x divide-white/[0.14]">
                {DCA_FREQUENCIES.map((freq, idx) => (
                  <button
                    key={freq.id}
                    type="button"
                    onClick={() => setDcaFrequencyIdx(idx)}
                    className={`py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                      dcaFrequencyIdx === idx
                        ? 'bg-[#F5F2EB] text-[#060607]'
                        : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {freq.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11.5px] text-[#7C8391] mb-1.5">
                <span>Number of orders</span>
                <span className="tabular-nums text-[#F5F5F7] font-semibold">
                  {dcaOrderCount} × {activeDcaFreq.label.toLowerCase()}
                </span>
              </div>
              <div className="grid grid-cols-5 border border-white/[0.14] divide-x divide-white/[0.14]">
                {DCA_ORDER_COUNTS.map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setDcaOrderCount(cnt)}
                    className={`py-1.5 text-[12px] font-semibold tabular-nums cursor-pointer transition-colors ${
                      dcaOrderCount === cnt
                        ? 'bg-[#00DC82] text-[#060607]'
                        : 'bg-[#0B0C0E] text-[#A1A7B3] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Order Summary Readout */}
        <div className="p-3.5 bg-[#08090B] border border-white/[0.11] space-y-2 text-[12.5px] mb-4 tabular-nums">
          {tradeSide === 'dca' ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[#7C8391]">Buy per order</span>
                <span className="text-[#F5F5F7] font-semibold">
                  ${dcaPerOrderUsdc.toFixed(2)} USDC / {activeDcaFreq.unit}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#7C8391]">Est. total shares</span>
                <span className="text-[#F5F5F7] font-semibold">
                  {estShares > 0 ? estShares.toFixed(estShares >= 1 ? 4 : 6) : '0'} {clean.rawSymbol}
                </span>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-[#7C8391]">
                {tradeSide === 'buy' ? 'Est. receive' : 'Est. proceeds'}
              </span>
              <span className="text-[#F5F5F7] font-semibold">
                {tradeSide === 'buy'
                  ? `${estShares > 0 ? estShares.toFixed(estShares >= 1 ? 4 : 6) : '0'} ${clean.rawSymbol}`
                  : formatPrice(estUsdc)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-[#7C8391]">Solana pool depth</span>
            <LiquidityMeter liquidityUsd={asset.dex_liquidity_usd} showTier />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[#7C8391]">Ravee platform fee</span>
            <span className="text-[#00DC82] font-semibold">$0.00 (0%)</span>
          </div>
        </div>

        {dcaBelowMin && (
          <div className="mb-4 px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 flex items-start gap-2.5 text-[12.5px] text-[#FF453A]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Jupiter Recurring requires a minimum total deposit of ${MIN_DCA_USDC} USDC.
            </span>
          </div>
        )}

        {isThinPool && (
          <div className="mb-4 px-3.5 py-2.5 border border-[#F5B800]/40 bg-[#F5B800]/10 flex items-start gap-2.5 text-[12.5px] text-[#F5B800]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Thin Solana DEX depth ({formatCompactUsd(asset.dex_liquidity_usd)}). Larger orders may experience higher price impact.
            </span>
          </div>
        )}

        {/* Primary Action: Opens Trustworthy Review Receipt */}
        <button
          type="button"
          disabled={validInput <= 0 || dcaBelowMin}
          onClick={openOrderReview}
          className="te-btn-orange w-full min-h-[46px] py-3.5 px-5 text-[14.5px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span>
            {validInput > 0
              ? tradeSide === 'dca'
                ? `Review DCA · $${validInput.toLocaleString('en-US')} (${dcaOrderCount}×)`
                : tradeSide === 'buy'
                  ? `Review Buy · $${validInput.toLocaleString('en-US')}`
                  : `Review Sell · ${validInput} ${clean.displaySymbol}`
              : 'Enter an amount to continue'}
          </span>
          <ArrowUpRight className="w-4 h-4" />
        </button>

        <p className="mt-3 text-center text-[12px] text-[#7C8391] leading-relaxed">
          {tradeSide === 'dca'
            ? 'Automated on-chain recurring buys via Jupiter Recurring. Cancel anytime in Portfolio.'
            : 'Routes via Jupiter on Solana. Final execution depends on live on-chain quote, slippage, and network fee.'}
        </p>

        {bestKaminoMatch && (
          <Link
            href={`/leverage?asset=${encodeURIComponent(clean.displaySymbol)}`}
            className="mt-4 px-3.5 py-2.5 bg-[#08090B] border border-white/[0.14] hover:border-[#FF4F00] flex items-center justify-between gap-2 text-[12.5px] transition-colors group"
          >
            <span className="inline-flex items-center gap-2 text-[#A1A7B3] group-hover:text-[#F5F5F7] min-w-0">
              <Zap className="w-3.5 h-3.5 text-[#FF4F00] shrink-0" />
              <span className="truncate">
                Up to <strong className="text-[#F5F5F7]">{bestKaminoMatch.maxLeverage.toFixed(1)}x</strong> on Kamino ·{' '}
                <strong className="text-[#00DC82]">
                  {(bestKaminoMatch.debtBorrowApy * 100).toFixed(2)}%
                </strong>{' '}
                {bestKaminoMatch.debtSymbol}
              </span>
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#FF4F00] shrink-0" />
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="w-full pb-20 lg:pb-0">
      {/* Top Breadcrumb Bar */}
      <div className="border-b border-white/[0.11] bg-[#0B0C0E] px-4 sm:px-8 h-[56px] flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 sm:gap-2 text-[13.5px] text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors min-w-0 shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Markets</span>
          <span className="hidden sm:inline text-white/25">/</span>
          <span className="hidden sm:inline text-[#FF4F00] font-semibold">{catMeta.label}</span>
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              openCopilot({
                activeAssetId: asset.coingecko_id,
                initialPrompt: `Analyze ${clean.displayName} (${asset.symbol.toUpperCase()}) on Solana — compare issuers, DEX liquidity, and active spreads.`,
              })
            }
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#FF4F00]" />
            <span className="hidden sm:inline">Ask Copilot</span>
          </button>

          <button
            type="button"
            onClick={() => toggleWatch(asset.coingecko_id)}
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold cursor-pointer"
          >
            <Star
              className={`w-3.5 h-3.5 ${
                watched ? 'fill-[#FF4F00] text-[#FF4F00]' : 'text-[#A1A7B3]'
              }`}
            />
            <span>{watched ? 'Watching' : 'Watch'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold cursor-pointer"
          >
            {copiedShare ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                <span className="text-[#00DC82]">Copied</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 text-[#A1A7B3]" />
                <span className="hidden sm:inline">Share</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 12-Column Architectural Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left Column */}
        <div className="lg:col-span-8 min-w-0 divide-y divide-white/[0.11]">
          {/* Price + Interactive Chart Cell */}
          <div className="p-5 sm:p-8 bg-[#060607]">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 mb-7">
              <div className="flex items-center gap-3.5 min-w-0">
                <AssetAvatar
                  src={asset.image_url}
                  symbol={clean.displaySymbol}
                  name={clean.displayName}
                  size={48}
                />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <h1 className="font-pixel text-[26px] sm:text-[32px] font-bold tracking-[-0.02em] leading-[1.1] text-[#F5F5F7]">
                      {clean.displayName}
                    </h1>
                    <span className="text-[15px] font-semibold text-[#7C8391] uppercase">
                      {clean.displaySymbol}
                    </span>
                  </div>
                  <p className="text-[13.5px] text-[#A1A7B3] mt-1">
                    {catMeta.label} · Token <span className="text-[#F5F5F7] font-medium">{clean.rawSymbol}</span> by{' '}
                    <span className="text-[#F5F5F7] font-medium">{clean.providerShort}</span> · Open 24/7
                  </p>
                </div>
              </div>

              <div className="sm:text-right tabular-nums shrink-0">
                <div className="font-pixel text-[40px] sm:text-[54px] font-bold tracking-[-0.03em] leading-none text-[#F5F5F7]">
                  {formatPrice(displayStats.price)}
                </div>
                <div className="mt-2.5 flex sm:justify-end items-center gap-2 text-[14.5px]">
                  <span
                    className={`font-semibold inline-flex items-center gap-1 ${
                      displayStats.isUp ? 'text-[#00DC82]' : 'text-[#FF453A]'
                    }`}
                  >
                    <span aria-hidden="true" className="text-[9px]">
                      {displayStats.isUp ? '▲' : '▼'}
                    </span>
                    {displayStats.deltaUsd !== null
                      ? `${displayStats.deltaUsd >= 0 ? '+' : '-'}${formatPrice(Math.abs(displayStats.deltaUsd))} (${formatPercent(displayStats.deltaPct)})`
                      : formatPercent(displayStats.deltaPct)}
                  </span>
                  <span className="text-[#7C8391]">{displayStats.timeLabel}</span>
                </div>
              </div>
            </div>

            <ScrubbablePriceChart
              prices={prices}
              loading={chartLoading}
              range={range}
              onRangeChange={(r) => {
                setRange(r);
                setScrubPoint(null);
              }}
              onScrub={setScrubPoint}
            />
          </div>

          {/* Key Numbers & Technicals */}
          <section>
            <div className="px-5 sm:px-8 py-4 te-panel-header flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-4 flex-wrap">
                <h2 className="font-pixel text-[15px] font-bold text-[#F5F5F7]">
                  Key numbers &amp; technicals
                </h2>
                {liveSignals && (
                  <div className="inline-flex items-center gap-2.5 pl-4 border-l border-white/[0.14]">
                    <span
                      className={`font-pixel text-[13px] font-bold ${
                        liveSignals.tone === 'bullish'
                          ? 'text-[#00DC82]'
                          : liveSignals.tone === 'bearish'
                            ? 'text-[#FF453A]'
                            : liveSignals.tone === 'oversold'
                              ? 'text-[#FF4F00]'
                              : 'text-[#F5F5F7]'
                      }`}
                    >
                      {liveSignals.verdict}
                    </span>
                    <div className="inline-flex items-center gap-[3px]" aria-hidden="true">
                      {Array.from({ length: 5 }).map((_, i) => {
                        const active = i < liveSignals.strength;
                        const barColor =
                          liveSignals.tone === 'bullish'
                            ? 'bg-[#00DC82]'
                            : liveSignals.tone === 'bearish'
                              ? 'bg-[#FF453A]'
                              : liveSignals.tone === 'oversold'
                                ? 'bg-[#FF4F00]'
                                : 'bg-[#F5F5F7]';
                        return (
                          <span
                            key={i}
                            className={`w-[3px] h-[11px] ${
                              active ? barColor : 'bg-white/[0.14]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {liveSignals && liveSignals.chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {liveSignals.chips.map((chip) => {
                    const toneClasses =
                      chip.tone === 'up'
                        ? 'border-[#00DC82]/35 bg-[#00DC82]/10 text-[#00DC82]'
                        : chip.tone === 'down'
                          ? 'border-[#FF453A]/35 bg-[#FF453A]/10 text-[#FF453A]'
                          : chip.tone === 'accent'
                            ? 'border-[#FF4F00]/45 bg-[#FF4F00]/10 text-[#FF4F00]'
                            : 'border-white/[0.16] text-[#A1A7B3]';

                    return (
                      <span
                        key={chip.label}
                        className={`px-2.5 py-0.5 border text-[12px] font-semibold ${toneClasses}`}
                      >
                        {chip.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Row 1 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-white/[0.11]">
              <div className="p-5 sm:px-8">
                <div className="text-[12.5px] text-[#7C8391] mb-2">
                  {technicals && technicals.days_available < 300
                    ? 'Period range'
                    : '52-week range'}
                </div>
                {technicalsLoading ? (
                  <div className="h-6 w-28 ravee-skeleton" />
                ) : technicals?.low_52w != null && technicals?.high_52w != null ? (
                  <div>
                    <div className="flex items-center justify-between text-[13px] tabular-nums text-[#F5F5F7] font-semibold mb-2">
                      <span>{formatPrice(technicals.low_52w)}</span>
                      <span>{formatPrice(technicals.high_52w)}</span>
                    </div>
                    <div className="relative h-[4px] w-full bg-white/[0.12]">
                      {technicals.range_52w_pct !== null && (
                        <>
                          <div
                            className="h-full bg-[#F5F2EB]"
                            style={{ width: `${technicals.range_52w_pct}%` }}
                          />
                          <span
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[6px] h-[12px] bg-[#FF4F00]"
                            style={{ left: `${technicals.range_52w_pct}%` }}
                          />
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-2">RSI (14)</div>
                {technicalsLoading ? (
                  <div className="h-6 w-20 ravee-skeleton" />
                ) : technicals?.rsi_14 != null ? (
                  <div>
                    <div className="flex items-baseline gap-2 tabular-nums mb-2">
                      <span className="text-[18px] font-semibold text-[#F5F5F7]">
                        {technicals.rsi_14.toFixed(1)}
                      </span>
                      {technicals.rsi_signal && (
                        <span
                          className={`text-[12px] font-semibold ${
                            technicals.rsi_signal === 'Oversold'
                              ? 'text-[#00DC82]'
                              : technicals.rsi_signal === 'Overbought'
                                ? 'text-[#FF4F00]'
                                : 'text-[#A1A7B3]'
                          }`}
                        >
                          {technicals.rsi_signal}
                        </span>
                      )}
                    </div>
                    <div className="relative h-[4px] w-full bg-white/[0.12]">
                      <div
                        className="absolute inset-y-0 left-[30%] right-[30%] bg-white/[0.18]"
                        aria-hidden="true"
                      />
                      <span
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[5px] h-[10px] bg-[#FF4F00]"
                        style={{ left: `${Math.min(100, Math.max(0, technicals.rsi_14))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-2">Trend</div>
                {technicalsLoading ? (
                  <div className="h-6 w-24 ravee-skeleton" />
                ) : technicals?.trend_label ? (
                  <div>
                    <div
                      className={`text-[15px] font-semibold ${
                        technicals.trend_positive ? 'text-[#00DC82]' : 'text-[#FF453A]'
                      }`}
                    >
                      {technicals.trend_label}
                    </div>
                    {(technicals.sma_200 ?? technicals.sma_50) != null && (
                      <div className="text-[12px] text-[#7C8391] tabular-nums mt-1">
                        MA {formatPrice(technicals.sma_200 ?? technicals.sma_50)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-2">Volatility (30D)</div>
                {technicalsLoading ? (
                  <div className="h-6 w-20 ravee-skeleton" />
                ) : technicals?.volatility_30d != null ? (
                  <div className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-[18px] font-semibold text-[#F5F5F7]">
                      {technicals.volatility_30d.toFixed(0)}%
                    </span>
                    {technicals.volatility_label && (
                      <span
                        className={`text-[12px] font-semibold ${
                          technicals.volatility_label === 'High'
                            ? 'text-[#FF4F00]'
                            : technicals.volatility_label === 'Low'
                              ? 'text-[#00DC82]'
                              : 'text-[#A1A7B3]'
                        }`}
                      >
                        {technicals.volatility_label}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-[15px] text-[#7C8391]">N/A</div>
                )}
              </div>
            </div>

            {/* Row 2 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-white/[0.11] divide-y sm:divide-y-0 divide-x divide-white/[0.11]">
              <div className="p-5 sm:px-8">
                <div className="text-[12.5px] text-[#7C8391] mb-1">
                  {technicals && technicals.days_available < 300
                    ? 'Period return'
                    : '1Y return'}
                </div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    technicals?.return_1y == null
                      ? 'text-[#7C8391]'
                      : technicals.return_1y >= 0
                        ? 'text-[#00DC82]'
                        : 'text-[#FF453A]'
                  }`}
                >
                  {technicalsLoading ? '…' : formatPercent(technicals?.return_1y)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-1">30D return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    technicals?.return_30d == null
                      ? 'text-[#7C8391]'
                      : technicals.return_30d >= 0
                        ? 'text-[#00DC82]'
                        : 'text-[#FF453A]'
                  }`}
                >
                  {technicalsLoading ? '…' : formatPercent(technicals?.return_30d)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-1">7D return</div>
                <div
                  className={`text-[15px] font-semibold tabular-nums ${
                    (asset.price_change_7d ?? 0) >= 0
                      ? 'text-[#00DC82]'
                      : 'text-[#FF453A]'
                  }`}
                >
                  {formatPercent(asset.price_change_7d)}
                </div>
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-[12.5px] text-[#7C8391] mb-1">24h volume</div>
                <div className="text-[15px] font-semibold tabular-nums text-[#F5F5F7]">
                  {formatCompactUsd(asset.volume_24h)}
                </div>
              </div>
            </div>
          </section>

          {/* Provider Comparison & Execution Quality */}
          {providerComparison.length > 0 && (
            <section>
              <div className="px-5 sm:px-8 py-4 te-panel-header flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-pixel text-[15px] font-bold text-[#F5F5F7]">
                    Compare issuers for {asset.underlying_ticker}
                  </h2>
                  <p className="text-[13px] text-[#A1A7B3] mt-0.5">
                    Ranked by Solana DEX execution score (liquidity depth, 24h DEX activity, and quote efficiency).
                  </p>
                </div>
              </div>

              <div className="divide-y divide-white/[0.08]">
                {providerComparison.map(
                  ({ item, isCurrent, isBestPrice, exec, diffPct }) => {
                    const itemClean = getCleanAssetDisplay(item);
                    return (
                      <button
                        key={item.coingecko_id}
                        type="button"
                        onClick={() => handleSelectVariant(item.coingecko_id)}
                        className={`relative w-full text-left block px-5 sm:px-8 py-4 transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#111317]'
                            : 'bg-[#060607] hover:bg-[#0B0C0E]'
                        }`}
                      >
                        {isCurrent && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-[3px] bg-[#FF4F00]"
                          />
                        )}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <AssetAvatar
                              src={item.image_url}
                              symbol={item.symbol}
                              name={item.name}
                              size={32}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[15px] font-semibold text-[#F5F5F7]">
                                  {itemClean.providerShort}
                                </span>
                                <span className="text-[12px] text-[#7C8391] uppercase font-medium">
                                  {item.symbol}
                                </span>
                                {exec?.verdict === 'preferred' && (
                                  <span className="px-1.5 py-0.5 bg-[#FF4F00]/15 border border-[#FF4F00]/40 text-[#FF4F00] text-[11px] font-semibold">
                                    Preferred execution
                                  </span>
                                )}
                                {isBestPrice && (
                                  <span className="px-1.5 py-0.5 bg-[#00DC82]/12 border border-[#00DC82]/35 text-[#00DC82] text-[11px] font-semibold">
                                    Lowest quote
                                  </span>
                                )}
                                {exec?.verdict === 'thin_liquidity' && (
                                  <span className="px-1.5 py-0.5 bg-[#F5B800]/12 border border-[#F5B800]/35 text-[#F5B800] text-[11px] font-semibold">
                                    Thin depth
                                  </span>
                                )}
                              </div>
                              {exec && (
                                <div className="flex items-center gap-2.5 mt-1 text-[12px] text-[#7C8391]">
                                  <span className="tabular-nums text-[#A1A7B3]">
                                    Score {exec.score}/100
                                  </span>
                                  <span>·</span>
                                  <span className="truncate">{exec.reason}</span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-5 tabular-nums">
                            <div className="sm:text-right">
                              <div className="text-[15px] font-semibold text-[#F5F5F7]">
                                {formatPrice(item.price_usd)}
                              </div>
                              <div className="text-[12.5px] text-[#A1A7B3]">
                                {isCurrent
                                  ? 'Selected'
                                  : diffPct < 0
                                    ? `${Math.abs(diffPct).toFixed(2)}% lower`
                                    : diffPct > 0
                                      ? `${diffPct.toFixed(2)}% higher`
                                      : 'Equal quote'}
                              </div>
                            </div>

                            <LiquidityMeter liquidityUsd={item.dex_liquidity_usd} showTier />
                          </div>
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </section>
          )}

          {/* On-Chain & Backing Verification */}
          <section className="px-5 sm:px-8 py-6 bg-[#08090B]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                On-chain &amp; backing details
              </h2>
              <span className="text-[12px] text-[#7C8391]">
                Token {clean.rawSymbol} · Issuer {asset.issuer}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-[13px] tabular-nums">
              <div className="p-3 bg-[#0B0C0E] border border-white/[0.1]">
                <div className="text-[12px] text-[#7C8391]">Token market cap</div>
                <div className="text-[#F5F5F7] font-semibold mt-0.5">
                  {formatCompactUsd(asset.market_cap)}
                </div>
              </div>
              <div className="p-3 bg-[#0B0C0E] border border-white/[0.1]">
                <div className="text-[12px] text-[#7C8391]">Solana DEX depth</div>
                <div className="text-[#F5F5F7] font-semibold mt-0.5">
                  {formatCompactUsd(asset.dex_liquidity_usd)}
                </div>
              </div>
              <div className="p-3 bg-[#0B0C0E] border border-white/[0.1]">
                <div className="text-[12px] text-[#7C8391]">Primary DEX venue</div>
                <div className="text-[#F5F5F7] font-semibold mt-0.5">
                  {formatDexName(asset.top_dex_name)}
                </div>
              </div>
              <div className="p-3 bg-[#0B0C0E] border border-white/[0.1]">
                <div className="text-[12px] text-[#7C8391]">Circulating supply</div>
                <div className="text-[#F5F5F7] font-semibold mt-0.5">
                  {formatNumber(asset.circulating_supply)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyMint()}
                className="te-dashed-slot inline-flex items-center gap-2 px-3 py-1.5 text-[12px] text-[#A1A7B3] hover:text-[#F5F5F7] cursor-pointer"
              >
                <span className="text-[#7C8391]">Mint:</span>
                <span className="tabular-nums font-medium">
                  {shortAddress(asset.solana_mint, 6)}
                </span>
                {copiedMint ? (
                  <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#7C8391]" />
                )}
              </button>

              <a
                href={solscanUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[#A1A7B3]"
              >
                Solscan explorer <ExternalLink className="w-3 h-3" />
              </a>

              <a
                href={geckoTerminalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[#A1A7B3]"
              >
                GeckoTerminal pool <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </section>
        </div>

        {/* Right Column: Desktop Trade Ticket, Prediction Markets & News */}
        <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/[0.11] bg-[#060607]">
          <div className="hidden lg:block border-b border-white/[0.11]">
            {renderTradeTicket()}
          </div>

          {/* Prediction Markets */}
          <div className="border-b border-white/[0.11]">
            <div className="px-5 sm:px-6 py-3.5 te-panel-header flex items-center justify-between">
              <h3 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                Prediction markets
              </h3>
              <span className="text-[12px] text-[#7C8391]">
                {predictions[0]?.match_type === 'macro' ? 'Macro' : 'Live'}
              </span>
            </div>

            {predictionsLoading ? (
              <div className="p-6 space-y-4">
                <div className="h-14 ravee-skeleton" />
                <div className="h-14 ravee-skeleton" />
              </div>
            ) : predictions.length === 0 ? (
              <div className="px-6 py-7 text-[13px] text-[#7C8391]">
                No active Solana prediction markets found for {clean.displayName}.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {predictions.map((pm) => (
                  <PredictionMarketCard key={pm.market_id} market={pm} />
                ))}
              </div>
            )}
          </div>

          {/* Latest News */}
          <div>
            <div className="px-5 sm:px-6 py-3.5 te-panel-header flex items-center justify-between">
              <h3 className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
                Latest news
              </h3>
              <span className="text-[12px] text-[#7C8391]">{clean.displaySymbol}</span>
            </div>

            {newsLoading ? (
              <div className="p-6 space-y-4">
                <div className="h-12 ravee-skeleton" />
                <div className="h-12 ravee-skeleton" />
              </div>
            ) : newsItems.length === 0 ? (
              <div className="px-6 py-7 text-[13px] text-[#7C8391]">
                No recent headlines found for {clean.displayName}.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {newsItems.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block px-5 sm:px-6 py-4 hover:bg-[#0B0C0E] transition-colors group"
                  >
                    <div className="text-[14px] font-medium text-[#F5F5F7] group-hover:text-[#FF4F00] leading-snug transition-colors mb-2 line-clamp-3">
                      {item.title}
                    </div>
                    <div className="flex items-center justify-between text-[12px] text-[#7C8391]">
                      <span className="truncate max-w-[180px]">{item.source}</span>
                      <span className="inline-flex items-center gap-1 shrink-0 tabular-nums group-hover:text-[#F5F5F7] transition-colors">
                        {formatRelativeTime(item.published_at)}
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Sticky Trade Bar above Bottom Nav */}
      <div
        style={{ bottom: 'calc(54px + env(safe-area-inset-bottom, 0px))' }}
        className="lg:hidden fixed inset-x-0 z-30 bg-[#0B0C0E]/96 backdrop-blur-md border-t border-white/[0.14] px-4 py-2.5 flex items-center justify-between gap-3"
      >
        <div className="min-w-0 tabular-nums">
          <div className="text-[12px] text-[#7C8391] truncate">
            {clean.displaySymbol} · {clean.providerShort}
          </div>
          <div className="flex items-center gap-2">
            <span className="font-pixel text-[17px] font-bold text-[#F5F5F7]">
              {formatPrice(asset.price_usd)}
            </span>
            <span
              className={`text-[12px] font-semibold ${
                (asset.price_change_24h ?? 0) >= 0
                  ? 'text-[#00DC82]'
                  : 'text-[#FF453A]'
              }`}
            >
              {formatPercent(asset.price_change_24h)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMobileTradeOpen(true)}
          className="te-btn-orange min-h-[42px] px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <span>Trade {clean.displaySymbol}</span>
          <ArrowUpRight className="w-4 h-4" />
        </button>
      </div>

      {/* Mobile Trade Sheet */}
      <ModalDialog
        open={mobileTradeOpen}
        onClose={() => setMobileTradeOpen(false)}
        ariaLabel={`Trade ${clean.displaySymbol}`}
        variant="sheet"
        maxWidthClass="max-w-[480px]"
      >
        <div className="w-full bg-[#060607] border border-white/[0.22] shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.11] bg-[#08090B]">
            <span className="font-pixel text-[14px] font-bold text-[#F5F5F7]">
              Trade {clean.displayName}
            </span>
            <button
              type="button"
              onClick={() => setMobileTradeOpen(false)}
              aria-label="Close trade sheet"
              className="p-1.5 text-[#A1A7B3] hover:text-[#F5F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {renderTradeTicket()}
        </div>
      </ModalDialog>

      {/* Order Review & Confirmation Modal */}
      <ModalDialog
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        ariaLabel="Review swap order"
        maxWidthClass="max-w-[460px]"
      >
        <div className="w-full bg-[#060607] border border-white/[0.22] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
          <div className="px-5 py-4 bg-[#FF4F00] text-[#060607] flex items-center justify-between">
            <h2 className="font-pixel text-[15px] font-bold">
              {swapTxSignature
                ? tradeSide === 'dca'
                  ? 'DCA Schedule Live on Solana'
                  : 'Swap Confirmed on Solana'
                : tradeSide === 'dca'
                  ? `Confirm DCA · ${clean.displaySymbol}`
                  : tradeSide === 'buy'
                    ? `Confirm Buy · ${clean.displaySymbol}`
                    : `Confirm Sell · ${clean.displaySymbol}`}
            </h2>
            <button
              type="button"
              onClick={() => setReviewOpen(false)}
              aria-label="Close order review"
              className="p-1 hover:bg-black/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            {swapTxSignature ? (
              <>
                <div className="p-4 bg-[#00DC82]/10 border border-[#00DC82]/35 flex items-start gap-3">
                  <Check className="w-5 h-5 text-[#00DC82] shrink-0 mt-0.5" />
                  <div className="text-[13.5px] text-[#F5F5F7] leading-relaxed">
                    {tradeSide === 'dca' ? (
                      <>
                        Your automated DCA ({dcaOrderCount}× ${dcaPerOrderUsdc.toFixed(2)}{' '}
                        {activeDcaFreq.label.toLowerCase()}) into{' '}
                        <span className="font-semibold">
                          {clean.displayName} ({clean.rawSymbol})
                        </span>{' '}
                        is now active on Solana via Jupiter Recurring.
                      </>
                    ) : (
                      <>
                        Your {tradeSide === 'buy' ? 'buy' : 'sell'} order for{' '}
                        <span className="font-semibold">
                          {clean.displayName} ({clean.rawSymbol})
                        </span>{' '}
                        landed on Solana via Jupiter.
                      </>
                    )}
                  </div>
                </div>

                <div className="p-3 bg-[#0B0C0E] border border-white/[0.12] flex items-center justify-between text-[12.5px] tabular-nums">
                  <span className="text-[#7C8391]">Signature</span>
                  <span className="text-[#F5F5F7] font-mono">
                    {shortAddress(swapTxSignature, 8)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <a
                    href={`https://solscan.io/tx/${swapTxSignature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="te-btn-outline flex-1 py-2.5 px-4 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <span>View Transaction on Solscan</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setReviewOpen(false)}
                    className="te-btn-white py-2.5 px-5 text-[13px] font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="p-4 bg-[#0B0C0E] border border-white/[0.12] divide-y divide-white/[0.08] text-[13.5px] tabular-nums">
                  <div className="pb-3 flex items-center justify-between">
                    <span className="text-[#7C8391]">Mode</span>
                    <span className="font-bold uppercase text-[#F5F5F7]">
                      {tradeSide === 'dca'
                        ? 'Recurring DCA (USDC → RWA)'
                        : tradeSide === 'buy'
                          ? 'Buy (USDC → RWA)'
                          : 'Sell (RWA → USDC)'}
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-[#7C8391]">Asset &amp; issuer</span>
                    <span className="font-semibold text-[#F5F5F7]">
                      {clean.rawSymbol} · {clean.providerShort}
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-[#7C8391]">
                      {tradeSide === 'dca'
                        ? 'Total deposit'
                        : tradeSide === 'buy'
                          ? 'Pay'
                          : 'Sell'}
                    </span>
                    <span className="font-semibold text-[#F5F5F7]">
                      {tradeSide === 'sell'
                        ? `${validInput} ${clean.rawSymbol}`
                        : `$${validInput.toLocaleString('en-US')} USDC`}
                    </span>
                  </div>
                  {tradeSide === 'dca' ? (
                    <>
                      <div className="py-3 flex items-center justify-between">
                        <span className="text-[#7C8391]">Schedule</span>
                        <span className="font-semibold text-[#00DC82]">
                          {dcaOrderCount} orders · {activeDcaFreq.label}
                        </span>
                      </div>
                      <div className="py-3 flex items-center justify-between">
                        <span className="text-[#7C8391]">Per cycle</span>
                        <span className="font-pixel text-[15px] font-bold text-[#FF4F00]">
                          ${dcaPerOrderUsdc.toFixed(2)} USDC / {activeDcaFreq.unit}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="py-3 flex items-center justify-between gap-2">
                      <span className="text-[#7C8391] inline-flex items-center gap-1.5">
                        <span>{swapQuote ? 'Live Jupiter quote' : 'Estimated output'}</span>
                        <button
                          type="button"
                          onClick={() => void fetchSwapQuote()}
                          disabled={quoteLoading}
                          title="Refresh live quote"
                          className="text-[#7C8391] hover:text-[#F5F5F7] cursor-pointer disabled:opacity-40"
                        >
                          <RefreshCw className={`w-3 h-3 ${quoteLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </span>
                      <span className="font-pixel text-[16px] font-bold text-[#FF4F00]">
                        {quoteLoading ? (
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-[#A1A7B3] font-sans">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Quoting...
                          </span>
                        ) : swapQuote && swapQuote.outAmountUi > 0 ? (
                          tradeSide === 'buy'
                            ? `${swapQuote.outAmountUi.toFixed(swapQuote.outAmountUi >= 1 ? 4 : 6)} ${clean.rawSymbol}`
                            : formatPrice(swapQuote.outAmountUi)
                        ) : tradeSide === 'buy' ? (
                          `${estShares.toFixed(estShares >= 1 ? 4 : 6)} ${clean.rawSymbol}`
                        ) : (
                          formatPrice(estUsdc)
                        )}
                      </span>
                    </div>
                  )}
                  {swapQuote && (
                    <div className="py-3 flex items-center justify-between text-[12.5px]">
                      <span className="text-[#7C8391]">Route &amp; impact</span>
                      <span className="text-[#A1A7B3]">
                        {swapQuote.routeLabels.length > 0
                          ? swapQuote.routeLabels.join(' → ')
                          : (swapQuote.router ?? 'Jupiter V2')}
                        {swapQuote.priceImpactPct !== null
                          ? ` · ${swapQuote.priceImpactPct.toFixed(2)}%`
                          : ''}
                        {swapQuote.gasless ? ' · Gasless' : ''}
                      </span>
                    </div>
                  )}
                  <div className="pt-3 flex items-center justify-between">
                    <span className="text-[#7C8391]">Solana mint</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyMint()}
                      className="inline-flex items-center gap-1.5 text-[#A1A7B3] hover:text-[#F5F5F7] cursor-pointer"
                    >
                      <span>{shortAddress(asset.solana_mint, 5)}</span>
                      {copiedMint ? (
                        <Check className="w-3.5 h-3.5 text-[#00DC82]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {swapError && (
                  <div className="px-3.5 py-2.5 border border-[#FF453A]/40 bg-[#FF453A]/10 text-[12.5px] text-[#FF453A]">
                    {swapError}
                  </div>
                )}

                {isThinPool && (
                  <div className="px-3.5 py-2.5 border border-[#F5B800]/40 bg-[#F5B800]/10 flex items-start gap-2 text-[12.5px] text-[#F5B800]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Pool liquidity is {formatCompactUsd(asset.dex_liquidity_usd)}. Verify price impact before signing.
                    </span>
                  </div>
                )}

                <div className="flex items-start gap-2 text-[12px] text-[#A1A7B3] leading-relaxed">
                  <ShieldCheck className="w-4 h-4 text-[#00DC82] shrink-0 mt-0.5" />
                  <span>
                    Ravee charges 0% fee. Non-custodial execution via Jupiter Swap V2 with managed Solana transaction landing.
                  </span>
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setReviewOpen(false)}
                    className="te-btn-outline px-4 py-3 text-[13.5px] font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={swapExecuting || quoteLoading}
                    onClick={() => void handleExecuteSwap()}
                    className="te-btn-orange flex-1 py-3 px-5 text-[14px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {swapExecuting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Signing &amp; Executing...</span>
                      </>
                    ) : !connected ? (
                      <span>{tradeSide === 'dca' ? 'Connect Wallet to DCA' : 'Connect Wallet to Swap'}</span>
                    ) : (
                      <span>{tradeSide === 'dca' ? 'Sign & Start DCA' : 'Sign & Execute Swap'}</span>
                    )}
                  </button>
                </div>

                <div className="text-center pt-0.5">
                  <a
                    href={jupiterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[12px] text-[#7C8391] hover:text-[#F5F5F7] transition-colors"
                  >
                    <span>Or open on jup.ag</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
