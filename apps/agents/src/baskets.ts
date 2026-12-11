import crypto from 'node:crypto';
import type {
  BasketLeg,
  CreateBasketRequest,
  EnrichedBasket,
  EnrichedBasketLeg,
  RwaAsset,
  RwaAssetNewsItem,
  RwaAssetTechnicals,
  RwaCategory,
  RwaPredictionMarket,
} from '@ravee/shared';
import { fetchCoinMarketChart } from './coingecko.js';

type BasketChartResponse = Awaited<ReturnType<typeof fetchCoinMarketChart>>;
import { computeAssetTechnicals } from './technicals.js';
import { fetchRelatedPredictions } from './predictions.js';
import { fetchRelatedNews } from './asset-news.js';
import { mapWithConcurrency } from './cache.js';
import { getAssetsSnapshot } from './store.js';
import { supabase } from './supabase.js';

interface CuratedBasketSpec {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  targets: Array<{
    /** Preferred underlying tickers or symbol fragments in priority order */
    tickers: string[];
    fallbackCategory: RwaCategory;
    weight_pct: number;
  }>;
}

const CURATED_BASKET_SPECS: CuratedBasketSpec[] = [
  {
    id: 'curated-all-weather',
    slug: 'all-weather',
    name: 'All-Weather RWA',
    tagline: 'Balanced equities, treasuries, and gold',
    description:
      'Classic multi-asset macro allocation on Solana: tokenized S&P 500 and Nasdaq-100 for growth, US Treasuries for stability, and tokenized Gold as an inflation hedge.',
    targets: [
      { tickers: ['SPY', 'IVV', 'VOO'], fallbackCategory: 'etfs', weight_pct: 35 },
      { tickers: ['USDY', 'USYC', 'USTB', 'OUSG', 'UST'], fallbackCategory: 'treasuries', weight_pct: 30 },
      { tickers: ['XAU', 'PAXG', 'XAUT'], fallbackCategory: 'commodities', weight_pct: 20 },
      { tickers: ['QQQ'], fallbackCategory: 'etfs', weight_pct: 15 },
    ],
  },
  {
    id: 'curated-mag-7',
    slug: 'mag-7',
    name: 'Tokenized Mag 7',
    tagline: 'US mega-cap tech on Solana 24/7',
    description:
      'Equal-tilted exposure to America’s largest technology leaders—auto-routed to the deepest-liquidity Solana issuer for each ticker.',
    targets: [
      { tickers: ['NVDA'], fallbackCategory: 'stocks', weight_pct: 20 },
      { tickers: ['AAPL'], fallbackCategory: 'stocks', weight_pct: 15 },
      { tickers: ['MSFT'], fallbackCategory: 'stocks', weight_pct: 15 },
      { tickers: ['TSLA'], fallbackCategory: 'stocks', weight_pct: 15 },
      { tickers: ['AMZN'], fallbackCategory: 'stocks', weight_pct: 12 },
      { tickers: ['GOOGL', 'GOOG'], fallbackCategory: 'stocks', weight_pct: 12 },
      { tickers: ['META'], fallbackCategory: 'stocks', weight_pct: 11 },
    ],
  },
  {
    id: 'curated-inflation-shield',
    slug: 'inflation-shield',
    name: 'Inflation Shield',
    tagline: 'Hard commodities + T-Bill cash flow',
    description:
      'Defensive hard-asset basket pairing tokenized Gold and broad commodities with liquid on-chain US Treasury yield.',
    targets: [
      { tickers: ['XAU', 'PAXG', 'XAUT'], fallbackCategory: 'commodities', weight_pct: 45 },
      { tickers: ['USDY', 'USYC', 'USTB', 'UST'], fallbackCategory: 'treasuries', weight_pct: 35 },
      { tickers: ['SLV', 'GLD', 'XAG'], fallbackCategory: 'commodities', weight_pct: 20 },
    ],
  },
  {
    id: 'curated-ai-compute',
    slug: 'ai-compute',
    name: 'AI & Compute Leaders',
    tagline: 'Semiconductors, cloud hyperscalers & QQQ',
    description:
      'High-conviction AI infrastructure basket combining semiconductor leaders, cloud platforms, and Nasdaq-100 tech exposure.',
    targets: [
      { tickers: ['NVDA'], fallbackCategory: 'stocks', weight_pct: 30 },
      { tickers: ['MSFT'], fallbackCategory: 'stocks', weight_pct: 25 },
      { tickers: ['GOOGL', 'GOOG'], fallbackCategory: 'stocks', weight_pct: 20 },
      { tickers: ['QQQ'], fallbackCategory: 'etfs', weight_pct: 15 },
      { tickers: ['TSLA'], fallbackCategory: 'stocks', weight_pct: 10 },
    ],
  },
  {
    id: 'curated-index-core',
    slug: 'index-core',
    name: 'US Index Core',
    tagline: 'Passive S&P 500 + Nasdaq-100 + T-Bills',
    description:
      'Set-and-forget core index portfolio combining broad US equity indices with a liquid Treasury reserve.',
    targets: [
      { tickers: ['SPY', 'IVV', 'VOO'], fallbackCategory: 'etfs', weight_pct: 50 },
      { tickers: ['QQQ'], fallbackCategory: 'etfs', weight_pct: 30 },
      { tickers: ['USDY', 'USYC', 'USTB', 'UST'], fallbackCategory: 'treasuries', weight_pct: 20 },
    ],
  },
];

