import { env } from './env.js';
import { mapWithConcurrency, SwrCache } from './cache.js';

export interface CoinListEntry {
  id: string;
  symbol: string;
  name: string;
  platforms?: Record<string, string | null>;
}

export interface CoinMarketEntry {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
  current_price: number | null;
  market_cap: number | null;
  total_volume: number | null;
  circulating_supply: number | null;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_24h_in_currency?: number | null;
  price_change_percentage_24h?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  sparkline_in_7d?: {
    price?: number[];
  } | null;
}

export interface OnchainTokenMetrics {
  dex_liquidity_usd: number | null;
  dex_volume_24h: number | null;
  top_pool_address: string | null;
  top_dex_name: string | null;
}

export interface MarketChartData {
  coingecko_id: string;
  days: string;
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
  cached_at: string;
}

interface OnchainMultiResponse {
  data?: Array<{
    id: string;
    type: string;
    attributes?: {
      address?: string;
      total_reserve_in_usd?: string | number | null;
      volume_usd?: {
        h24?: string | number | null;
      };
    };
    relationships?: {
      top_pools?: {
        data?: Array<{ id: string; type: string }>;
      };
    };
  }>;
  included?: Array<{
    id: string;
    type: string;
    attributes?: {
      address?: string;
      name?: string;
      reserve_in_usd?: string | number | null;
      volume_usd?: {
        h24?: string | number | null;
      };
    };
    relationships?: {
      dex?: {
        data?: { id: string; type: string } | null;
      };
    };
  }>;
}

const SOLANA_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

let coinsListCache: { expiresAt: number; map: Map<string, string> } | null =
  null;

const chartCache = new SwrCache<MarketChartData>({
  freshTtlMs: env.CHART_CACHE_TTL_MS,
  staleTtlMs: 4 * 60 * 60_000, // serve stale up to 4h while refreshing in background
  maxEntries: 600,
});

export function getChartCacheStats() {
  return chartCache.stats();
}

function getChartTtls(days: string): { freshTtlMs: number; staleTtlMs: number } {
  if (days === '180' || days === '365' || days === 'max') {
    return { freshTtlMs: 60 * 60_000, staleTtlMs: 24 * 60 * 60_000 };
  }
  if (days === '14' || days === '30' || days === '90') {
    return { freshTtlMs: 15 * 60_000, staleTtlMs: 12 * 60 * 60_000 };
  }
  return { freshTtlMs: env.CHART_CACHE_TTL_MS, staleTtlMs: 4 * 60 * 60_000 };
}

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cgFetch<T>(path: string, attempts = 3): Promise<T> {
  const base = env.COINGECKO_BASE_URL.replace(/\/+$/, '');
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          accept: 'application/json',
          'x-cg-pro-api-key': env.COINGECKO_API_KEY,
        },
        signal: AbortSignal.timeout(12_000),
      });

      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after') ?? '0');
        const waitMs =
          retryAfter > 0 ? retryAfter * 1000 : Math.min(1000 * 2 ** attempt, 8000);
        const bodyText = await res.text().catch(() => '');
        lastError = new Error(
          `CoinGecko HTTP ${res.status} on ${path}: ${bodyText.slice(0, 200)}`
        );
        if (attempt < attempts) {
          await sleep(waitMs);
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(
          `CoinGecko HTTP ${res.status} on ${path}: ${bodyText.slice(0, 300)}`
        );
      }

      return (await res.json()) as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < attempts) {
        await sleep(500 * attempt);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error(`CoinGecko request failed for ${path}`);
}

export async function fetchSolanaMintMap(
  forceRefresh = false
): Promise<Map<string, string>> {
  const now = Date.now();
  if (!forceRefresh && coinsListCache && coinsListCache.expiresAt > now) {
    return coinsListCache.map;
  }

  const coins = await cgFetch<CoinListEntry[]>(
    '/coins/list?include_platform=true'
  );
  const map = new Map<string, string>();

  for (const coin of coins) {
    const rawMint = coin.platforms?.solana;
    if (typeof rawMint === 'string') {
      const mint = rawMint.trim();
      if (SOLANA_MINT_REGEX.test(mint)) {
        map.set(coin.id, mint);
      }
    }
  }

  coinsListCache = {
    expiresAt: now + env.COINS_LIST_CACHE_TTL_MS,
    map,
  };

  return map;
}

