import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type {
  PulseKind,
  PulseSeverity,
  RwaAsset,
  RwaCategory,
  RwaMarketOverview,
  RwaPulseItem,
} from '@ravee/shared';
import { env } from './env.js';
import { fetchCoinMarketChart } from './coingecko.js';
import { createPredictionOrder, fetchRelatedPredictions } from './predictions.js';
import { createJupiterSwapOrder, executeJupiterSwap } from './jupiter-swap.js';
import { fetchRelatedNews } from './asset-news.js';
import { computeAssetTechnicals } from './technicals.js';
import { supabase } from './supabase.js';
import { syncRwaAssets, type SyncResult } from './sync.js';
import { runWatchdog, type WatchdogRunResult } from './agents/watchdog.js';
import { runNewsTriage, type NewsTriageResult } from './agents/news-triage.js';
import { runMarketBrief, type BriefRunResult } from './agents/market-brief.js';
import { createCopilotStream, generateCopilotReply } from './copilot.js';
import { getLlmModel, isLlmConfigured } from './llm.js';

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
let lastWatchdogResult: WatchdogRunResult | null = null;
let lastNewsResult: NewsTriageResult | null = null;
let lastBriefResult: BriefRunResult | null = null;

const VALID_PULSE_KINDS = new Set<PulseKind>(['brief', 'alert', 'spread', 'news']);
const VALID_PULSE_SEVERITIES = new Set<PulseSeverity>(['info', 'notable', 'high']);

const copilotBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(2000),
      })
    )
    .min(1)
    .max(20),
  activeAssetId: z.string().optional(),
  pulseItemId: z.string().optional(),
  portfolio: z
    .array(
      z.object({
        coingecko_id: z.string(),
        symbol: z.string(),
        name: z.string(),
        category: z.enum(['stocks', 'etfs', 'treasuries', 'commodities']),
        balance: z.number(),
        value_usd: z.number(),
      })
    )
    .optional(),
});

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
    llm_configured: isLlmConfigured(),
    llm_models: {
      copilot: getLlmModel('copilot'),
      copilot_fallback: getLlmModel('copilot_fallback'),
      brief: getLlmModel('brief'),
    },
    sync_interval_ms: env.SYNC_INTERVAL_MS,
    brief_interval_ms: env.BRIEF_INTERVAL_MS,
    news_interval_ms: env.NEWS_INTERVAL_MS,
    last_sync: lastSyncResult,
    last_sync_error: lastSyncError,
    last_watchdog: lastWatchdogResult,
    last_news: lastNewsResult,
    last_brief: lastBriefResult,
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

function rankProvider(a: RwaAsset): number {
  const hasPrice = a.price_usd !== null && a.price_usd > 0 ? 1 : 0;
  return hasPrice * 1e15 + (a.dex_liquidity_usd ?? 0) * 100 + (a.market_cap ?? 0);
}

async function resolveAssetByParam(id: string): Promise<RwaAsset | null> {
  const { data: byId } = await supabase
    .from('ravee_assets')
    .select('*')
    .eq('coingecko_id', id)
    .maybeSingle();
  if (byId) return byId as RwaAsset;

  const { data: byMint } = await supabase
    .from('ravee_assets')
    .select('*')
    .eq('solana_mint', id)
    .maybeSingle();
  if (byMint) return byMint as RwaAsset;

  // Canonical ticker lookup (e.g. /asset/tsla, /asset/nvda, /asset/xau)
  const upper = id.toUpperCase();
  const { data: byTicker } = await supabase
    .from('ravee_assets')
    .select('*')
    .ilike('underlying_ticker', upper)
    .limit(20);

  if (byTicker && byTicker.length > 0) {
    const sorted = (byTicker as RwaAsset[]).sort((a, b) => rankProvider(b) - rankProvider(a));
    return sorted[0];
  }

  // Fallback by symbol (e.g. /asset/usdy, /asset/ousg)
  const { data: bySymbol } = await supabase
    .from('ravee_assets')
    .select('*')
    .ilike('symbol', upper)
    .limit(10);

  if (bySymbol && bySymbol.length > 0) {
    const sorted = (bySymbol as RwaAsset[]).sort((a, b) => rankProvider(b) - rankProvider(a));
    return sorted[0];
  }

  return null;
}