interface CustomBasketRow {
  id: string;
  wallet_address: string;
  name: string;
  description: string;
  legs: BasketLeg[];
  created_at: string;
}

// In-memory fallback if Supabase migration 002_ravee_baskets hasn't been applied yet
const memoryCustomBaskets = new Map<string, CustomBasketRow>();

function pickBestAssetForTickers(
  assets: RwaAsset[],
  tickers: string[],
  fallbackCategory: RwaCategory,
  usedIds: Set<string>
): RwaAsset | null {
  const rank = (a: RwaAsset) =>
    (a.dex_liquidity_usd ?? 0) * 10 + (a.volume_24h ?? 0) + (a.market_cap ?? 0) * 0.001;

  for (const ticker of tickers) {
    const upper = ticker.toUpperCase();
    const candidates = assets
      .filter((a) => {
        if (usedIds.has(a.coingecko_id)) return false;
        if (!a.price_usd || a.price_usd <= 0) return false;
        const sym = a.symbol.toUpperCase();
        const und = a.underlying_ticker?.toUpperCase() ?? '';
        return und === upper || sym === upper || sym === `${upper}X` || sym === `${upper}ON`;
      })
      .sort((a, b) => rank(b) - rank(a));

    if (candidates[0]) return candidates[0];
  }

  // Fallback to top liquid asset in category not yet used
  const fallback = assets
    .filter(
      (a) =>
        !usedIds.has(a.coingecko_id) &&
        a.category === fallbackCategory &&
        a.price_usd &&
        a.price_usd > 0
    )
    .sort((a, b) => rank(b) - rank(a))[0];

  return fallback ?? null;
}

