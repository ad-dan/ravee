import {
  getCleanAssetDisplay,
  type RwaAsset,
  type RwaPredictionMarket,
} from '@ravee/shared';
import { env } from './env.js';
import { SwrCache } from './cache.js';

const JUP_PREDICTION_BASE = 'https://api.jup.ag/prediction/v1';

function jupHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: 'application/json',
    ...(env.JUPITER_API_KEY ? { 'x-api-key': env.JUPITER_API_KEY } : {}),
    ...extra,
  };
}
const FRESH_TTL_MS = 15 * 60_000;
const STALE_TTL_MS = 12 * 60 * 60_000;

interface JupEventSummary {
  eventId: string;
  isActive?: boolean;
  category?: string;
  volumeUsd?: string | number;
  metadata?: {
    slug?: string;
    title?: string;
  };
  markets?: JupMarket[];
}

interface JupMarket {
  marketId: string;
  status?: string;
  title?: string;
  pricing?: {
    buyYesPriceUsd?: number;
    sellYesPriceUsd?: number;
    buyNoPriceUsd?: number;
    sellNoPriceUsd?: number;
    volume?: number;
  };
}

const assetPredictionsCache = new SwrCache<RwaPredictionMarket[]>({
  freshTtlMs: FRESH_TTL_MS,
  staleTtlMs: STALE_TTL_MS,
  maxEntries: 300,
});

const queryPredictionsCache = new SwrCache<RwaPredictionMarket[]>({
  freshTtlMs: FRESH_TTL_MS,
  staleTtlMs: STALE_TTL_MS,
  maxEntries: 300,
});

export function getPredictionsCacheStats() {
  return {
    by_asset: assetPredictionsCache.stats(),
    by_query: queryPredictionsCache.stats(),
  };
}

async function jupFetch<T>(path: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${JUP_PREDICTION_BASE}${path}`, {
      signal: controller.signal,
      headers: jupHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseMicroUsd(val: string | number | undefined): number {
  if (val === undefined || val === null) return 0;
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n / 1_000_000;
}

function extractBestMarket(event: JupEventSummary): {
  marketId: string;
  outcomeLabel: string | null;
  yesPct: number;
  noPct: number;
} | null {
  const markets = (event.markets ?? []).filter(
    (m) =>
      m.status === 'open' &&
      m.pricing &&
      typeof m.pricing.buyYesPriceUsd === 'number' &&
      m.pricing.buyYesPriceUsd > 0 &&
      m.pricing.buyYesPriceUsd < 1_000_000
  );

  if (markets.length === 0) return null;

  // Pick the highest-probability (most likely active) open market outcome
  const sorted = [...markets].sort(
    (a, b) => (b.pricing?.buyYesPriceUsd ?? 0) - (a.pricing?.buyYesPriceUsd ?? 0)
  );
  const top = sorted[0];
  const rawYes = top.pricing?.buyYesPriceUsd ?? 500_000;
  const yesPct = Math.max(1, Math.min(99, Math.round(rawYes / 10_000)));
  const noPct = 100 - yesPct;

  const eventTitle = (event.metadata?.title ?? '').trim();
  const marketTitle = (top.title ?? '').trim();
  const outcomeLabel =
    markets.length > 1 && marketTitle && marketTitle.toLowerCase() !== eventTitle.toLowerCase()
      ? marketTitle
      : null;

  return {
    marketId: top.marketId,
    outcomeLabel,
    yesPct,
    noPct,
  };
}

async function searchAndHydrate(
  query: string,
  matchType: 'direct' | 'macro',
  limit = 3
): Promise<RwaPredictionMarket[]> {
  const queryKey = `${matchType}:${query.trim().toLowerCase()}:${limit}`;
  return queryPredictionsCache.getOrFetch(queryKey, async () => {
    const res = await jupFetch<{ data?: JupEventSummary[] }>(
      `/events/search?query=${encodeURIComponent(query)}&limit=8`
    );
    const candidates = (res?.data ?? [])
      .filter((e) => e.isActive !== false && e.eventId && e.metadata?.title)
      .sort((a, b) => parseMicroUsd(b.volumeUsd) - parseMicroUsd(a.volumeUsd))
      .slice(0, 5);

    if (candidates.length === 0) return [];

    const hydrated = await Promise.all(
      candidates.map((ev) =>
        jupFetch<JupEventSummary>(`/events/${encodeURIComponent(ev.eventId)}?includeMarkets=true`)
      )
    );

    const items: RwaPredictionMarket[] = [];
    for (const ev of hydrated) {
      if (!ev || !ev.metadata?.title) continue;
      const best = extractBestMarket(ev);
      if (!best) continue;

      items.push({
        event_id: ev.eventId,
        market_id: best.marketId,
        title: ev.metadata.title,
        outcome_label: best.outcomeLabel,
        yes_pct: best.yesPct,
        no_pct: best.noPct,
        volume_usd: parseMicroUsd(ev.volumeUsd),
        venue: 'Jupiter',
        url: `https://jup.ag/prediction/${encodeURIComponent(ev.eventId)}`,
        match_type: matchType,
      });

      if (items.length >= limit) break;
    }

    return items;
  });
}