app.get('/api/assets/:id', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const typedAsset = await resolveAssetByParam(id);
  if (!typedAsset) {
    return c.json({ error: `Asset "${id}" not found` }, 404);
  }

  let peers: RwaAsset[] = [];

  if (
    typedAsset.underlying_ticker &&
    typedAsset.underlying_ticker.toUpperCase() !== 'UST' &&
    typedAsset.category !== 'treasuries'
  ) {
    const { data: peerRows, error: peerError } = await supabase
      .from('ravee_assets')
      .select('*')
      .eq('underlying_ticker', typedAsset.underlying_ticker)
      .neq('coingecko_id', typedAsset.coingecko_id)
      .order('dex_liquidity_usd', { ascending: false, nullsFirst: false });

    if (!peerError && peerRows) {
      const anchorPrice = typedAsset.price_usd;
      peers = (peerRows as RwaAsset[]).filter((p) => {
        if (!anchorPrice || anchorPrice <= 0 || !p.price_usd || p.price_usd <= 0) {
          return true;
        }
        return Math.abs(p.price_usd - anchorPrice) / anchorPrice <= 0.15;
      });
    }
  }

  return c.json({
    asset: typedAsset,
    peers,
  });
});

app.get('/api/assets/:id/predictions', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const asset = await resolveAssetByParam(id);
  if (!asset) {
    return c.json({ predictions: [] });
  }

  const predictions = await fetchRelatedPredictions(asset);
  return c.json({ predictions });
});

const predictionOrderSchema = z.object({
  ownerPubkey: z.string().min(32).max(64),
  marketId: z.string().min(1),
  isYes: z.boolean(),
  amountUsd: z.number().finite().min(1).max(100_000),
});

app.post('/api/predictions/order', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = predictionOrderSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid prediction order parameters' },
      400
    );
  }

  const result = await createPredictionOrder(parsed.data);
  if (result.error) {
    return c.json(result, 400);
  }
  return c.json(result);
});

const swapOrderSchema = z.object({
  side: z.enum(['buy', 'sell']),
  assetMint: z.string().min(32).max(64),
  amountUi: z.number().finite().positive().max(10_000_000),
  taker: z.string().min(32).max(64).optional(),
});

app.post('/api/swap/order', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = swapOrderSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid swap order parameters' },
      400
    );
  }

  const result = await createJupiterSwapOrder(parsed.data);
  if (result.error) {
    return c.json(result, 400);
  }
  return c.json(result);
});

const swapExecuteSchema = z.object({
  signedTransaction: z.string().min(16),
  requestId: z.string().min(1),
  lastValidBlockHeight: z.union([z.string(), z.number()]).nullable().optional(),
});

app.post('/api/swap/execute', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = swapExecuteSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid swap execute parameters' },
      400
    );
  }

  const result = await executeJupiterSwap(parsed.data);
  if (result.status === 'Failed') {
    return c.json(result, 400);
  }
  return c.json(result);
});

app.get('/api/assets/:id/news', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const asset = await resolveAssetByParam(id);
  if (!asset) {
    return c.json({ news: [] });
  }

  const news = await fetchRelatedNews(asset);
  return c.json({ news });
});

app.get('/api/assets/:id/technicals', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const asset = await resolveAssetByParam(id);
  if (!asset) {
    return c.json({ error: `Asset "${id}" not found` }, 404);
  }

  try {
    const technicals = await computeAssetTechnicals(asset.coingecko_id);
    return c.json(technicals);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 502);
  }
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
    // Run deterministic watchdog right after sync
    void runWatchdog()
      .then((res) => {
        lastWatchdogResult = res;
      })
      .catch((err) => console.error('[watchdog] Post-sync error:', err));
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastSyncError = message;
    return c.json({ error: message }, 500);
  }
});