function enrichBasket(
  meta: {
    id: string;
    slug: string;
    name: string;
    tagline: string;
    description: string;
    kind: 'curated' | 'custom';
    wallet_address: string | null;
    created_at: string;
  },
  rawLegs: EnrichedBasketLeg[]
): EnrichedBasket | null {
  if (rawLegs.length === 0) return null;

  // Normalize weights to sum cleanly to 100
  const totalWeight = rawLegs.reduce((sum, l) => sum + l.weight_pct, 0);
  if (totalWeight <= 0) return null;

  const legs = rawLegs.map((l) => ({
    ...l,
    weight_pct: Number(((l.weight_pct / totalWeight) * 100).toFixed(2)),
  }));

  let sum24h = 0;
  let weight24h = 0;
  let sum7d = 0;
  let weight7d = 0;
  let liqSum = 0;
  let minLiq = Infinity;
  const catWeights: Record<RwaCategory, number> = {
    stocks: 0,
    etfs: 0,
    treasuries: 0,
    commodities: 0,
  };

  for (const leg of legs) {
    const w = leg.weight_pct / 100;
    if (typeof leg.asset.price_change_24h === 'number' && Number.isFinite(leg.asset.price_change_24h)) {
      sum24h += leg.asset.price_change_24h * w;
      weight24h += w;
    }
    if (typeof leg.asset.price_change_7d === 'number' && Number.isFinite(leg.asset.price_change_7d)) {
      sum7d += leg.asset.price_change_7d * w;
      weight7d += w;
    }
    const liq = leg.asset.dex_liquidity_usd ?? 0;
    liqSum += liq * w;
    if (liq < minLiq) minLiq = liq;
    catWeights[leg.asset.category] += leg.weight_pct;
  }

  // Composite normalized 7d sparkline (base 100)
  const sparkSteps = 32;
  const validSparkLegs = legs.filter(
    (l) => Array.isArray(l.asset.sparkline_7d) && l.asset.sparkline_7d.length >= 2
  );
  const sparkline_7d: number[] = [];
  if (validSparkLegs.length > 0) {
    const sparkWeightTotal = validSparkLegs.reduce((s, l) => s + l.weight_pct, 0);
    for (let i = 0; i < sparkSteps; i++) {
      const ratio = i / (sparkSteps - 1);
      let indexVal = 0;
      for (const leg of validSparkLegs) {
        const sp = leg.asset.sparkline_7d;
        const base = sp[0];
        const idx = Math.min(sp.length - 1, Math.round(ratio * (sp.length - 1)));
        const cur = sp[idx];
        const normalized = base > 0 && Number.isFinite(cur) ? (cur / base) * 100 : 100;
        indexVal += normalized * (leg.weight_pct / sparkWeightTotal);
      }
      sparkline_7d.push(Number(indexVal.toFixed(4)));
    }
  }

  const category_breakdown = (Object.keys(catWeights) as RwaCategory[])
    .map((category) => ({
      category,
      weight_pct: Number(catWeights[category].toFixed(1)),
    }))
    .filter((c) => c.weight_pct > 0)
    .sort((a, b) => b.weight_pct - a.weight_pct);

  return {
    ...meta,
    legs,
    change_24h: weight24h > 0 ? Number((sum24h / weight24h).toFixed(2)) : null,
    change_7d: weight7d > 0 ? Number((sum7d / weight7d).toFixed(2)) : null,
    avg_liquidity_usd: Math.round(liqSum),
    min_liquidity_usd: Number.isFinite(minLiq) ? Math.round(minLiq) : 0,
    sparkline_7d,
    category_breakdown,
  };
}

function buildCuratedBaskets(assets: RwaAsset[]): EnrichedBasket[] {
  const results: EnrichedBasket[] = [];
  const createdAt = '2026-12-01T00:00:00.000Z';

  for (const spec of CURATED_BASKET_SPECS) {
    const usedIds = new Set<string>();
    const resolvedLegs: EnrichedBasketLeg[] = [];

    for (const target of spec.targets) {
      const match = pickBestAssetForTickers(
        assets,
        target.tickers,
        target.fallbackCategory,
        usedIds
      );
      if (match) {
        usedIds.add(match.coingecko_id);
        resolvedLegs.push({
          coingecko_id: match.coingecko_id,
          weight_pct: target.weight_pct,
          asset: match,
        });
      }
    }

    const enriched = enrichBasket(
      {
        id: spec.id,
        slug: spec.slug,
        name: spec.name,
        tagline: spec.tagline,
        description: spec.description,
        kind: 'curated',
        wallet_address: null,
        created_at: createdAt,
      },
      resolvedLegs
    );
    if (enriched) results.push(enriched);
  }

  return results;
}

async function fetchCustomBasketRows(walletAddress?: string): Promise<CustomBasketRow[]> {
  try {
    let query = supabase
      .from('ravee_baskets')
      .select('id, wallet_address, name, description, legs, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (walletAddress) {
      query = query.eq('wallet_address', walletAddress);
    }

    const { data, error } = await query;
    if (error) {
      throw error;
    }
    return (data ?? []) as CustomBasketRow[];
  } catch {
    const rows = Array.from(memoryCustomBaskets.values());
    return walletAddress
      ? rows.filter((r) => r.wallet_address === walletAddress)
      : rows;
  }
}

