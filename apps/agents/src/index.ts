import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type {
  RwaAsset,
  RwaCategory,
  RwaMarketOverview,
} from '@ravee/shared';
import { env } from './env.js';
import { fetchCoinMarketChart } from './coingecko.js';
import { supabase } from './supabase.js';
import { syncRwaAssets, type SyncResult } from './sync.js';

const app = new Hono();

app.use(
  '*',
  cors({
    origin: env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  })
);

let lastSyncResult: SyncResult | null = null;
let lastSyncError: string | null = null;

const VALID_CATEGORIES = new Set<RwaCategory>([
  'stocks',
  'etfs',
  'treasuries',
  'commodities',
]);

const SORT_COLUMNS = new Set([
  'market_cap',
  'volume_24h',
  'dex_liquidity_usd',
  'dex_volume_24h',
  'price_usd',
  'price_change_1h',
  'price_change_24h',
  'price_change_7d',
  'name',
  'symbol',
]);

const ALLOWED_CHART_DAYS = new Set(['1', '7', '14', '30', '90', '180', '365', 'max']);

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'ravee-agents',
    timestamp: new Date().toISOString(),
    sync_interval_ms: env.SYNC_INTERVAL_MS,
    last_sync: lastSyncResult,
    last_sync_error: lastSyncError,
  });
});

app.get('/api/overview', async (c) => {
  const { data, error } = await supabase
    .from('ravee_assets')
    .select(
      'category, market_cap, volume_24h, dex_liquidity_usd, price_change_24h, last_synced_at'
    );

  if (error) {
    return c.json({ error: error.message }, 500);
  }

  const rows = (data ?? []) as Array<{
    category: RwaCategory;
    market_cap: number | null;
    volume_24h: number | null;
    dex_liquidity_usd: number | null;
    price_change_24h: number | null;
    last_synced_at: string;
  }>;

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

  const overview: RwaMarketOverview = {
    total_assets: rows.length,
    total_market_cap: totalMarketCap,
    total_volume_24h: totalVolume24h,
    total_dex_liquidity: totalDexLiquidity,
    by_category: byCategory,
    last_synced_at: latestSyncedAt,
  };

  return c.json(overview);
});

app.get('/api/assets', async (c) => {
  const categoryParam = c.req.query('category')?.toLowerCase();
  const searchParam = c.req.query('search')?.trim();
  const sortParam = c.req.query('sort') ?? 'market_cap';
  const orderParam = c.req.query('order')?.toLowerCase() === 'asc' ? 'asc' : 'desc';
  const limitRaw = Number(c.req.query('limit') ?? '250');
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.trunc(limitRaw), 1), 500)
    : 250;

  const sortCol = SORT_COLUMNS.has(sortParam) ? sortParam : 'market_cap';

  let query = supabase.from('ravee_assets').select('*');

  if (categoryParam && categoryParam !== 'all') {
    if (!VALID_CATEGORIES.has(categoryParam as RwaCategory)) {
      return c.json(
        {
          error: `Invalid category "${categoryParam}". Expected one of: all, stocks, etfs, treasuries, commodities`,
        },
        400
      );
    }
    query = query.eq('category', categoryParam);
  }

  if (searchParam) {
    // Strip characters that could break PostgREST `.or(...)` filter syntax
    const safe = searchParam.replace(/[(),.%*]/g, '').trim();
    if (safe.length > 0) {
      query = query.or(
        `symbol.ilike.%${safe}%,name.ilike.%${safe}%,issuer.ilike.%${safe}%,underlying_ticker.ilike.%${safe}%,solana_mint.ilike.%${safe}%`
      );
    }
  }

  query = query
    .order(sortCol, { ascending: orderParam === 'asc', nullsFirst: false })
    .limit(limit);

  const { data, error } = await query;

  if (error) {
    return c.json({ error: error.message }, 500);
  }

  const assets = (data ?? []) as RwaAsset[];
  return c.json({
    assets,
    total: assets.length,
  });
});

app.get('/api/assets/:id', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  let { data: asset, error } = await supabase
    .from('ravee_assets')
    .select('*')
    .eq('coingecko_id', id)
    .maybeSingle();

  if (error) {
    return c.json({ error: error.message }, 500);
  }

  // Fallback lookup by Solana mint address
  if (!asset) {
    const byMint = await supabase
      .from('ravee_assets')
      .select('*')
      .eq('solana_mint', id)
      .maybeSingle();
    if (byMint.error) {
      return c.json({ error: byMint.error.message }, 500);
    }
    asset = byMint.data;
  }

  if (!asset) {
    return c.json({ error: `Asset "${id}" not found` }, 404);
  }

  const typedAsset = asset as RwaAsset;
  let peers: RwaAsset[] = [];

  if (typedAsset.underlying_ticker) {
    const { data: peerRows, error: peerError } = await supabase
      .from('ravee_assets')
      .select('*')
      .eq('underlying_ticker', typedAsset.underlying_ticker)
      .neq('coingecko_id', typedAsset.coingecko_id)
      .order('market_cap', { ascending: false, nullsFirst: false });

    if (!peerError && peerRows) {
      peers = peerRows as RwaAsset[];
    }
  }

  return c.json({
    asset: typedAsset,
    peers,
  });
});

app.get('/api/assets/:id/chart', async (c) => {
  const id = c.req.param('id').trim();
  const days = c.req.query('days')?.trim() ?? '7';

  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  if (!ALLOWED_CHART_DAYS.has(days)) {
    return c.json(
      {
        error: `Invalid days "${days}". Allowed values: ${Array.from(ALLOWED_CHART_DAYS).join(', ')}`,
      },
      400
    );
  }

  try {
    const chart = await fetchCoinMarketChart(id, days);
    return c.json(chart);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes('HTTP 404') ? 404 : 502;
    return c.json({ error: message }, status);
  }
});

app.post('/api/sync', async (c) => {
  const force = c.req.query('force') === 'true';
  try {
    const result = await syncRwaAssets(force);
    lastSyncResult = result;
    lastSyncError = null;
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastSyncError = message;
    return c.json({ error: message }, 500);
  }
});

async function runScheduledSync() {
  try {
    const result = await syncRwaAssets(false);
    lastSyncResult = result;
    lastSyncError = null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastSyncError = message;
    console.error('[scheduler] Sync failed:', message);
  }
}

const server = serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    console.log(
      `[ravee-agents] Listening on http://localhost:${info.port} (sync every ${Math.round(env.SYNC_INTERVAL_MS / 1000)}s)`
    );
  }
);

if (env.SYNC_ON_STARTUP) {
  void runScheduledSync();
}

const syncTimer = setInterval(() => {
  void runScheduledSync();
}, env.SYNC_INTERVAL_MS);

function shutdown(signal: string) {
  console.log(`[ravee-agents] Received ${signal}, shutting down...`);
  clearInterval(syncTimer);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
