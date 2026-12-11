import type {
  AlertStatus,
  AlertsSnapshotResponse,
  CopilotCitation,
  CopilotIntent,
  CopilotRequest,
  CreateAlertRequest,
  CreateBasketRequest,
  DcaCancelRequest,
  DcaCancelResponse,
  DcaCreateOrderRequest,
  DcaCreateOrderResponse,
  DcaExecuteRequest,
  DcaExecuteResponse,
  DcaOrder,
  EnrichedBasket,
  KaminoLeverageMarket,
  KaminoUserPosition,
  PulseKind,
  PulseSeverity,
  RwaAlert,
  RwaAlertEvent,
  RwaAsset,
  RwaAssetNewsItem,
  RwaAssetTechnicals,
  RwaCategory,
  RwaMarketOverview,
  RwaPredictionMarket,
  RwaPulseItem,
  SwapExecuteRequest,
  SwapExecuteResponse,
  SwapOrderRequest,
  SwapOrderResponse,
} from '@ravee/shared';
import { getSupabaseClient } from './supabase';

const AGENTS_API_URL = (
  process.env.NEXT_PUBLIC_AGENTS_API_URL ?? 'http://localhost:4000'
).replace(/\/$/, '');

export interface MarketChartResponse {
  coingecko_id: string;
  days: string;
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
  cached_at: string;
}

export interface AssetDetailResponse {
  asset: RwaAsset;
  peers: RwaAsset[];
}