export async function fetchRwaMarketsByCategory(
  categoryId: string
): Promise<CoinMarketEntry[]> {
  const all: CoinMarketEntry[] = [];
  const perPage = 250;
  const maxPages = 3;

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      vs_currency: 'usd',
      category: categoryId,
      order: 'market_cap_desc',
      per_page: String(perPage),
      page: String(page),
      sparkline: 'true',
      price_change_percentage: '1h,24h,7d',
    });

    const batch = await cgFetch<CoinMarketEntry[]>(
      `/coins/markets?${params.toString()}`
    );

    if (!Array.isArray(batch) || batch.length === 0) {
      break;
    }

    all.push(...batch);

    if (batch.length < perPage) {
      break;
    }
  }

  return all;
}

export async function fetchOnchainSolanaTokens(
  mints: string[]
): Promise<Map<string, OnchainTokenMetrics>> {
  const uniqueMints = Array.from(new Set(mints.filter(Boolean)));
  const result = new Map<string, OnchainTokenMetrics>();
  const batchSize = 30;
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueMints.length; i += batchSize) {
    chunks.push(uniqueMints.slice(i, i + batchSize));
  }

  const payloads = await mapWithConcurrency(chunks, 4, async (chunk, idx) => {
    const encoded = chunk.map((m) => encodeURIComponent(m)).join(',');
    try {
      return await cgFetch<OnchainMultiResponse>(
        `/onchain/networks/solana/tokens/multi/${encoded}?include=top_pools`
      );
    } catch (err) {
      console.warn(
        `[coingecko] Onchain multi batch ${idx + 1} failed:`,
        err instanceof Error ? err.message : err
      );
      return null;
    }
  });

  for (const payload of payloads) {
    if (!payload) continue;

    const poolMap = new Map<
      string,
      {
        address: string | null;
        reserveUsd: number | null;
        volume24h: number | null;
        dexName: string | null;
      }
    >();

    for (const item of payload.included ?? []) {
      if (item.type !== 'pool') continue;
      poolMap.set(item.id, {
        address: item.attributes?.address ?? null,
        reserveUsd: parseFiniteNumber(item.attributes?.reserve_in_usd),
        volume24h: parseFiniteNumber(item.attributes?.volume_usd?.h24),
        dexName: item.relationships?.dex?.data?.id ?? null,
      });
    }

    for (const token of payload.data ?? []) {
      const address = token.attributes?.address;
      if (!address) continue;

      const topPoolId = token.relationships?.top_pools?.data?.[0]?.id ?? null;
      const topPool = topPoolId ? poolMap.get(topPoolId) : undefined;

      const totalReserve = parseFiniteNumber(
        token.attributes?.total_reserve_in_usd
      );
      const tokenVol24h = parseFiniteNumber(token.attributes?.volume_usd?.h24);

      const dexLiquidity =
        totalReserve !== null && totalReserve > 0
          ? totalReserve
          : topPool?.reserveUsd ?? totalReserve;

      const dexVolume =
        tokenVol24h !== null && tokenVol24h > 0
          ? tokenVol24h
          : topPool?.volume24h ?? tokenVol24h;

      result.set(address, {
        dex_liquidity_usd: dexLiquidity,
        dex_volume_24h: dexVolume,
        top_pool_address: topPool?.address ?? null,
        top_dex_name: topPool?.dexName ?? null,
      });
    }
  }

  return result;
}

export async function fetchCoinMarketChart(
  coingeckoId: string,
  days: string
): Promise<MarketChartData> {
  const cacheKey = `${coingeckoId}:${days}`;
  const ttls = getChartTtls(days);

  return chartCache.getOrFetch(
    cacheKey,
    async () => {
      const now = Date.now();
      const params = new URLSearchParams({
        vs_currency: 'usd',
        days,
      });

      const raw = await cgFetch<{
        prices?: [number, number][];
        market_caps?: [number, number][];
        total_volumes?: [number, number][];
      }>(`/coins/${encodeURIComponent(coingeckoId)}/market_chart?${params.toString()}`);

      return {
        coingecko_id: coingeckoId,
        days,
        prices: Array.isArray(raw.prices) ? raw.prices : [],
        market_caps: Array.isArray(raw.market_caps) ? raw.market_caps : [],
        total_volumes: Array.isArray(raw.total_volumes) ? raw.total_volumes : [],
        cached_at: new Date(now).toISOString(),
      };
    },
    {
      ...ttls,
      shouldCache: (data) => data.prices.length > 0,
    }
  );
}