export async function listBaskets(walletAddress?: string): Promise<EnrichedBasket[]> {
  const snap = await getAssetsSnapshot();
  const curated = buildCuratedBaskets(snap.assets);

  const customRows = walletAddress ? await fetchCustomBasketRows(walletAddress) : [];
  const custom: EnrichedBasket[] = [];

  for (const row of customRows) {
    const legs: EnrichedBasketLeg[] = [];
    const rawLegs = Array.isArray(row.legs) ? row.legs : [];
    for (const leg of rawLegs) {
      const asset = snap.byId.get(leg.coingecko_id);
      if (asset && leg.weight_pct > 0) {
        legs.push({
          coingecko_id: asset.coingecko_id,
          weight_pct: leg.weight_pct,
          asset,
        });
      }
    }
    const enriched = enrichBasket(
      {
        id: row.id,
        slug: row.id,
        name: row.name,
        tagline: `Custom basket · ${legs.length} assets`,
        description: row.description || `Custom Solana RWA basket with ${legs.length} constituents.`,
        kind: 'custom',
        wallet_address: row.wallet_address,
        created_at: row.created_at,
      },
      legs
    );
    if (enriched) custom.push(enriched);
  }

  return [...custom, ...curated];
}

export async function getBasketById(idOrSlug: string): Promise<EnrichedBasket | null> {
  const snap = await getAssetsSnapshot();
  const curated = buildCuratedBaskets(snap.assets);
  const foundCurated = curated.find((b) => b.id === idOrSlug || b.slug === idOrSlug);
  if (foundCurated) return foundCurated;

  let row: CustomBasketRow | null = null;
  try {
    const { data, error } = await supabase
      .from('ravee_baskets')
      .select('id, wallet_address, name, description, legs, created_at')
      .eq('id', idOrSlug)
      .maybeSingle();
    if (!error && data) {
      row = data as CustomBasketRow;
    }
  } catch {
    row = memoryCustomBaskets.get(idOrSlug) ?? null;
  }

  if (!row) {
    row = memoryCustomBaskets.get(idOrSlug) ?? null;
  }
  if (!row) return null;

  const legs: EnrichedBasketLeg[] = [];
  for (const leg of Array.isArray(row.legs) ? row.legs : []) {
    const asset = snap.byId.get(leg.coingecko_id);
    if (asset && leg.weight_pct > 0) {
      legs.push({ coingecko_id: asset.coingecko_id, weight_pct: leg.weight_pct, asset });
    }
  }

  return enrichBasket(
    {
      id: row.id,
      slug: row.id,
      name: row.name,
      tagline: `Custom basket · ${legs.length} assets`,
      description: row.description || `Custom Solana RWA basket with ${legs.length} constituents.`,
      kind: 'custom',
      wallet_address: row.wallet_address,
      created_at: row.created_at,
    },
    legs
  );
}

export async function createCustomBasket(
  input: CreateBasketRequest
): Promise<EnrichedBasket> {
  const snap = await getAssetsSnapshot();
  const validLegs: EnrichedBasketLeg[] = [];
  const seen = new Set<string>();

  for (const leg of input.legs) {
    if (seen.has(leg.coingecko_id)) continue;
    const asset = snap.byId.get(leg.coingecko_id);
    if (asset && leg.weight_pct > 0) {
      seen.add(leg.coingecko_id);
      validLegs.push({
        coingecko_id: asset.coingecko_id,
        weight_pct: leg.weight_pct,
        asset,
      });
    }
  }

  if (validLegs.length < 2) {
    throw new Error('A basket must contain at least 2 valid Solana RWA assets.');
  }

  const totalW = validLegs.reduce((s, l) => s + l.weight_pct, 0);
  const normalizedLegs: BasketLeg[] = validLegs.map((l) => ({
    coingecko_id: l.coingecko_id,
    weight_pct: Number(((l.weight_pct / totalW) * 100).toFixed(2)),
  }));

  let row: CustomBasketRow;
  try {
    const { data, error } = await supabase
      .from('ravee_baskets')
      .insert({
        wallet_address: input.wallet_address,
        name: input.name.trim(),
        description: (input.description ?? '').trim(),
        legs: normalizedLegs,
      })
      .select('id, wallet_address, name, description, legs, created_at')
      .single();

    if (error || !data) {
      throw error ?? new Error('Insert failed');
    }
    row = data as CustomBasketRow;
  } catch {
    const id = crypto.randomUUID();
    row = {
      id,
      wallet_address: input.wallet_address,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      legs: normalizedLegs,
      created_at: new Date().toISOString(),
    };
    memoryCustomBaskets.set(id, row);
  }

  const enriched = enrichBasket(
    {
      id: row.id,
      slug: row.id,
      name: row.name,
      tagline: `Custom basket · ${validLegs.length} assets`,
      description: row.description || `Custom Solana RWA basket with ${validLegs.length} constituents.`,
      kind: 'custom',
      wallet_address: row.wallet_address,
      created_at: row.created_at,
    },
    validLegs
  );

  if (!enriched) {
    throw new Error('Failed to build basket preview.');
  }

  return enriched;
}

