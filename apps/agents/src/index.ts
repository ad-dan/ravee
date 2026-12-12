import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type {
  PulseKind,
  PulseSeverity,
  RwaAsset,
  RwaCategory,
} from '@ravee/shared';
import { env } from './env.js';
import { fetchCoinMarketChart, getChartCacheStats } from './coingecko.js';
import {
  createPredictionOrder,
  fetchRelatedPredictions,
  getPredictionsCacheStats,
} from './predictions.js';
import { createJupiterSwapOrder, executeJupiterSwap } from './jupiter-swap.js';
import {
  cancelJupiterDcaOrder,
  createJupiterDcaOrder,
  executeJupiterDca,
  fetchJupiterDcaOrders,
} from './jupiter-dca.js';
import {
  createCustomBasket,
  deleteCustomBasket,
  getBasketById,
  getBasketChart,
  getBasketNews,
  getBasketPredictions,
  getBasketTechnicals,
  listBaskets,
} from './baskets.js';
import {
  fetchKaminoRwaMarkets,
  fetchKaminoUserPositions,
} from './kamino.js';
import { fetchRelatedNews, getAssetNewsCacheStats } from './asset-news.js';
import { computeAssetTechnicals, getTechnicalsCacheStats } from './technicals.js';
import {
  getAssetPeersFromSnapshot,
  getAssetsSnapshot,
  getPulseItemsFast,
  getStoreStats,
  queryAssetsFromSnapshot,
  resolveAssetFast,
  resolveAssetFromSnapshot,
} from './store.js';
import { mapWithConcurrency } from './cache.js';
import { syncRwaAssets, type SyncResult } from './sync.js';
import { runWatchdog, type WatchdogRunResult } from './agents/watchdog.js';
import { runNewsTriage, type NewsTriageResult } from './agents/news-triage.js';
import { runMarketBrief, type BriefRunResult } from './agents/market-brief.js';
import {
  claimGuestAlerts,
  createUserAlert,
  deleteUserAlert,
  evaluateMarketAlerts,
  listUserAlerts,
  markAlertEventsRead,
  updateUserAlertStatus,
  type AlertEvaluationResult,
} from './alerts.js';
import {
  createCopilotStream,
  generateCopilotReply,
  getCopilotCacheStats,
} from './copilot.js';
import { getLlmModel, isLlmConfigured } from './llm.js';

const app = new Hono();

app.use('*', compress());
app.use(
  '*',
  cors({
    origin: env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  })
);

let lastSyncResult: SyncResult | null = null;
let lastSyncError: string | null = null;
let lastWatchdogResult: WatchdogRunResult | null = null;
let lastNewsResult: NewsTriageResult | null = null;
let lastBriefResult: BriefRunResult | null = null;
let lastAlertsEvalResult: AlertEvaluationResult | null = null;

const VALID_PULSE_KINDS = new Set<PulseKind>(['brief', 'alert', 'spread', 'news']);
const VALID_PULSE_SEVERITIES = new Set<PulseSeverity>(['info', 'notable', 'high']);

const copilotBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(8000),
      })
    )
    .min(1)
    .max(40),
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
  c.header('Cache-Control', 'no-store');
  return c.json({
    status: 'ok',
    service: 'ravee-agents',
    timestamp: new Date().toISOString(),
    llm_configured: isLlmConfigured(),
    llm_models: {
      copilot: getLlmModel('copilot'),
      brief: getLlmModel('brief'),
    },
    caches: {
      store: getStoreStats(),
      charts: getChartCacheStats(),
      technicals: getTechnicalsCacheStats(),
      news: getAssetNewsCacheStats(),
      predictions: getPredictionsCacheStats(),
      copilot: getCopilotCacheStats(),
    },
    sync_interval_ms: env.SYNC_INTERVAL_MS,
    brief_interval_ms: env.BRIEF_INTERVAL_MS,
    news_interval_ms: env.NEWS_INTERVAL_MS,
    last_sync: lastSyncResult,
    last_sync_error: lastSyncError,
    last_watchdog: lastWatchdogResult,
    last_news: lastNewsResult,
    last_brief: lastBriefResult,
    last_alerts_eval: lastAlertsEvalResult,
  });
});