app.get('/api/pulse', async (c) => {
  const kindParam = c.req.query('kind')?.toLowerCase();
  const severityParam = c.req.query('severity')?.toLowerCase();
  const limitRaw = Number(c.req.query('limit') ?? '50');
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.trunc(limitRaw), 1), 150)
    : 50;

  let query = supabase
    .from('ravee_pulse_items')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (kindParam && kindParam !== 'all') {
    if (!VALID_PULSE_KINDS.has(kindParam as PulseKind)) {
      return c.json({ error: `Invalid pulse kind "${kindParam}"` }, 400);
    }
    query = query.eq('kind', kindParam);
  }

  if (severityParam && severityParam !== 'all') {
    if (!VALID_PULSE_SEVERITIES.has(severityParam as PulseSeverity)) {
      return c.json({ error: `Invalid severity "${severityParam}"` }, 400);
    }
    query = query.eq('severity', severityParam);
  }

  const { data, error } = await query;
  if (error) {
    return c.json({ error: error.message }, 500);
  }

  const items = (data ?? []) as RwaPulseItem[];
  return c.json({ items, total: items.length });
});

app.post('/api/pulse/watchdog', async (c) => {
  try {
    const result = await runWatchdog();
    lastWatchdogResult = result;
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.post('/api/pulse/news', async (c) => {
  try {
    const result = await runNewsTriage();
    lastNewsResult = result;
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.post('/api/pulse/brief', async (c) => {
  const force = c.req.query('force') === 'true';
  try {
    const result = await runMarketBrief(force);
    lastBriefResult = result;
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.post('/api/copilot', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = copilotBodySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid copilot request', details: parsed.error.flatten() }, 400);
  }
  try {
    const response = await generateCopilotReply(parsed.data);
    return c.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.post('/api/copilot/stream', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = copilotBodySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid copilot request', details: parsed.error.flatten() }, 400);
  }

  try {
    const { ctx, stream } = await createCopilotStream(parsed.data);

    return streamSSE(c, async (sse) => {
      await sse.writeSSE({
        event: 'meta',
        data: JSON.stringify({
          intent: ctx.intent,
          model: ctx.model,
          citations: ctx.citations,
        }),
      });

      try {
        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta?.content;
          if (delta) {
            await sse.writeSSE({
              event: 'delta',
              data: JSON.stringify({ text: delta }),
            });
          }
        }
        await sse.writeSSE({
          event: 'done',
          data: JSON.stringify({ generated_at: new Date().toISOString() }),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await sse.writeSSE({
          event: 'error',
          data: JSON.stringify({ error: message }),
        });
      }
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

async function runScheduledSync() {
  try {
    const result = await syncRwaAssets(false);
    lastSyncResult = result;
    lastSyncError = null;
    try {
      lastWatchdogResult = await runWatchdog();
    } catch (wErr) {
      console.error('[scheduler] Watchdog failed:', wErr instanceof Error ? wErr.message : wErr);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastSyncError = message;
    console.error('[scheduler] Sync failed:', message);
  }
}

async function runScheduledBrief() {
  try {
    lastBriefResult = await runMarketBrief(false);
  } catch (err) {
    console.error('[scheduler] Brief failed:', err instanceof Error ? err.message : err);
  }
}

async function runScheduledNews() {
  try {
    lastNewsResult = await runNewsTriage();
  } catch (err) {
    console.error('[scheduler] News triage failed:', err instanceof Error ? err.message : err);
  }
}

const server = serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    console.log(
      `[ravee-agents] Listening on http://localhost:${info.port} (sync ${Math.round(env.SYNC_INTERVAL_MS / 1000)}s · news ${Math.round(env.NEWS_INTERVAL_MS / 60000)}m · brief ${Math.round(env.BRIEF_INTERVAL_MS / 3600000)}h)`
    );
  }
);

if (env.SYNC_ON_STARTUP) {
  void runScheduledSync();
}

if (env.AGENTS_ON_STARTUP) {
  // Slight stagger on startup so initial sync can settle first
  setTimeout(() => {
    void runScheduledNews();
    void runScheduledBrief();
  }, 6_000);
}

const syncTimer = setInterval(() => {
  void runScheduledSync();
}, env.SYNC_INTERVAL_MS);

const newsTimer = setInterval(() => {
  void runScheduledNews();
}, env.NEWS_INTERVAL_MS);

const briefTimer = setInterval(() => {
  void runScheduledBrief();
}, env.BRIEF_INTERVAL_MS);

function shutdown(signal: string) {
  console.log(`[ravee-agents] Received ${signal}, shutting down...`);
  clearInterval(syncTimer);
  clearInterval(newsTimer);
  clearInterval(briefTimer);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
