import type { RwaAsset } from './types.js';

export interface CleanAssetDisplay {
  displayName: string;
  displaySymbol: string;
  providerShort: string;
  rawSymbol: string;
}

export interface GroupedRwaAsset {
  key: string;
  primary: RwaAsset;
  providers: RwaAsset[];
  cheaperAlternative: { asset: RwaAsset; savePct: number } | null;
  totalLiquidityUsd: number;
  totalMarketCap: number;
}

const PROVIDER_SHORT_MAP: Record<string, string> = {
  'Backed xStocks': 'Backed',
  'Ondo Finance': 'Ondo',
  'Remora Markets': 'Remora',
  'Tether Gold': 'Tether',
  'BlackRock / Securitize': 'BlackRock',
  'Circle / Hashnote': 'Circle',
  'Franklin Templeton': 'Franklin',
  'Backpack Securities': 'Backpack',
  Securitize: 'Securitize',
};

function extractProviderFromName(name?: string): string | null {
  if (!name) return null;
  const match = name.match(/\(([^)]+)\)/);
  if (!match) return null;
  const cleaned = match[1]
    .replace(/\b(?:Tokenized\s+Stock|Tokenized\s+ETF|Tokenized|Securities|Finance|Markets|xStocks?)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  return PROVIDER_SHORT_MAP[cleaned] ?? cleaned;
}

export function getShortProviderName(
  issuer: string,
  fallbackSymbol?: string,
  assetName?: string
): string {
  if (issuer === 'Solana RWA') {
    const fromName = extractProviderFromName(assetName);
    if (fromName) return fromName;
    if (fallbackSymbol) return fallbackSymbol.toUpperCase();
  }
  return PROVIDER_SHORT_MAP[issuer] ?? issuer;
}

export function getAssetRouteSlug(
  asset: Pick<RwaAsset, 'coingecko_id' | 'symbol' | 'underlying_ticker' | 'category'>
): string {
  if (asset.category === 'treasuries') {
    const sym = asset.symbol.trim().toLowerCase();
    if (/^[a-z0-9-]+$/.test(sym)) return sym;
    return asset.coingecko_id;
  }
  const ticker = asset.underlying_ticker?.trim().toLowerCase();
  if (ticker && ticker !== 'ust' && /^[a-z0-9-]+$/.test(ticker)) {
    return ticker;
  }
  return asset.coingecko_id;
}

export function getCleanAssetDisplay(
  asset: Pick<RwaAsset, 'name' | 'symbol' | 'underlying_ticker' | 'category' | 'issuer'>
): CleanAssetDisplay {
  const rawSymbol = asset.symbol.toUpperCase();
  const providerShort = getShortProviderName(asset.issuer, rawSymbol, asset.name);

  // Treasuries keep their real fund names/symbols (USDY, OUSG, BUIDL, USYC)
  if (asset.category === 'treasuries') {
    const cleaned = asset.name
      .replace(/\s*\(Ondo Tokenized[^)]*\)/gi, '')
      .replace(/\s*\(Tokenized[^)]*\)/gi, '')
      .trim();
    return {
      displayName: cleaned || asset.name,
      displaySymbol: rawSymbol,
      providerShort,
      rawSymbol,
    };
  }

  // Gold commodities
  if (asset.underlying_ticker?.toUpperCase() === 'XAU') {
    return {
      displayName: 'Gold',
      displaySymbol: 'XAU',
      providerShort,
      rawSymbol,
    };
  }

  // Strip wrapper jargon and issuer parentheticals from stocks & ETFs
  let cleaned = asset.name
    .replace(/\s*\(Ondo Tokenized[^)]*\)/gi, '')
    .replace(/\s*\(Tokenized[^)]*\)/gi, '')
    .replace(/\s*\(Backpack Securities\)/gi, '')
    .replace(/\s*\(Backed[^)]*\)/gi, '')
    .replace(/\s*\(Remora[^)]*\)/gi, '')
    .replace(/\s+Ondo Tokenized(?:\s+(?:Stock|ETF))?/gi, '')
    .replace(/\s+Tokenized(?:\s+(?:Stock|ETF))?/gi, '')
    .replace(/\s+xStock\b/gi, '')
    .replace(/\s+rStock\b/gi, '')
    .replace(/\s+xETF\b/gi, '')
    .replace(/\s+dStock\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Friendly normalization for common ETF abbreviations
  if (/^SP500$/i.test(cleaned)) cleaned = 'S&P 500';
  if (/^QQQ$/i.test(cleaned)) cleaned = 'Nasdaq 100 (QQQ)';

  const displaySymbol =
    asset.underlying_ticker && asset.underlying_ticker.toUpperCase() !== 'UST'
      ? asset.underlying_ticker.toUpperCase()
      : rawSymbol;

  return {
    displayName: cleaned || displaySymbol,
    displaySymbol,
    providerShort,
    rawSymbol,
  };
}

