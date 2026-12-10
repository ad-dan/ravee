import type { RwaAssetTechnicals } from '@ravee/shared';
import { SwrCache } from './cache.js';
import { fetchCoinMarketChart } from './coingecko.js';

const cache = new SwrCache<RwaAssetTechnicals>({
  freshTtlMs: 30 * 60_000,
  staleTtlMs: 24 * 60 * 60_000,
  maxEntries: 300,
});

export function getTechnicalsCacheStats() {
  return cache.stats();
}

function toDailyCloses(prices: [number, number][]): number[] {
  const byDay = new Map<string, number>();
  for (const [ts, price] of prices) {
    if (!Number.isFinite(ts) || !Number.isFinite(price) || price <= 0) continue;
    const dayKey = new Date(ts).toISOString().slice(0, 10);
    byDay.set(dayKey, price);
  }
  return Array.from(byDay.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, p]) => p);
}

function computeWilderRsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function computeSma(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return sum / period;
}

function computeAnnualizedVolatility(closes: number[], period = 30): number | null {
  if (closes.length < Math.min(period, 10) + 1) return null;
  const slice = closes.slice(-(Math.min(period, closes.length - 1) + 1));
  const returns: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i - 1] > 0 && slice[i] > 0) {
      returns.push(Math.log(slice[i] / slice[i - 1]));
    }
  }
  if (returns.length < 5) return null;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance =
    returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);
  // 252 trading days annualized
  return Number((Math.sqrt(variance) * Math.sqrt(252) * 100).toFixed(1));
}

export async function computeAssetTechnicals(
  coingeckoId: string
): Promise<RwaAssetTechnicals> {
  return cache.getOrFetch(coingeckoId, async () => {
    const now = Date.now();
    const chart = await fetchCoinMarketChart(coingeckoId, '365');
    const closes = toDailyCloses(chart.prices);
    const current = closes.length > 0 ? closes[closes.length - 1] : null;

    const rsi14 = computeWilderRsi(closes, 14);
    const rsiSignal: RwaAssetTechnicals['rsi_signal'] =
      rsi14 === null
        ? null
        : rsi14 <= 30
          ? 'Oversold'
          : rsi14 >= 70
            ? 'Overbought'
            : 'Neutral';

    const sma50 = computeSma(closes, 50);
    const sma200 = computeSma(closes, 200);

    let trendLabel: string | null = null;
    let trendPositive: boolean | null = null;
    if (current !== null) {
      if (sma200 !== null) {
        trendPositive = current >= sma200;
        trendLabel = trendPositive ? 'Above 200D MA' : 'Below 200D MA';
      } else if (sma50 !== null) {
        trendPositive = current >= sma50;
        trendLabel = trendPositive ? 'Above 50D MA' : 'Below 50D MA';
      } else if (closes.length >= 14) {
        const sma14 = computeSma(closes, 14)!;
        trendPositive = current >= sma14;
        trendLabel = trendPositive ? 'Above 14D MA' : 'Below 14D MA';
      }
    }

    const high52w = closes.length > 0 ? Math.max(...closes) : null;
    const low52w = closes.length > 0 ? Math.min(...closes) : null;
    const range52wPct =
      current !== null && high52w !== null && low52w !== null && high52w > low52w
        ? Math.max(0, Math.min(100, Math.round(((current - low52w) / (high52w - low52w)) * 100)))
        : null;

    const return30d =
      current !== null && closes.length >= 31 && closes[closes.length - 31] > 0
        ? Number(
            (((current - closes[closes.length - 31]) / closes[closes.length - 31]) * 100).toFixed(2)
          )
        : null;

    const return1y =
      current !== null && closes.length >= 2 && closes[0] > 0
        ? Number((((current - closes[0]) / closes[0]) * 100).toFixed(2))
        : null;

    const vol30d = computeAnnualizedVolatility(closes, 30);
    const volLabel: RwaAssetTechnicals['volatility_label'] =
      vol30d === null ? null : vol30d < 18 ? 'Low' : vol30d < 40 ? 'Moderate' : 'High';

    return {
      coingecko_id: coingeckoId,
      rsi_14: rsi14,
      rsi_signal: rsiSignal,
      sma_50: sma50 !== null ? Number(sma50.toFixed(4)) : null,
      sma_200: sma200 !== null ? Number(sma200.toFixed(4)) : null,
      trend_label: trendLabel,
      trend_positive: trendPositive,
      high_52w: high52w,
      low_52w: low52w,
      range_52w_pct: range52wPct,
      return_30d: return30d,
      return_1y: return1y,
      volatility_30d: vol30d,
      volatility_label: volLabel,
      days_available: closes.length,
      computed_at: new Date(now).toISOString(),
    };
  });
}