export async function deleteCustomBasket(
  id: string,
  walletAddress: string
): Promise<boolean> {
  memoryCustomBaskets.delete(id);
  try {
    const { error } = await supabase
      .from('ravee_baskets')
      .delete()
      .eq('id', id)
      .eq('wallet_address', walletAddress);
    if (error) return false;
    return true;
  } catch {
    return true;
  }
}

export async function getBasketChart(
  basket: EnrichedBasket,
  days: string
): Promise<BasketChartResponse> {
  const legCharts = await mapWithConcurrency(basket.legs, 3, async (leg) => {
    try {
      const chart = await fetchCoinMarketChart(leg.coingecko_id, days);
      return { leg, prices: chart.prices };
    } catch {
      return { leg, prices: [] as [number, number][] };
    }
  });

  const valid = legCharts.filter((c) => c.prices.length >= 2);
  if (valid.length === 0) {
    // Fallback to stored 7d composite sparkline
    const sp = basket.sparkline_7d ?? [];
    const now = Date.now();
    const spanMs = 7 * 24 * 60 * 60 * 1000;
    const step = sp.length > 1 ? spanMs / (sp.length - 1) : 3600_000;
    return {
      coingecko_id: basket.id,
      days,
      prices: sp.map((val, idx) => [Math.round(now - spanMs + idx * step), val]),
      market_caps: [],
      total_volumes: [],
      cached_at: new Date().toISOString(),
    };
  }

  // Use the longest series' timestamps as the common grid
  const ref = valid.reduce((best, cur) =>
    cur.prices.length > best.prices.length ? cur : best
  );
  const steps = Math.min(ref.prices.length, 96);
  const totalWeight = valid.reduce((s, v) => s + v.leg.weight_pct, 0);

  const compositePrices: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const ratio = steps > 1 ? i / (steps - 1) : 0;
    const refIdx = Math.min(ref.prices.length - 1, Math.round(ratio * (ref.prices.length - 1)));
    const ts = ref.prices[refIdx][0];

    let indexVal = 0;
    for (const item of valid) {
      const base = item.prices[0][1];
      const idx = Math.min(item.prices.length - 1, Math.round(ratio * (item.prices.length - 1)));
      const cur = item.prices[idx][1];
      const norm = base > 0 && Number.isFinite(cur) ? (cur / base) * 100 : 100;
      indexVal += norm * (item.leg.weight_pct / totalWeight);
    }
    compositePrices.push([ts, Number(indexVal.toFixed(4))]);
  }

  return {
    coingecko_id: basket.id,
    days,
    prices: compositePrices,
    market_caps: [],
    total_volumes: [],
    cached_at: new Date().toISOString(),
  };
}