app.get('/api/overview', async (c) => {
  try {
    const snap = await getAssetsSnapshot();
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return c.json(snap.overview);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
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

  if (categoryParam && categoryParam !== 'all') {
    if (!VALID_CATEGORIES.has(categoryParam as RwaCategory)) {
      return c.json(
        {
          error: `Invalid category "${categoryParam}". Expected one of: all, stocks, etfs, treasuries, commodities`,
        },
        400
      );
    }
  }

  const sortCol = (SORT_COLUMNS.has(sortParam) ? sortParam : 'market_cap') as keyof RwaAsset;

  try {
    const snap = await getAssetsSnapshot();
    const assets = queryAssetsFromSnapshot(snap, {
      category: (categoryParam as RwaCategory | 'all' | undefined) ?? 'all',
      search: searchParam || undefined,
      sortCol,
      ascending: orderParam === 'asc',
      limit,
    });
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return c.json({
      assets,
      total: assets.length,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/assets/:id', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  try {
    const snap = await getAssetsSnapshot();
    const typedAsset = resolveAssetFromSnapshot(snap, id);
    if (!typedAsset) {
      return c.json({ error: `Asset "${id}" not found` }, 404);
    }

    const peers = getAssetPeersFromSnapshot(snap, typedAsset);
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return c.json({
      asset: typedAsset,
      peers,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/assets/:id/predictions', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const asset = await resolveAssetFast(id);
  if (!asset) {
    return c.json({ predictions: [] });
  }

  const predictions = await fetchRelatedPredictions(asset);
  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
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

const dcaCreateSchema = z.object({
  user: z.string().min(32).max(64),
  assetMint: z.string().min(32).max(64),
  totalUsdcUi: z.number().finite().min(100).max(10_000_000),
  numberOfOrders: z.number().int().min(2).max(365),
  intervalSeconds: z.number().int().min(60).max(31_536_000),
  minPrice: z.number().finite().positive().nullable().optional(),
  maxPrice: z.number().finite().positive().nullable().optional(),
});

app.post('/api/dca/create', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = dcaCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid DCA parameters' },
      400
    );
  }

  const result = await createJupiterDcaOrder(parsed.data);
  if (result.error) {
    return c.json(result, 400);
  }
  return c.json(result);
});

const dcaExecuteSchema = z.object({
  signedTransaction: z.string().min(16),
  requestId: z.string().min(1),
});

app.post('/api/dca/execute', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = dcaExecuteSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid DCA execute parameters' },
      400
    );
  }

  const result = await executeJupiterDca(parsed.data);
  if (result.status === 'Failed') {
    return c.json(result, 400);
  }
  return c.json(result);
});

const dcaCancelSchema = z.object({
  user: z.string().min(32).max(64),
  order: z.string().min(32).max(64),
});

app.post('/api/dca/cancel', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = dcaCancelSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid DCA cancel parameters' },
      400
    );
  }

  const result = await cancelJupiterDcaOrder(parsed.data);
  if (result.error) {
    return c.json(result, 400);
  }
  return c.json(result);
});

app.get('/api/dca/orders', async (c) => {
  const user = c.req.query('user')?.trim();
  const statusParam = c.req.query('status')?.toLowerCase() === 'history' ? 'history' : 'active';
  if (!user || user.length < 32 || user.length > 64) {
    return c.json({ error: 'Valid Solana wallet address (user) is required' }, 400);
  }

  const orders = await fetchJupiterDcaOrders(user, statusParam);
  c.header('Cache-Control', 'private, no-store');
  return c.json({ orders, total: orders.length });
});

app.get('/api/baskets', async (c) => {
  const wallet = c.req.query('wallet')?.trim();
  try {
    const baskets = await listBaskets(wallet && wallet.length >= 32 ? wallet : undefined);
    c.header('Cache-Control', wallet ? 'no-store' : 'public, max-age=60, stale-while-revalidate=300');
    return c.json({ baskets, total: baskets.length });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/baskets/:id', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Basket ID is required' }, 400);
  }
  try {
    const basket = await getBasketById(id);
    if (!basket) {
      return c.json({ error: `Basket "${id}" not found` }, 404);
    }
    c.header(
      'Cache-Control',
      basket.kind === 'curated' ? 'public, max-age=60, stale-while-revalidate=300' : 'private, no-store'
    );
    return c.json({ basket });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/baskets/:id/chart', async (c) => {
  const id = c.req.param('id').trim();
  const days = c.req.query('days')?.trim() ?? '7';
  if (!id) return c.json({ error: 'Basket ID is required' }, 400);
  if (!ALLOWED_CHART_DAYS.has(days)) {
    return c.json({ error: `Invalid days "${days}"` }, 400);
  }
  const basket = await getBasketById(id);
  if (!basket) return c.json({ error: `Basket "${id}" not found` }, 404);
  try {
    const chart = await getBasketChart(basket, days);
    c.header('Cache-Control', 'public, max-age=180, stale-while-revalidate=3600');
    return c.json(chart);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get('/api/baskets/:id/technicals', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) return c.json({ error: 'Basket ID is required' }, 400);
  const basket = await getBasketById(id);
  if (!basket) return c.json({ error: `Basket "${id}" not found` }, 404);
  try {
    const technicals = await getBasketTechnicals(basket);
    c.header('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
    return c.json(technicals);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get('/api/baskets/:id/predictions', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) return c.json({ error: 'Basket ID is required' }, 400);
  const basket = await getBasketById(id);
  if (!basket) return c.json({ predictions: [] });
  const predictions = await getBasketPredictions(basket);
  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return c.json({ predictions });
});

app.get('/api/baskets/:id/news', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) return c.json({ error: 'Basket ID is required' }, 400);
  const basket = await getBasketById(id);
  if (!basket) return c.json({ news: [] });
  const news = await getBasketNews(basket);
  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return c.json({ news });
});