function getMacroFallbackQuery(asset: RwaAsset): string {
  if (asset.category === 'treasuries') return 'Fed';
  if (asset.category === 'commodities') return 'Gold';
  if (asset.category === 'etfs') return 'S&P 500';
  return 'Fed';
}

export async function fetchRelatedPredictions(
  asset: RwaAsset
): Promise<RwaPredictionMarket[]> {
  const clean = getCleanAssetDisplay(asset);
  // Key by canonical underlying/category so multi-issuer variants (e.g. NVDAX & NVDAON) share cache
  const cacheKey =
    asset.category === 'treasuries'
      ? 'cat:treasuries'
      : `sym:${(asset.underlying_ticker ?? clean.displaySymbol ?? asset.coingecko_id).toUpperCase()}`;

  return assetPredictionsCache.getOrFetch(cacheKey, async () => {
    let items: RwaPredictionMarket[] = [];

    // 1. Direct Solana-native Jupiter Prediction search by clean asset name
    if (asset.category !== 'treasuries') {
      const primaryQuery =
        clean.displayName.length >= 3 ? clean.displayName : clean.displaySymbol;
      items = await searchAndHydrate(primaryQuery, 'direct', 3);

      // Try underlying ticker if name yielded nothing
      if (
        items.length === 0 &&
        clean.displaySymbol.length >= 3 &&
        clean.displaySymbol !== primaryQuery.toUpperCase()
      ) {
        items = await searchAndHydrate(clean.displaySymbol, 'direct', 3);
      }
    }

    // 2. Macro fallback on Jupiter Prediction if no direct stock market exists
    if (items.length === 0) {
      const macroQuery = getMacroFallbackQuery(asset);
      items = await searchAndHydrate(macroQuery, 'macro', 3);
    }

    return items;
  });
}

const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export interface CreatePredictionOrderInput {
  ownerPubkey: string;
  marketId: string;
  isYes: boolean;
  amountUsd: number;
}

export interface CreatePredictionOrderResult {
  transaction: string | null;
  order: {
    contracts: string | null;
    costUsd: number | null;
    payoutUsd: number | null;
  };
  error?: string;
}

export async function createPredictionOrder(
  input: CreatePredictionOrderInput
): Promise<CreatePredictionOrderResult> {
  const depositMicro = Math.max(1_000_000, Math.round(input.amountUsd * 1_000_000));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${JUP_PREDICTION_BASE}/orders`, {
      method: 'POST',
      signal: controller.signal,
      headers: jupHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        isBuy: true,
        isYes: input.isYes,
        marketId: input.marketId,
        ownerPubkey: input.ownerPubkey,
        depositAmount: String(depositMicro),
        depositMint: SOLANA_USDC_MINT,
      }),
    });

    const json = (await res.json()) as {
      transaction?: string | null;
      message?: string;
      error?: string;
      order?: {
        contractsDecimal?: string | null;
        orderCostUsd?: string | number | null;
        payoutUsd?: string | number | null;
      };
    };

    if (!res.ok) {
      return {
        transaction: null,
        order: { contracts: null, costUsd: null, payoutUsd: null },
        error: json.message ?? json.error ?? `Jupiter returned HTTP ${res.status}`,
      };
    }

    return {
      transaction: json.transaction ?? null,
      order: {
        contracts: json.order?.contractsDecimal ?? null,
        costUsd:
          json.order?.orderCostUsd != null
            ? parseMicroUsd(json.order.orderCostUsd)
            : null,
        payoutUsd:
          json.order?.payoutUsd != null ? parseMicroUsd(json.order.payoutUsd) : null,
      },
    };
  } catch (err) {
    return {
      transaction: null,
      order: { contracts: null, costUsd: null, payoutUsd: null },
      error: err instanceof Error ? err.message : 'Failed to build prediction order',
    };
  } finally {
    clearTimeout(timer);
  }
}