export async function getBasketTechnicals(
  basket: EnrichedBasket
): Promise<RwaAssetTechnicals> {
  const results = await mapWithConcurrency(basket.legs, 3, async (leg) => {
    try {
      const tech = await computeAssetTechnicals(leg.coingecko_id);
      return { leg, tech };
    } catch {
      return { leg, tech: null as RwaAssetTechnicals | null };
    }
  });

  const weightedAvg = (getter: (t: RwaAssetTechnicals) => number | null): number | null => {
    let sum = 0;
    let wSum = 0;
    for (const r of results) {
      if (!r.tech) continue;
      const val = getter(r.tech);
      if (typeof val === 'number' && Number.isFinite(val)) {
        sum += val * r.leg.weight_pct;
        wSum += r.leg.weight_pct;
      }
    }
    return wSum > 0 ? Number((sum / wSum).toFixed(2)) : null;
  };

  const rsi_14 = weightedAvg((t) => t.rsi_14);
  const rsi_signal: RwaAssetTechnicals['rsi_signal'] =
    rsi_14 === null
      ? null
      : rsi_14 <= 32
        ? 'Oversold'
        : rsi_14 >= 68
          ? 'Overbought'
          : 'Neutral';

  const return_30d = weightedAvg((t) => t.return_30d);
  const return_1y = weightedAvg((t) => t.return_1y);
  const volatility_30d = weightedAvg((t) => t.volatility_30d);
  const volatility_label: RwaAssetTechnicals['volatility_label'] =
    volatility_30d === null
      ? null
      : volatility_30d < 18
        ? 'Low'
        : volatility_30d < 35
          ? 'Moderate'
          : 'High';

  const range_52w_pct = weightedAvg((t) => t.range_52w_pct);

  // Derive composite 365d/90d index range from 90d blended chart
  const chart90 = await getBasketChart(basket, '90').catch(() => null);
  const vals = (chart90?.prices ?? []).map((p) => p[1]).filter((v) => Number.isFinite(v));
  const low_52w = vals.length >= 2 ? Number(Math.min(...vals).toFixed(2)) : null;
  const high_52w = vals.length >= 2 ? Number(Math.max(...vals).toFixed(2)) : null;
  const latestVal = vals.length > 0 ? vals[vals.length - 1] : null;
  const computedRangePct =
    low_52w !== null && high_52w !== null && latestVal !== null && high_52w > low_52w
      ? Number((((latestVal - low_52w) / (high_52w - low_52w)) * 100).toFixed(1))
      : range_52w_pct;

  let bullishWeight = 0;
  let totalTrendWeight = 0;
  let minDays = Infinity;
  for (const r of results) {
    if (!r.tech) continue;
    if (r.tech.days_available > 0 && r.tech.days_available < minDays) {
      minDays = r.tech.days_available;
    }
    if (r.tech.trend_positive !== null) {
      totalTrendWeight += r.leg.weight_pct;
      if (r.tech.trend_positive) bullishWeight += r.leg.weight_pct;
    }
  }

  const trend_positive =
    totalTrendWeight > 0 ? bullishWeight / totalTrendWeight >= 0.5 : (return_30d ?? 0) >= 0;
  const trend_label =
    totalTrendWeight > 0
      ? bullishWeight / totalTrendWeight >= 0.65
        ? 'Broad Uptrend'
        : bullishWeight / totalTrendWeight <= 0.35
          ? 'Broad Downtrend'
          : 'Mixed Trend'
      : trend_positive
        ? 'Uptrend'
        : 'Downtrend';

  return {
    coingecko_id: basket.id,
    rsi_14,
    rsi_signal,
    sma_50: null,
    sma_200: null,
    trend_label,
    trend_positive,
    high_52w,
    low_52w,
    range_52w_pct: computedRangePct,
    return_30d,
    return_1y,
    volatility_30d,
    volatility_label,
    days_available: Number.isFinite(minDays) ? minDays : 90,
    computed_at: new Date().toISOString(),
  };
}

export async function getBasketPredictions(
  basket: EnrichedBasket
): Promise<RwaPredictionMarket[]> {
  const topLegs = [...basket.legs]
    .sort((a, b) => b.weight_pct - a.weight_pct)
    .slice(0, 3);

  const lists = await mapWithConcurrency(topLegs, 3, async (leg) => {
    try {
      return await fetchRelatedPredictions(leg.asset);
    } catch {
      return [] as RwaPredictionMarket[];
    }
  });

  const seen = new Set<string>();
  const merged: RwaPredictionMarket[] = [];
  for (const list of lists) {
    for (const pm of list) {
      if (seen.has(pm.market_id)) continue;
      seen.add(pm.market_id);
      merged.push(pm);
    }
  }

  return merged
    .sort((a, b) => {
      if (a.match_type !== b.match_type) {
        return a.match_type === 'direct' ? -1 : 1;
      }
      return b.volume_usd - a.volume_usd;
    })
    .slice(0, 4);
}

export async function getBasketNews(
  basket: EnrichedBasket
): Promise<RwaAssetNewsItem[]> {
  const topLegs = [...basket.legs]
    .sort((a, b) => b.weight_pct - a.weight_pct)
    .slice(0, 4);

  const lists = await mapWithConcurrency(topLegs, 2, async (leg) => {
    try {
      return await fetchRelatedNews(leg.asset);
    } catch {
      return [] as RwaAssetNewsItem[];
    }
  });

  const seen = new Set<string>();
  const merged: RwaAssetNewsItem[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = item.url || item.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }

  return merged
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .slice(0, 6);
}
