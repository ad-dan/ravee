import type { RwaAsset, RwaCategory } from './types.js';
import type { GroupedRwaAsset } from './display.js';

export type ExecutionVerdict = 'preferred' | 'liquid_alt' | 'thin_liquidity';
export type SpreadVerdict = 'actionable' | 'thin_liquidity' | 'normal';

export interface IssuerExecutionScore {
  coingecko_id: string;
  symbol: string;
  issuer: string;
  score: number;
  verdict: ExecutionVerdict;
  price_vs_median_pct: number | null;
  dex_liquidity_usd: number;
  dex_volume_24h: number;
  reason: string;
}

export interface SpreadAssessment {
  underlying_ticker: string;
  category: RwaCategory;
  cheaper: RwaAsset;
  pricier: RwaAsset;
  spread_pct: number;
  min_liquidity_usd: number;
  actionable: boolean;
  verdict: SpreadVerdict;
}

const THIN_LIQUIDITY_THRESHOLD_USD = 15_000;
const ACTIONABLE_LIQUIDITY_THRESHOLD_USD = 25_000;
const ACTIONABLE_SPREAD_THRESHOLD_PCT = 0.75;

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function logScale(value: number, minVal: number, maxVal: number, maxPoints: number): number {
  if (!Number.isFinite(value) || value <= minVal) return 0;
  const lo = Math.log10(minVal);
  const hi = Math.log10(maxVal);
  const v = Math.log10(value);
  return clamp(((v - lo) / (hi - lo)) * maxPoints, 0, maxPoints);
}

/**
 * Deterministic 0-100 execution quality scorer for Solana RWA issuers tracking
 * the same underlying asset. Combines Solana DEX liquidity depth, 24h DEX
 * trading activity, and price efficiency vs peer median.
 */
export function scoreGroupExecution(providers: RwaAsset[]): IssuerExecutionScore[] {
  if (providers.length === 0) return [];

  const validPrices = providers
    .map((p) => p.price_usd)
    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0);
  const medPrice = median(validPrices);

  const scored = providers.map((asset) => {
    const liq = Math.max(0, asset.dex_liquidity_usd ?? 0);
    const dexVol = Math.max(0, asset.dex_volume_24h ?? 0);

    // 55 pts max for Solana DEX liquidity ($1K -> 0, $10M+ -> 55)
    const liqPts = logScale(liq, 1_000, 10_000_000, 55);
    // 25 pts max for 24h DEX volume ($1K -> 0, $5M+ -> 25)
    const volPts = logScale(dexVol, 1_000, 5_000_000, 25);

    let priceVsMedPct: number | null = null;
    let pricePts = 12;
    if (medPrice && medPrice > 0 && asset.price_usd && asset.price_usd > 0) {
      priceVsMedPct = ((asset.price_usd - medPrice) / medPrice) * 100;
      // Cheaper than median boosts up to 20 pts; pricier drops toward 0 pts
      pricePts = clamp(12 - priceVsMedPct * 6, 0, 20);
    }

    const rawScore = Math.round(clamp(liqPts + volPts + pricePts, 0, 100));
    const isThin = liq < THIN_LIQUIDITY_THRESHOLD_USD;

    return {
      asset,
      liq,
      dexVol,
      priceVsMedPct:
        priceVsMedPct !== null ? Number(priceVsMedPct.toFixed(3)) : null,
      score: isThin ? Math.min(rawScore, 45) : rawScore,
      isThin,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  let assignedPreferred = false;
  return scored.map((entry) => {
    let verdict: ExecutionVerdict;
    if (entry.isThin) {
      verdict = 'thin_liquidity';
    } else if (!assignedPreferred) {
      verdict = 'preferred';
      assignedPreferred = true;
    } else {
      verdict = 'liquid_alt';
    }

    const parts: string[] = [];
    if (verdict === 'preferred') {
      parts.push('Best Solana liquidity/price balance');
    } else if (verdict === 'thin_liquidity') {
      parts.push('Thin Solana DEX liquidity (<$15K) — higher slippage risk');
    } else {
      parts.push('Liquid alternative');
    }

    if (entry.priceVsMedPct !== null && Math.abs(entry.priceVsMedPct) >= 0.1) {
      parts.push(
        entry.priceVsMedPct < 0
          ? `${Math.abs(entry.priceVsMedPct).toFixed(2)}% cheaper than peer median`
          : `${entry.priceVsMedPct.toFixed(2)}% above peer median`
      );
    }

    return {
      coingecko_id: entry.asset.coingecko_id,
      symbol: entry.asset.symbol,
      issuer: entry.asset.issuer,
      score: entry.score,
      verdict,
      price_vs_median_pct: entry.priceVsMedPct,
      dex_liquidity_usd: entry.liq,
      dex_volume_24h: entry.dexVol,
      reason: parts.join(' · '),
    };
  });
}

/**
 * Assesses the price spread between issuers in a grouped underlying asset,
 * classifying whether the gap is actionable on Solana DEXs or a thin-liquidity trap.
 */
export function assessGroupSpread(group: GroupedRwaAsset): SpreadAssessment | null {
  if (group.providers.length < 2) return null;

  const priced = group.providers.filter(
    (p) => typeof p.price_usd === 'number' && Number.isFinite(p.price_usd) && p.price_usd > 0
  );
  if (priced.length < 2) return null;

  const sortedByPrice = [...priced].sort(
    (a, b) => (a.price_usd as number) - (b.price_usd as number)
  );
  const cheaper = sortedByPrice[0];
  const pricier = sortedByPrice[sortedByPrice.length - 1];

  const low = cheaper.price_usd as number;
  const high = pricier.price_usd as number;
  const spreadPct = ((high - low) / low) * 100;

  const minLiq = Math.min(
    cheaper.dex_liquidity_usd ?? 0,
    pricier.dex_liquidity_usd ?? 0
  );

  let verdict: SpreadVerdict = 'normal';
  let actionable = false;
  if (spreadPct >= ACTIONABLE_SPREAD_THRESHOLD_PCT) {
    if (minLiq >= ACTIONABLE_LIQUIDITY_THRESHOLD_USD) {
      verdict = 'actionable';
      actionable = true;
    } else {
      verdict = 'thin_liquidity';
      actionable = false;
    }
  }

  return {
    underlying_ticker:
      group.primary.underlying_ticker?.toUpperCase() ?? group.primary.symbol.toUpperCase(),
    category: group.primary.category,
    cheaper,
    pricier,
    spread_pct: Number(spreadPct.toFixed(3)),
    min_liquidity_usd: minLiq,
    actionable,
    verdict,
  };
}