const createBasketSchema = z.object({
  wallet_address: z.string().min(32).max(64),
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().max(240).optional(),
  legs: z
    .array(
      z.object({
        coingecko_id: z.string().min(1),
        weight_pct: z.number().finite().positive().max(100),
      })
    )
    .min(2)
    .max(10),
});

app.post('/api/baskets', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = createBasketSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid basket parameters' },
      400
    );
  }

  try {
    const basket = await createCustomBasket(parsed.data);
    return c.json({ basket }, 201);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.delete('/api/baskets/:id', async (c) => {
  const id = c.req.param('id').trim();
  const wallet = c.req.query('wallet')?.trim();
  if (!id || !wallet || wallet.length < 32 || wallet.length > 64) {
    return c.json({ error: 'Basket ID and wallet address are required' }, 400);
  }

  const ok = await deleteCustomBasket(id, wallet);
  return c.json({ deleted: ok });
});

app.get('/api/kamino/markets', async (c) => {
  try {
    const markets = await fetchKaminoRwaMarkets();
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return c.json({ markets, total: markets.length });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get('/api/kamino/positions', async (c) => {
  const wallet = c.req.query('wallet')?.trim();
  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return c.json({ error: 'Valid Solana wallet address is required' }, 400);
  }
  try {
    const positions = await fetchKaminoUserPositions(wallet);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ positions, total: positions.length });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.get('/api/assets/:id/news', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const asset = await resolveAssetFast(id);
  if (!asset) {
    return c.json({ news: [] });
  }

  const news = await fetchRelatedNews(asset);
  c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return c.json({ news });
});

app.get('/api/assets/:id/technicals', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return c.json({ error: 'Asset ID is required' }, 400);
  }

  const asset = await resolveAssetFast(id);
  if (!asset) {
    return c.json({ error: `Asset "${id}" not found` }, 404);
  }

  try {
    const technicals = await computeAssetTechnicals(asset.coingecko_id);
    c.header('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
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
    const resolved = await resolveAssetFast(id);
    const chartId = resolved?.coingecko_id ?? id;
    const chart = await fetchCoinMarketChart(chartId, days);
    const maxAge = days === '1' || days === '7' ? 120 : 600;
    c.header('Cache-Control', `public, max-age=${maxAge}, stale-while-revalidate=3600`);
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

  if (kindParam && kindParam !== 'all' && !VALID_PULSE_KINDS.has(kindParam as PulseKind)) {
    return c.json({ error: `Invalid pulse kind "${kindParam}"` }, 400);
  }

  if (
    severityParam &&
    severityParam !== 'all' &&
    !VALID_PULSE_SEVERITIES.has(severityParam as PulseSeverity)
  ) {
    return c.json({ error: `Invalid severity "${severityParam}"` }, 400);
  }

  try {
    const items = await getPulseItemsFast({
      kind: (kindParam as PulseKind | 'all' | undefined) ?? 'all',
      severity: (severityParam as PulseSeverity | 'all' | undefined) ?? 'all',
      limit,
    });
    c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=180');
    return c.json({ items, total: items.length });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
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

// ─────────────────────────────────────────────────────────────
// Realtime In-App User Alerts (Guest + Wallet)
// ─────────────────────────────────────────────────────────────

const ownerIdSchema = z.string().trim().min(8).max(80);

const createAlertBodySchema = z.object({
  owner_id: ownerIdSchema,
  coingecko_id: z.string().trim().min(1).max(120),
  kind: z.enum(['price_above', 'price_below', 'pct_move', 'spread_gt', 'news_impact']),
  threshold: z.number().finite().positive().nullable().optional(),
});

const patchAlertBodySchema = z.object({
  owner_id: ownerIdSchema,
  status: z.enum(['active', 'paused']),
});

const markEventsReadSchema = z.object({
  owner_id: ownerIdSchema,
  event_id: z.string().uuid().optional(),
});

const claimAlertsSchema = z.object({
  from_owner_id: ownerIdSchema,
  to_owner_id: ownerIdSchema,
});

app.get('/api/alerts', async (c) => {
  const owner = c.req.query('owner')?.trim() ?? '';
  const parsed = ownerIdSchema.safeParse(owner);
  if (!parsed.success) {
    return c.json({ error: 'Valid owner query param is required.' }, 400);
  }
  try {
    const data = await listUserAlerts(parsed.data);
    c.header('Cache-Control', 'no-store');
    return c.json(data);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/alerts', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = createAlertBodySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid alert request', details: parsed.error.flatten() }, 400);
  }
  try {
    const alert = await createUserAlert(parsed.data);
    // Evaluate immediately in background if it's a market rule (triggers instantly if already crossed)
    if (alert.kind !== 'news_impact') {
      void evaluateMarketAlerts().then((r) => {
        lastAlertsEvalResult = r;
      }).catch(() => {});
    }
    return c.json({ alert }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes('not found') ? 404 : 400;
    return c.json({ error: msg }, status);
  }
});

app.patch('/api/alerts/:id', async (c) => {
  const alertId = c.req.param('id');
  const raw = await c.req.json().catch(() => null);
  const parsed = patchAlertBodySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid status update' }, 400);
  }
  try {
    const alert = await updateUserAlertStatus(alertId, parsed.data.owner_id, parsed.data.status);
    return c.json({ alert });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
  }
});

app.delete('/api/alerts/:id', async (c) => {
  const alertId = c.req.param('id');
  const owner = c.req.query('owner')?.trim() ?? '';
  const parsed = ownerIdSchema.safeParse(owner);
  if (!parsed.success) {
    return c.json({ error: 'Valid owner query param is required.' }, 400);
  }
  try {
    await deleteUserAlert(alertId, parsed.data);
    return c.json({ deleted: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/alerts/events/read', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = markEventsReadSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid read request' }, 400);
  }
  try {
    await markAlertEventsRead(parsed.data.owner_id, parsed.data.event_id);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/alerts/claim', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = claimAlertsSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid claim request' }, 400);
  }
  try {
    const result = await claimGuestAlerts(parsed.data.from_owner_id, parsed.data.to_owner_id);
    return c.json(result);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/alerts/evaluate', async (c) => {
  try {
    const result = await evaluateMarketAlerts();
    lastAlertsEvalResult = result;
    return c.json(result);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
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
        let emittedChars = 0;
        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta?.content;
          if (delta) {
            emittedChars += delta.length;
            await sse.writeSSE({
              event: 'delta',
              data: JSON.stringify({ text: delta }),
            });
          }
        }
        if (emittedChars === 0) {
          await sse.writeSSE({
            event: 'error',
            data: JSON.stringify({
              error: 'No response generated. Please try again.',
            }),
          });
          return;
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

const FEATURED_PREWARM_TICKERS = ['NVDA', 'SPY', 'TSLA', 'XAU', 'USDY', 'AAPL', 'QQQ'];
let prewarmInFlight = false;

/**
 * Pre-warms charts (7d), technicals (365d), news, and predictions for the
 * top featured assets so the first visitor sees instant responses even after
 * long idle periods.
 */
async function prewarmFeaturedAssets() {
  if (prewarmInFlight) return;
  prewarmInFlight = true;
  const started = Date.now();
  try {
    const snap = await getAssetsSnapshot();
    const targets: RwaAsset[] = [];
    const seenIds = new Set<string>();

    for (const ticker of FEATURED_PREWARM_TICKERS) {
      const asset = resolveAssetFromSnapshot(snap, ticker);
      if (asset && !seenIds.has(asset.coingecko_id)) {
        seenIds.add(asset.coingecko_id);
        targets.push(asset);
      }
    }

    await mapWithConcurrency(targets, 2, async (asset) => {
      await Promise.allSettled([
        fetchCoinMarketChart(asset.coingecko_id, '7'),
        computeAssetTechnicals(asset.coingecko_id),
        fetchRelatedNews(asset),
        fetchRelatedPredictions(asset),
      ]);
    });

    console.log(
      `[prewarm] Warmed ${targets.length} featured assets in ${Date.now() - started}ms`
    );
  } catch (err) {
    console.warn('[prewarm] Failed:', err instanceof Error ? err.message : err);
  } finally {
    prewarmInFlight = false;
  }
}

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
    try {
      lastAlertsEvalResult = await evaluateMarketAlerts();
    } catch (aErr) {
      console.error('[scheduler] Alerts eval failed:', aErr instanceof Error ? aErr.message : aErr);
    }
    void prewarmFeaturedAssets();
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

// Warm in-memory Supabase store immediately on boot so requests are fast before first sync finishes
void Promise.allSettled([getAssetsSnapshot(), getPulseItemsFast({ limit: 80 })]).then(() => {
  if (!env.SYNC_ON_STARTUP) {
    void prewarmFeaturedAssets();
  }
});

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
