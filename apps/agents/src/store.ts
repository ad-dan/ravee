import type {
  PulseKind,
  PulseSeverity,
  RwaAsset,
  RwaCategory,
  RwaMarketOverview,
  RwaPulseItem,
} from '@ravee/shared';
import { supabase } from './supabase.js';

export interface AssetsSnapshot {
  assets: RwaAsset[];
  overview: RwaMarketOverview;
  byId: Map<string, RwaAsset>;
  byMint: Map<string, RwaAsset>;
  byTicker: Map<string, RwaAsset[]>;
  bySymbol: Map<string, RwaAsset[]>;
  loadedAt: number;
}

const ASSETS_FRESH_MS = 5 * 60_000;
const PULSE_FRESH_MS = 60_000;

let assetsSnapshot: AssetsSnapshot | null = null;
let assetsLoadInFlight: Promise<AssetsSnapshot> | null = null;

let pulseCache: { items: RwaPulseItem[]; loadedAt: number } | null = null;
let pulseLoadInFlight: Promise<RwaPulseItem[]> | null = null;

export function rankProvider(a: RwaAsset): number {
  const hasPrice = a.price_usd !== null && a.price_usd > 0 ? 1 : 0;
  return hasPrice * 1e15 + (a.dex_liquidity_usd ?? 0) * 100 + (a.market_cap ?? 0);
}

function buildOverview(rows: RwaAsset[]): RwaMarketOverview {
  const byCategory: RwaMarketOverview['by_category'] = {
    stocks: { count: 0, market_cap: 0, volume_24h: 0, avg_change_24h: 0 },
    etfs: { count: 0, market_cap: 0, volume_24h: 0, avg_change_24h: 0 },
    treasuries: { count: 0, market_cap: 0, volume_24h: 0, avg_change_24h: 0 },
    commodities: { count: 0, market_cap: 0, volume_24h: 0, avg_change_24h: 0 },
  };

  const changeSums: Record<RwaCategory, { sum: number; n: number }> = {
    stocks: { sum: 0, n: 0 },
    etfs: { sum: 0, n: 0 },
    treasuries: { sum: 0, n: 0 },
    commodities: { sum: 0, n: 0 },
  };

  let totalMarketCap = 0;
  let totalVolume24h = 0;
  let totalDexLiquidity = 0;
  let latestSyncedAt: string | null = null;

  for (const row of rows) {
    const mc = row.market_cap ?? 0;
    const vol = row.volume_24h ?? 0;
    const liq = row.dex_liquidity_usd ?? 0;

    totalMarketCap += mc;
    totalVolume24h += vol;
    totalDexLiquidity += liq;

    if (!latestSyncedAt || row.last_synced_at > latestSyncedAt) {
      latestSyncedAt = row.last_synced_at;
    }

    const bucket = byCategory[row.category];
    if (bucket) {
      bucket.count += 1;
      bucket.market_cap += mc;
      bucket.volume_24h += vol;

      if (typeof row.price_change_24h === 'number' && Number.isFinite(row.price_change_24h)) {
        changeSums[row.category].sum += row.price_change_24h;
        changeSums[row.category].n += 1;
      }
    }
  }

  for (const cat of Object.keys(byCategory) as RwaCategory[]) {
    const { sum, n } = changeSums[cat];
    byCategory[cat].avg_change_24h = n > 0 ? Number((sum / n).toFixed(4)) : 0;
  }

  return {
    total_assets: rows.length,
    total_market_cap: totalMarketCap,
    total_volume_24h: totalVolume24h,
    total_dex_liquidity: totalDexLiquidity,
    by_category: byCategory,
    last_synced_at: latestSyncedAt,
  };
}

function buildSnapshot(rows: RwaAsset[]): AssetsSnapshot {
  const byId = new Map<string, RwaAsset>();
  const byMint = new Map<string, RwaAsset>();
  const byTicker = new Map<string, RwaAsset[]>();
  const bySymbol = new Map<string, RwaAsset[]>();

  for (const row of rows) {
    byId.set(row.coingecko_id, row);
    if (row.solana_mint) {
      byMint.set(row.solana_mint, row);
    }
    if (row.underlying_ticker) {
      const tk = row.underlying_ticker.toUpperCase();
      const list = byTicker.get(tk) ?? [];
      list.push(row);
      byTicker.set(tk, list);
    }
    if (row.symbol) {
      const sym = row.symbol.toUpperCase();
      const list = bySymbol.get(sym) ?? [];
      list.push(row);
      bySymbol.set(sym, list);
    }
  }

  for (const list of byTicker.values()) {
    list.sort((a, b) => rankProvider(b) - rankProvider(a));
  }
  for (const list of bySymbol.values()) {
    list.sort((a, b) => rankProvider(b) - rankProvider(a));
  }

  return {
    assets: rows,
    overview: buildOverview(rows),
    byId,
    byMint,
    byTicker,
    bySymbol,
    loadedAt: Date.now(),
  };
}

export function setAssetsSnapshot(rows: RwaAsset[]): AssetsSnapshot {
  assetsSnapshot = buildSnapshot(rows);
  return assetsSnapshot;
}

async function loadAssetsFromSupabase(): Promise<AssetsSnapshot> {
  if (assetsLoadInFlight) return assetsLoadInFlight;

  assetsLoadInFlight = (async () => {
    const { data, error } = await supabase.from('ravee_assets').select('*');
    if (error) {
      throw new Error(`Failed loading ravee_assets: ${error.message}`);
    }
    const snap = buildSnapshot((data ?? []) as RwaAsset[]);
    assetsSnapshot = snap;
    return snap;
  })().finally(() => {
    assetsLoadInFlight = null;
  });

  return assetsLoadInFlight;
}