function providerScore(a: RwaAsset): number {
  const hasPrice = a.price_usd !== null && a.price_usd > 0 ? 1 : 0;
  const liq = a.dex_liquidity_usd ?? 0;
  const mc = a.market_cap ?? 0;
  // Prefer valid live price, then deepest Solana DEX liquidity, then market cap
  return hasPrice * 1e15 + liq * 100 + mc;
}

export function groupAssetsByUnderlying(assets: RwaAsset[]): GroupedRwaAsset[] {
  const buckets = new Map<string, RwaAsset[]>();
  const ungrouped: RwaAsset[] = [];

  for (const asset of assets) {
    const ticker = asset.underlying_ticker?.trim().toUpperCase();
    // Never merge treasuries (different yields/NAVs) or assets without underlying_ticker
    if (!ticker || ticker === 'UST' || asset.category === 'treasuries') {
      ungrouped.push(asset);
      continue;
    }
    const key = `${asset.category}:${ticker}`;
    const list = buckets.get(key) ?? [];
    list.push(asset);
    buckets.set(key, list);
  }

  const results: GroupedRwaAsset[] = [];

  for (const [key, items] of buckets.entries()) {
    // Sort by best provider score so anchor is the deepest-liquidity valid token
    const sorted = [...items].sort((a, b) => providerScore(b) - providerScore(a));
    const anchor = sorted[0];
    const anchorPrice = anchor.price_usd;

    const matched: RwaAsset[] = [anchor];
    const outliers: RwaAsset[] = [];

    for (let i = 1; i < sorted.length; i++) {
      const candidate = sorted[i];
      const p = candidate.price_usd;
      // Price-sanity guard: only group if prices are within 15% of the anchor
      if (
        anchorPrice &&
        anchorPrice > 0 &&
        p &&
        p > 0 &&
        Math.abs(p - anchorPrice) / anchorPrice <= 0.15
      ) {
        matched.push(candidate);
      } else {
        outliers.push(candidate);
      }
    }

    results.push(buildGroup(key, matched));
    for (const out of outliers) {
      results.push(buildGroup(out.coingecko_id, [out]));
    }
  }

  for (const asset of ungrouped) {
    results.push(buildGroup(asset.coingecko_id, [asset]));
  }

  return results;
}

function buildGroup(key: string, providers: RwaAsset[]): GroupedRwaAsset {
  const primary = providers[0];
  let cheaperAlternative: { asset: RwaAsset; savePct: number } | null = null;

  if (providers.length > 1 && primary.price_usd && primary.price_usd > 0) {
    // Look for a liquid sibling provider (>= $25K DEX liquidity) that is cheaper by >0.05%
    for (const peer of providers.slice(1)) {
      if (
        peer.price_usd &&
        peer.price_usd > 0 &&
        (peer.dex_liquidity_usd ?? 0) >= 25_000 &&
        peer.price_usd < primary.price_usd
      ) {
        const savePct = ((primary.price_usd - peer.price_usd) / primary.price_usd) * 100;
        if (
          savePct >= 0.05 &&
          (!cheaperAlternative || savePct > cheaperAlternative.savePct)
        ) {
          cheaperAlternative = { asset: peer, savePct };
        }
      }
    }
  }

  const totalLiquidityUsd = providers.reduce(
    (sum, p) => sum + (p.dex_liquidity_usd ?? 0),
    0
  );
  const totalMarketCap = providers.reduce((sum, p) => sum + (p.market_cap ?? 0), 0);

  return {
    key,
    primary,
    providers,
    cheaperAlternative,
    totalLiquidityUsd,
    totalMarketCap,
  };
}
