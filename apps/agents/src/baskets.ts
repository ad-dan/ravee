import crypto from 'node:crypto';
import type {
  BasketLeg,
  CreateBasketRequest,
  EnrichedBasket,
  EnrichedBasketLeg,
  RwaAsset,
  RwaCategory,
} from '@ravee/shared';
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