/**
 * Returns the in-memory assets snapshot. Serves immediately if present
 * (triggering a background reload if older than ASSETS_FRESH_MS).
 */
export async function getAssetsSnapshot(forceReload = false): Promise<AssetsSnapshot> {
  if (!forceReload && assetsSnapshot) {
    if (Date.now() - assetsSnapshot.loadedAt > ASSETS_FRESH_MS && !assetsLoadInFlight) {
      void loadAssetsFromSupabase().catch(() => {});
    }
    return assetsSnapshot;
  }
  return loadAssetsFromSupabase();
}

export function resolveAssetFromSnapshot(
  snap: AssetsSnapshot,
  rawId: string
): RwaAsset | null {
  const id = rawId.trim();
  if (!id) return null;

  const byId = snap.byId.get(id);
  if (byId) return byId;

  const byMint = snap.byMint.get(id);
  if (byMint) return byMint;

  const upper = id.toUpperCase();
  const byTicker = snap.byTicker.get(upper);
  if (byTicker && byTicker.length > 0) return byTicker[0];

  const bySymbol = snap.bySymbol.get(upper);
  if (bySymbol && bySymbol.length > 0) return bySymbol[0];

  return null;
}

export async function resolveAssetFast(rawId: string): Promise<RwaAsset | null> {
  const snap = await getAssetsSnapshot();
  return resolveAssetFromSnapshot(snap, rawId);
}

export function getAssetPeersFromSnapshot(
  snap: AssetsSnapshot,
  asset: RwaAsset
): RwaAsset[] {
  if (
    !asset.underlying_ticker ||
    asset.underlying_ticker.toUpperCase() === 'UST' ||
    asset.category === 'treasuries'
  ) {
    return [];
  }

  const anchorPrice = asset.price_usd;
  const candidates = snap.byTicker.get(asset.underlying_ticker.toUpperCase()) ?? [];

  return candidates
    .filter((p) => {
      if (p.coingecko_id === asset.coingecko_id) return false;
      if (!anchorPrice || anchorPrice <= 0 || !p.price_usd || p.price_usd <= 0) {
        return true;
      }
      return Math.abs(p.price_usd - anchorPrice) / anchorPrice <= 0.15;
    })
    .sort((a, b) => (b.dex_liquidity_usd ?? -1) - (a.dex_liquidity_usd ?? -1));
}

export function queryAssetsFromSnapshot(
  snap: AssetsSnapshot,
  params: {
    category?: RwaCategory | 'all';
    search?: string;
    sortCol: keyof RwaAsset;
    ascending: boolean;
    limit: number;
  }
): RwaAsset[] {
  let list = snap.assets;

  if (params.category && params.category !== 'all') {
    list = list.filter((a) => a.category === params.category);
  }

  if (params.search) {
    const q = params.search.toLowerCase();
    list = list.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.issuer.toLowerCase().includes(q) ||
        (a.underlying_ticker?.toLowerCase().includes(q) ?? false) ||
        a.solana_mint.toLowerCase().includes(q)
    );
  }

  const col = params.sortCol;
  const dir = params.ascending ? 1 : -1;

  const sorted = [...list].sort((a, b) => {
    const va = a[col];
    const vb = b[col];
    const aNull = va === null || va === undefined;
    const bNull = vb === null || vb === undefined;
    if (aNull && bNull) return 0;
    if (aNull) return 1; // nulls last
    if (bNull) return -1;
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * dir;
    }
    return String(va).localeCompare(String(vb)) * dir;
  });

  return sorted.slice(0, params.limit);
}

async function loadPulseFromSupabase(): Promise<RwaPulseItem[]> {
  if (pulseLoadInFlight) return pulseLoadInFlight;

  pulseLoadInFlight = (async () => {
    const { data, error } = await supabase
      .from('ravee_pulse_items')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150);

    if (error) {
      throw new Error(`Failed loading ravee_pulse_items: ${error.message}`);
    }
    const items = (data ?? []) as RwaPulseItem[];
    pulseCache = { items, loadedAt: Date.now() };
    return items;
  })().finally(() => {
    pulseLoadInFlight = null;
  });

  return pulseLoadInFlight;
}

export async function getPulseItemsFast(params?: {
  kind?: PulseKind | 'all';
  severity?: PulseSeverity | 'all';
  limit?: number;
}): Promise<RwaPulseItem[]> {
  let items: RwaPulseItem[];
  if (pulseCache) {
    if (Date.now() - pulseCache.loadedAt > PULSE_FRESH_MS && !pulseLoadInFlight) {
      void loadPulseFromSupabase().catch(() => {});
    }
    items = pulseCache.items;
  } else {
    items = await loadPulseFromSupabase();
  }

  let filtered = items;
  if (params?.kind && params.kind !== 'all') {
    filtered = filtered.filter((i) => i.kind === params.kind);
  }
  if (params?.severity && params.severity !== 'all') {
    filtered = filtered.filter((i) => i.severity === params.severity);
  }
  return filtered.slice(0, params?.limit ?? 50);
}

export function invalidatePulseCache(): void {
  if (pulseCache) {
    pulseCache.loadedAt = 0;
  }
  void loadPulseFromSupabase().catch(() => {});
}

export function getStoreStats() {
  return {
    assets_loaded: assetsSnapshot?.assets.length ?? 0,
    assets_age_ms: assetsSnapshot ? Date.now() - assetsSnapshot.loadedAt : null,
    pulse_loaded: pulseCache?.items.length ?? 0,
    pulse_age_ms: pulseCache ? Date.now() - pulseCache.loadedAt : null,
  };
}