async function fetchFromAgents<T>(path: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${AGENTS_API_URL}${path}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function requestAgentsJson<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 15_000
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${AGENTS_API_URL}${path}`, {
      ...init,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as T | null;
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('Request timed out. Try again.');
    }
    throw new Error('Could not reach Ravee server. Check your connection.');
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOverview(): Promise<RwaMarketOverview> {
  const fromAgents = await fetchFromAgents<RwaMarketOverview>('/api/overview');
  if (fromAgents) return fromAgents;

  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Neither Agents API nor Supabase is configured.');
  }

  const { data, error } = await supabase
    .from('ravee_assets')
    .select('category, market_cap, volume_24h, dex_liquidity_usd, price_change_24h, last_synced_at');

  if (error) throw new Error(error.message);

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
  const sums: Record<RwaCategory, { sum: number; n: number }> = {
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
    totalMarketCap += row.market_cap ?? 0;
    totalVolume24h += row.volume_24h ?? 0;
    totalDexLiquidity += row.dex_liquidity_usd ?? 0;
    if (!latestSyncedAt || row.last_synced_at > latestSyncedAt) {
      latestSyncedAt = row.last_synced_at;
    }
    const b = byCategory[row.category];
    if (b) {
      b.count += 1;
      b.market_cap += row.market_cap ?? 0;
      b.volume_24h += row.volume_24h ?? 0;
      if (typeof row.price_change_24h === 'number' && Number.isFinite(row.price_change_24h)) {
        sums[row.category].sum += row.price_change_24h;
        sums[row.category].n += 1;
      }
    }
  }

  for (const cat of Object.keys(byCategory) as RwaCategory[]) {
    const { sum, n } = sums[cat];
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

export async function fetchAssets(params?: {
  category?: RwaCategory | 'all';
  search?: string;
  sort?: string;
  order?: 'asc' | 'desc';
  limit?: number;
}): Promise<RwaAsset[]> {
  const qs = new URLSearchParams();
  if (params?.category && params.category !== 'all') qs.set('category', params.category);
  if (params?.search) qs.set('search', params.search);
  if (params?.sort) qs.set('sort', params.sort);
  if (params?.order) qs.set('order', params.order);
  if (params?.limit) qs.set('limit', String(params.limit));

  const queryStr = qs.toString();
  const fromAgents = await fetchFromAgents<{ assets: RwaAsset[]; total: number }>(
    `/api/assets${queryStr ? `?${queryStr}` : ''}`
  );
  if (fromAgents?.assets) return fromAgents.assets;

  const supabase = getSupabaseClient();
  if (!supabase) return [];

  let query = supabase.from('ravee_assets').select('*');
  if (params?.category && params.category !== 'all') {
    query = query.eq('category', params.category);
  }
  if (params?.search) {
    const safe = params.search.replace(/[(),.%*]/g, '').trim();
    if (safe) {
      query = query.or(
        `symbol.ilike.%${safe}%,name.ilike.%${safe}%,issuer.ilike.%${safe}%,underlying_ticker.ilike.%${safe}%,solana_mint.ilike.%${safe}%`
      );
    }
  }

  const sortCol = params?.sort ?? 'market_cap';
  const asc = params?.order === 'asc';
  const { data, error } = await query
    .order(sortCol, { ascending: asc, nullsFirst: false })
    .limit(params?.limit ?? 250);

  if (error) throw new Error(error.message);
  return (data ?? []) as RwaAsset[];
}

export async function fetchAssetDetail(id: string): Promise<AssetDetailResponse | null> {
  const fromAgents = await fetchFromAgents<AssetDetailResponse>(
    `/api/assets/${encodeURIComponent(id)}`
  );
  if (fromAgents?.asset) return fromAgents;

  const supabase = getSupabaseClient();
  if (!supabase) return null;

  let { data: asset } = await supabase
    .from('ravee_assets')
    .select('*')
    .eq('coingecko_id', id)
    .maybeSingle();

  if (!asset) {
    const byMint = await supabase
      .from('ravee_assets')
      .select('*')
      .eq('solana_mint', id)
      .maybeSingle();
    asset = byMint.data;
  }

  if (!asset) {
    const byTicker = await supabase
      .from('ravee_assets')
      .select('*')
      .ilike('underlying_ticker', id.toUpperCase())
      .order('dex_liquidity_usd', { ascending: false, nullsFirst: false })
      .limit(1);
    asset = byTicker.data?.[0] ?? null;
  }

  if (!asset) {
    const bySymbol = await supabase
      .from('ravee_assets')
      .select('*')
      .ilike('symbol', id.toUpperCase())
      .order('dex_liquidity_usd', { ascending: false, nullsFirst: false })
      .limit(1);
    asset = bySymbol.data?.[0] ?? null;
  }

  if (!asset) return null;
  const typed = asset as RwaAsset;

  let peers: RwaAsset[] = [];
  if (typed.underlying_ticker) {
    const { data: peerRows } = await supabase
      .from('ravee_assets')
      .select('*')
      .eq('underlying_ticker', typed.underlying_ticker)
      .neq('coingecko_id', typed.coingecko_id)
      .order('market_cap', { ascending: false, nullsFirst: false });
    peers = (peerRows ?? []) as RwaAsset[];
  }

  return { asset: typed, peers };
}

export async function fetchAssetPredictions(id: string): Promise<RwaPredictionMarket[]> {
  const fromAgents = await fetchFromAgents<{ predictions: RwaPredictionMarket[] }>(
    `/api/assets/${encodeURIComponent(id)}/predictions`,
    7000
  );
  return fromAgents?.predictions ?? [];
}

export interface PredictionOrderResponse {
  transaction: string | null;
  order: {
    contracts: string | null;
    costUsd: number | null;
    payoutUsd: number | null;
  };
  error?: string;
}

export async function createPredictionOrder(params: {
  ownerPubkey: string;
  marketId: string;
  isYes: boolean;
  amountUsd: number;
}): Promise<PredictionOrderResponse> {
  const { ok, status, data } = await requestAgentsJson<PredictionOrderResponse>(
    '/api/predictions/order',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    15_000
  );
  if (!ok || !data) {
    throw new Error(data?.error ?? `Order failed (HTTP ${status})`);
  }
  return data;
}

export async function createSwapOrder(params: SwapOrderRequest): Promise<SwapOrderResponse> {
  const { ok, status, data } = await requestAgentsJson<SwapOrderResponse>(
    '/api/swap/order',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    15_000
  );
  if (!ok || !data || data.error) {
    throw new Error(data?.error ?? `Could not get a quote (HTTP ${status})`);
  }
  return data;
}

export async function executeSwapOrder(params: SwapExecuteRequest): Promise<SwapExecuteResponse> {
  const { ok, status, data } = await requestAgentsJson<SwapExecuteResponse>(
    '/api/swap/execute',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    25_000
  );
  if (!ok || !data || data.status === 'Failed') {
    throw new Error(data?.error ?? `Swap failed (HTTP ${status})`);
  }
  return data;
}

export async function createDcaOrder(
  params: DcaCreateOrderRequest
): Promise<DcaCreateOrderResponse> {
  const { ok, status, data } = await requestAgentsJson<DcaCreateOrderResponse>(
    '/api/dca/create',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    15_000
  );
  if (!ok || !data || data.error) {
    throw new Error(data?.error ?? `Could not set up recurring buy (HTTP ${status})`);
  }
  return data;
}

export async function executeDcaOrder(
  params: DcaExecuteRequest
): Promise<DcaExecuteResponse> {
  const { ok, status, data } = await requestAgentsJson<DcaExecuteResponse>(
    '/api/dca/execute',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    25_000
  );
  if (!ok || !data || data.status === 'Failed') {
    throw new Error(data?.error ?? `Recurring buy failed (HTTP ${status})`);
  }
  return data;
}

export async function cancelDcaOrder(
  params: DcaCancelRequest
): Promise<DcaCancelResponse> {
  const { ok, status, data } = await requestAgentsJson<DcaCancelResponse>(
    '/api/dca/cancel',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    15_000
  );
  if (!ok || !data || data.error) {
    throw new Error(data?.error ?? `Could not cancel recurring buy (HTTP ${status})`);
  }
  return data;
}

export async function fetchDcaOrders(
  user: string,
  status: 'active' | 'history' = 'active'
): Promise<DcaOrder[]> {
  const qs = new URLSearchParams({ user, status });
  const fromAgents = await fetchFromAgents<{ orders: DcaOrder[]; total: number }>(
    `/api/dca/orders?${qs.toString()}`,
    8000
  );
  return fromAgents?.orders ?? [];
}

export async function fetchBaskets(wallet?: string): Promise<EnrichedBasket[]> {
  const qs = wallet ? `?wallet=${encodeURIComponent(wallet)}` : '';
  const { ok, status, data } = await requestAgentsJson<{
    baskets: EnrichedBasket[];
    total: number;
    error?: string;
  }>(`/api/baskets${qs}`, {}, 8500);
  if (!ok || !data) {
    throw new Error(data?.error ?? `Could not load baskets (HTTP ${status})`);
  }
  return data.baskets ?? [];
}

export async function fetchBasketDetail(id: string): Promise<EnrichedBasket | null> {
  const fromAgents = await fetchFromAgents<{ basket: EnrichedBasket }>(
    `/api/baskets/${encodeURIComponent(id)}`,
    7500
  );
  return fromAgents?.basket ?? null;
}

export async function fetchBasketChart(
  id: string,
  days: '1' | '7' | '30' | '90',
  fallbackSparkline?: number[]
): Promise<MarketChartResponse> {
  const fromAgents = await fetchFromAgents<MarketChartResponse>(
    `/api/baskets/${encodeURIComponent(id)}/chart?days=${days}`,
    9000
  );
  if (fromAgents && Array.isArray(fromAgents.prices) && fromAgents.prices.length > 1) {
    return fromAgents;
  }

  const spark = Array.isArray(fallbackSparkline) ? fallbackSparkline : [];
  const now = Date.now();
  const spanMs = 7 * 24 * 60 * 60 * 1000;
  const step = spark.length > 1 ? spanMs / (spark.length - 1) : 3600_000;
  return {
    coingecko_id: id,
    days: '7',
    prices: spark.map((val, idx) => [Math.round(now - spanMs + idx * step), val]),
    market_caps: [],
    total_volumes: [],
    cached_at: new Date(now).toISOString(),
  };
}

export async function fetchBasketTechnicals(id: string): Promise<RwaAssetTechnicals | null> {
  return fetchFromAgents<RwaAssetTechnicals>(
    `/api/baskets/${encodeURIComponent(id)}/technicals`,
    9000
  );
}

export async function fetchBasketPredictions(id: string): Promise<RwaPredictionMarket[]> {
  const fromAgents = await fetchFromAgents<{ predictions: RwaPredictionMarket[] }>(
    `/api/baskets/${encodeURIComponent(id)}/predictions`,
    9000
  );
  return fromAgents?.predictions ?? [];
}

export async function fetchBasketNews(id: string): Promise<RwaAssetNewsItem[]> {
  const fromAgents = await fetchFromAgents<{ news: RwaAssetNewsItem[] }>(
    `/api/baskets/${encodeURIComponent(id)}/news`,
    9000
  );
  return fromAgents?.news ?? [];
}

export async function createCustomBasket(
  params: CreateBasketRequest
): Promise<EnrichedBasket> {
  const { ok, status, data } = await requestAgentsJson<{
    basket?: EnrichedBasket;
    error?: string;
  }>(
    '/api/baskets',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    12_000
  );
  if (!ok || !data?.basket) {
    throw new Error(data?.error ?? `Could not save basket (HTTP ${status})`);
  }
  return data.basket;
}

export async function deleteCustomBasket(id: string, wallet: string): Promise<boolean> {
  const { ok, data } = await requestAgentsJson<{ deleted?: boolean }>(
    `/api/baskets/${encodeURIComponent(id)}?wallet=${encodeURIComponent(wallet)}`,
    { method: 'DELETE' },
    10_000
  );
  return ok && Boolean(data?.deleted);
}

export async function fetchKaminoMarkets(): Promise<KaminoLeverageMarket[]> {
  const { ok, status, data } = await requestAgentsJson<{
    markets: KaminoLeverageMarket[];
    total: number;
    error?: string;
  }>('/api/kamino/markets', {}, 9000);
  if (!ok || !data) {
    throw new Error(data?.error ?? `Could not load borrow markets (HTTP ${status})`);
  }
  return data.markets ?? [];
}

export async function fetchKaminoPositions(wallet: string): Promise<KaminoUserPosition[]> {
  const fromAgents = await fetchFromAgents<{
    positions: KaminoUserPosition[];
    total: number;
  }>(`/api/kamino/positions?wallet=${encodeURIComponent(wallet)}`, 8000);
  return fromAgents?.positions ?? [];
}

export async function fetchAssetNews(id: string): Promise<RwaAssetNewsItem[]> {
  const fromAgents = await fetchFromAgents<{ news: RwaAssetNewsItem[] }>(
    `/api/assets/${encodeURIComponent(id)}/news`,
    7000
  );
  return fromAgents?.news ?? [];
}

export async function fetchAssetTechnicals(id: string): Promise<RwaAssetTechnicals | null> {
  return fetchFromAgents<RwaAssetTechnicals>(
    `/api/assets/${encodeURIComponent(id)}/technicals`,
    7500
  );
}

export async function fetchAssetChart(
  id: string,
  days: '1' | '7' | '30' | '90',
  fallbackSparkline?: number[]
): Promise<MarketChartResponse> {
  const fromAgents = await fetchFromAgents<MarketChartResponse>(
    `/api/assets/${encodeURIComponent(id)}/chart?days=${days}`,
    7500
  );
  if (fromAgents && Array.isArray(fromAgents.prices) && fromAgents.prices.length > 1) {
    return fromAgents;
  }

  // Graceful fallback to stored 7d sparkline from Supabase if agents API is offline
  const spark = Array.isArray(fallbackSparkline) ? fallbackSparkline : [];
  const now = Date.now();
  const spanMs = 7 * 24 * 60 * 60 * 1000;
  const step = spark.length > 1 ? spanMs / (spark.length - 1) : 3600_000;
  const prices: [number, number][] = spark.map((p, idx) => [
    Math.round(now - spanMs + idx * step),
    p,
  ]);

  return {
    coingecko_id: id,
    days: '7',
    prices,
    market_caps: [],
    total_volumes: [],
    cached_at: new Date(now).toISOString(),
  };
}

export async function fetchPulseItems(params?: {
  kind?: PulseKind | 'all';
  severity?: PulseSeverity | 'all';
  limit?: number;
}): Promise<RwaPulseItem[]> {
  const qs = new URLSearchParams();
  if (params?.kind && params.kind !== 'all') qs.set('kind', params.kind);
  if (params?.severity && params.severity !== 'all') qs.set('severity', params.severity);
  if (params?.limit) qs.set('limit', String(params.limit));

  const queryStr = qs.toString();
  const fromAgents = await fetchFromAgents<{ items: RwaPulseItem[]; total: number }>(
    `/api/pulse${queryStr ? `?${queryStr}` : ''}`
  );
  if (fromAgents?.items) return fromAgents.items;

  const supabase = getSupabaseClient();
  if (!supabase) return [];

  let query = supabase
    .from('ravee_pulse_items')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(params?.limit ?? 60);

  if (params?.kind && params.kind !== 'all') {
    query = query.eq('kind', params.kind);
  }
  if (params?.severity && params.severity !== 'all') {
    query = query.eq('severity', params.severity);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as RwaPulseItem[];
}

export interface CopilotStreamCallbacks {
  onMeta?: (meta: {
    intent: CopilotIntent;
    model: string;
    citations: CopilotCitation[];
  }) => void;
  onDelta: (text: string) => void;
  onDone?: (payload: { generated_at: string }) => void;
  onError?: (error: string) => void;
}

export async function streamCopilot(
  request: CopilotRequest,
  callbacks: CopilotStreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(`${AGENTS_API_URL}/api/copilot/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(request),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const msg =
      (errBody && typeof errBody.error === 'string' && errBody.error) ||
      `Copilot request failed (HTTP ${res.status})`;
    callbacks.onError?.(msg);
    return;
  }

  if (!res.body) {
    callbacks.onError?.('Streaming response body unavailable');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');

    try {
      const parsed = JSON.parse(rawData) as Record<string, unknown>;
      if (eventName === 'meta') {
        callbacks.onMeta?.({
          intent: (parsed.intent as CopilotIntent) ?? 'general',
          model: String(parsed.model ?? ''),
          citations: Array.isArray(parsed.citations)
            ? (parsed.citations as CopilotCitation[])
            : [],
        });
      } else if (eventName === 'delta' && typeof parsed.text === 'string') {
        callbacks.onDelta(parsed.text);
      } else if (eventName === 'done') {
        callbacks.onDone?.({
          generated_at: String(parsed.generated_at ?? new Date().toISOString()),
        });
      } else if (eventName === 'error') {
        callbacks.onError?.(String(parsed.error ?? 'Copilot stream error'));
      }
    } catch {
      // Ignore malformed chunk
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        if (block.trim().length > 0) {
          dispatchBlock(block);
        }
        sepIdx = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim().length > 0) {
      dispatchBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}

// ─────────────────────────────────────────────────────────────
// Realtime In-App User Alerts API
// ─────────────────────────────────────────────────────────────

export async function fetchUserAlerts(ownerId: string): Promise<AlertsSnapshotResponse> {
  const fromAgents = await fetchFromAgents<AlertsSnapshotResponse>(
    `/api/alerts?owner=${encodeURIComponent(ownerId)}`,
    5000
  );
  if (fromAgents) return fromAgents;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return { alerts: [], events: [], unread_count: 0 };
  }

  const [alertsRes, eventsRes] = await Promise.all([
    supabase
      .from('ravee_alerts')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('ravee_alert_events')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(60),
  ]);

  const alerts = ((alertsRes.data ?? []) as RwaAlert[]);
  const events = ((eventsRes.data ?? []) as RwaAlertEvent[]);
  const unread_count = events.reduce((acc, e) => acc + (e.read ? 0 : 1), 0);
  return { alerts, events, unread_count };
}

