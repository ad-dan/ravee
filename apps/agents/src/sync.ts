import {
  inferIssuerAndUnderlying,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import {
  fetchOnchainSolanaTokens,
  fetchRwaMarketsByCategory,
  fetchSolanaMintMap,
  type CoinMarketEntry,
} from './coingecko.js';
import { mapWithConcurrency } from './cache.js';
import { setAssetsSnapshot } from './store.js';
import { supabase } from './supabase.js';

export const RWA_COINGECKO_CATEGORIES = [
  'xstocks-ecosystem',
  'ondo-tokenized-assets',
  'remora-markets-tokenized-rstocks',
  'tokenized-stock',
  'tokenized-exchange-traded-funds-etfs',
  'tokenized-treasuries',
  'tokenized-commodities',
  'tokenized-gold',
] as const;

const KNOWN_ETF_UNDERLYINGS = new Set([
  'SPY',
  'QQQ',
  'IVV',
  'VOO',
  'VTI',
  'GLD',
  'SLV',
  'TLT',
  'IWM',
  'DIA',
  'AGG',
  'SGOV',
  'SHV',
  'BIL',
  'IEFA',
  'EEM',
  'ARKK',
  'TQQQ',
  'SQQQ',
  'SOXL',
  'XLK',
  'XLF',
  'XLE',
  'VNQ',
  'HYG',
  'LQD',
  'IEF',
  'SHY',
  'TIP',
  'EFA',
  'VEA',
  'VWO',
  'BND',
  'IBIT',
  'FBTC',
  'IAU',
  'USO',
  'SCHD',
  'JEPI',
  'JEPQ',
]);

export interface SyncResult {
  synced: number;
  categories_fetched: number;
  enriched_onchain: number;
  duration_ms: number;
  synced_at: string;
  by_category: Record<RwaCategory, number>;
}

function assignPrimaryCategory(
  categories: string[],
  symbol: string,
  name: string,
  underlyingTicker: string | null
): RwaCategory {
  const sym = symbol.toUpperCase();
  const lowerName = name.toLowerCase();

  if (
    categories.includes('tokenized-gold') ||
    categories.includes('tokenized-commodities') ||
    sym === 'PAXG' ||
    sym === 'XAUT' ||
    sym === 'XAUT0' ||
    sym === 'XAUM' ||
    sym === 'VNXAU' ||
    sym === 'DGLD'
  ) {
    return 'commodities';
  }

  if (categories.includes('tokenized-treasuries')) {
    return 'treasuries';
  }

  if (
    categories.includes('tokenized-exchange-traded-funds-etfs') ||
    /\betf\b/i.test(lowerName) ||
    (underlyingTicker !== null && KNOWN_ETF_UNDERLYINGS.has(underlyingTicker.toUpperCase()))
  ) {
    return 'etfs';
  }

  return 'stocks';
}

function toFiniteOrNull(val: number | null | undefined): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

let syncInFlight: Promise<SyncResult> | null = null;

export function syncRwaAssets(forceRefreshMintMap = false): Promise<SyncResult> {
  if (syncInFlight) {
    return syncInFlight;
  }

  syncInFlight = runSync(forceRefreshMintMap).finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

async function runSync(forceRefreshMintMap: boolean): Promise<SyncResult> {
  const startedAt = Date.now();
  const syncedAt = new Date(startedAt).toISOString();

  console.log('[sync] Starting Solana RWA sync from CoinGecko Pro...');

  const mintMap = await fetchSolanaMintMap(forceRefreshMintMap);
  console.log(`[sync] Loaded ${mintMap.size} Solana SPL mint mappings`);

  // Fetch all RWA categories with bounded concurrency (fast on Pro, gentle on rate limits)
  const merged = new Map<
    string,
    { coin: CoinMarketEntry; categories: Set<string> }
  >();
  let categoriesFetched = 0;

  const categoryResults = await mapWithConcurrency(
    RWA_COINGECKO_CATEGORIES,
    4,
    async (cat) => {
      try {
        const markets = await fetchRwaMarketsByCategory(cat);
        return { cat, markets };
      } catch (err) {
        console.warn(
          `[sync] Failed to fetch category "${cat}":`,
          err instanceof Error ? err.message : err
        );
        return null;
      }
    }
  );

  for (const entry of categoryResults) {
    if (!entry) continue;
    categoriesFetched += 1;
    for (const coin of entry.markets) {
      if (!mintMap.has(coin.id)) continue;

      const existing = merged.get(coin.id);
      if (existing) {
        existing.categories.add(entry.cat);
        // Prefer entry that has market_cap / sparkline populated
        if (
          (existing.coin.market_cap ?? 0) === 0 &&
          (coin.market_cap ?? 0) > 0
        ) {
          existing.coin = coin;
        }
      } else {
        merged.set(coin.id, {
          coin,
          categories: new Set([entry.cat]),
        });
      }
    }
  }

  console.log(
    `[sync] Matched ${merged.size} unique Solana RWA assets across ${categoriesFetched} categories`
  );

  // Batch-enrich Solana mints via CoinGecko Onchain (GeckoTerminal)
  const mints = Array.from(merged.keys())
    .map((id) => mintMap.get(id))
    .filter((m): m is string => Boolean(m));

  const onchainMap = await fetchOnchainSolanaTokens(mints);
  console.log(
    `[sync] Enriched ${onchainMap.size}/${mints.length} Solana mints with onchain DEX metrics`
  );

  const byCategory: Record<RwaCategory, number> = {
    stocks: 0,
    etfs: 0,
    treasuries: 0,
    commodities: 0,
  };

  const rows: RwaAsset[] = [];

  for (const [id, { coin, categories: catSet }] of merged.entries()) {
    const solanaMint = mintMap.get(id);
    if (!solanaMint) continue;

    const categories = Array.from(catSet).sort();
    const { issuer, underlying_ticker } = inferIssuerAndUnderlying(
      coin.symbol,
      coin.name,
      categories
    );
    const category = assignPrimaryCategory(
      categories,
      coin.symbol,
      coin.name,
      underlying_ticker
    );

    byCategory[category] += 1;

    const onchain = onchainMap.get(solanaMint);
    const sparklineRaw = coin.sparkline_in_7d?.price ?? [];
    const sparkline = sparklineRaw.filter(
      (n): n is number => typeof n === 'number' && Number.isFinite(n)
    );

    rows.push({
      coingecko_id: id,
      symbol: coin.symbol.toUpperCase(),
      name: coin.name,
      solana_mint: solanaMint,
      category,
      issuer,
      underlying_ticker,
      image_url: coin.image ?? null,
      price_usd: toFiniteOrNull(coin.current_price),
      price_change_1h: toFiniteOrNull(
        coin.price_change_percentage_1h_in_currency
      ),
      price_change_24h: toFiniteOrNull(
        coin.price_change_percentage_24h_in_currency ??
          coin.price_change_percentage_24h
      ),
      price_change_7d: toFiniteOrNull(
        coin.price_change_percentage_7d_in_currency
      ),
      market_cap: toFiniteOrNull(coin.market_cap),
      volume_24h: toFiniteOrNull(coin.total_volume),
      circulating_supply: toFiniteOrNull(coin.circulating_supply),
      dex_liquidity_usd: onchain?.dex_liquidity_usd ?? null,
      dex_volume_24h: onchain?.dex_volume_24h ?? null,
      top_pool_address: onchain?.top_pool_address ?? null,
      top_dex_name: onchain?.top_dex_name ?? null,
      sparkline_7d: sparkline,
      categories,
      last_synced_at: syncedAt,
    });
  }

  // Upsert into public.ravee_assets in chunks of 100
  const chunkSize = 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await supabase
      .from('ravee_assets')
      .upsert(chunk, { onConflict: 'coingecko_id' });

    if (error) {
      throw new Error(
        `Supabase upsert failed at chunk ${i / chunkSize + 1}: ${error.message}`
      );
    }
  }

  // Refresh in-memory snapshot immediately so API & Copilot read from RAM
  if (rows.length > 0) {
    setAssetsSnapshot(rows);
  }

  const durationMs = Date.now() - startedAt;
  const result: SyncResult = {
    synced: rows.length,
    categories_fetched: categoriesFetched,
    enriched_onchain: onchainMap.size,
    duration_ms: durationMs,
    synced_at: syncedAt,
    by_category: byCategory,
  };

  console.log(
    `[sync] Completed in ${durationMs}ms — synced ${rows.length} assets`,
    byCategory
  );

  return result;
}