export async function createAlertApi(
  body: CreateAlertRequest,
  fallbackAsset?: { symbol: string; name: string; underlying_ticker: string | null }
): Promise<RwaAlert> {
  try {
    const res = await requestAgentsJson<{ alert?: RwaAlert; error?: string }>(
      '/api/alerts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      8000
    );
    if (res.ok && res.data?.alert) {
      return res.data.alert;
    }
    if (res.status >= 400 && res.status < 500 && res.data?.error) {
      throw new Error(res.data.error);
    }
  } catch (err) {
    // Fall through to Supabase direct insert only on network/server failure
    if (err instanceof Error && !err.message.includes('Could not reach') && !err.message.includes('timed out')) {
      throw err;
    }
  }

  const supabase = getSupabaseClient();
  if (!supabase || !fallbackAsset) {
    throw new Error('Could not create alert. Please try again.');
  }

  const { data, error } = await supabase
    .from('ravee_alerts')
    .insert({
      owner_id: body.owner_id,
      coingecko_id: body.coingecko_id,
      symbol: fallbackAsset.symbol,
      asset_name: fallbackAsset.name,
      underlying_ticker: fallbackAsset.underlying_ticker,
      kind: body.kind,
      threshold: body.kind === 'news_impact' ? null : (body.threshold ?? null),
      status: 'active',
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to save alert.');
  }
  return data as RwaAlert;
}

export async function updateAlertStatusApi(
  alertId: string,
  ownerId: string,
  status: Extract<AlertStatus, 'active' | 'paused'>
): Promise<RwaAlert> {
  try {
    const res = await requestAgentsJson<{ alert?: RwaAlert; error?: string }>(
      `/api/alerts/${encodeURIComponent(alertId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner_id: ownerId, status }),
      },
      8000
    );
    if (res.ok && res.data?.alert) return res.data.alert;
  } catch {
    // fallback to Supabase
  }

  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Could not update alert.');
  const { data, error } = await supabase
    .from('ravee_alerts')
    .update({ status })
    .eq('id', alertId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message ?? 'Failed to update alert.');
  return data as RwaAlert;
}

export async function deleteAlertApi(alertId: string, ownerId: string): Promise<void> {
  try {
    const res = await requestAgentsJson<{ deleted?: boolean }>(
      `/api/alerts/${encodeURIComponent(alertId)}?owner=${encodeURIComponent(ownerId)}`,
      { method: 'DELETE' },
      8000
    );
    if (res.ok) return;
  } catch {
    // fallback to Supabase
  }

  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase
    .from('ravee_alerts')
    .delete()
    .eq('id', alertId)
    .eq('owner_id', ownerId);
}

export async function markAlertEventsReadApi(
  ownerId: string,
  eventId?: string
): Promise<void> {
  try {
    const res = await requestAgentsJson<{ ok?: boolean }>(
      '/api/alerts/events/read',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner_id: ownerId, event_id: eventId }),
      },
      8000
    );
    if (res.ok) return;
  } catch {
    // fallback to Supabase
  }

  const supabase = getSupabaseClient();
  if (!supabase) return;
  let query = supabase
    .from('ravee_alert_events')
    .update({ read: true })
    .eq('owner_id', ownerId)
    .eq('read', false);
  if (eventId) query = query.eq('id', eventId);
  await query;
}

export async function claimGuestAlertsApi(
  fromOwnerId: string,
  toOwnerId: string
): Promise<void> {
  try {
    await requestAgentsJson<{ migrated_alerts?: number }>(
      '/api/alerts/claim',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from_owner_id: fromOwnerId, to_owner_id: toOwnerId }),
      },
      8000
    );
  } catch {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await Promise.all([
      supabase.from('ravee_alerts').update({ owner_id: toOwnerId }).eq('owner_id', fromOwnerId),
      supabase
        .from('ravee_alert_events')
        .update({ owner_id: toOwnerId })
        .eq('owner_id', fromOwnerId),
    ]);
  }
}
