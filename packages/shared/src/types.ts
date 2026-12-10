export type RwaCategory = 'stocks' | 'etfs' | 'treasuries' | 'commodities';

export interface RwaAsset {
  coingecko_id: string;
  symbol: string;
  name: string;
  solana_mint: string;
  category: RwaCategory;
  issuer: string;
  underlying_ticker: string | null;
  image_url: string | null;
  price_usd: number | null;
  price_change_1h: number | null;
  price_change_24h: number | null;
  price_change_7d: number | null;
  market_cap: number | null;
  volume_24h: number | null;
  circulating_supply: number | null;
  dex_liquidity_usd: number | null;
  dex_volume_24h: number | null;
  top_pool_address: string | null;
  top_dex_name: string | null;
  sparkline_7d: number[];
  categories: string[];
  last_synced_at: string;
}

export type PulseKind = 'brief' | 'alert' | 'spread' | 'news';
export type PulseSeverity = 'info' | 'notable' | 'high';

export interface RwaPulseItem {
  id: string;
  kind: PulseKind;
  severity: PulseSeverity;
  title: string;
  summary: string;
  body: string;
  related_asset_ids: string[];
  metrics: Record<string, unknown>;
  created_at: string;
}

export interface RwaWatchlistItem {
  id: string;
  wallet_address: string;
  coingecko_id: string;
  created_at: string;
}

export interface CopilotMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CopilotCitation {
  coingecko_id: string;
  symbol: string;
  name: string;
  price_usd: number | null;
  price_change_24h: number | null;
  dex_liquidity_usd: number | null;
}

export interface CopilotResponse {
  reply: string;
  citations: CopilotCitation[];
  generated_at: string;
}

export interface RwaMarketOverview {
  total_assets: number;
  total_market_cap: number;
  total_volume_24h: number;
  total_dex_liquidity: number;
  by_category: Record<
    RwaCategory,
    {
      count: number;
      market_cap: number;
      volume_24h: number;
      avg_change_24h: number;
    }
  >;
  last_synced_at: string | null;
}

export function inferIssuerAndUnderlying(
  symbol: string,
  name: string,
  categories: string[]
): { issuer: string; underlying_ticker: string | null } {
  const sym = symbol.toUpperCase();
  const lowerName = name.toLowerCase();

  // Gold / Silver commodities
  if (
    categories.includes('tokenized-gold') ||
    sym === 'PAXG' ||
    sym === 'XAUT' ||
    sym === 'XAUT0' ||
    sym === 'XAUM' ||
    sym === 'VNXAU' ||
    sym === 'DGLD' ||
    lowerName.includes('gold')
  ) {
    let issuer = 'Tokenized Commodity';
    if (sym === 'PAXG' || lowerName.includes('pax')) issuer = 'Paxos';
    else if (sym.startsWith('XAUT') || lowerName.includes('tether')) issuer = 'Tether Gold';
    else if (sym === 'XAUM' || lowerName.includes('matrixdock')) issuer = 'Matrixdock';
    else if (sym === 'VNXAU' || lowerName.includes('vnx')) issuer = 'VNX';
    else if (sym === 'DGLD') issuer = 'DGLD';
    return { issuer, underlying_ticker: 'XAU' };
  }

  // Treasuries
  if (categories.includes('tokenized-treasuries')) {
    let issuer = 'Treasury Issuer';
    if (sym === 'USDY' || sym === 'OUSG' || lowerName.includes('ondo')) issuer = 'Ondo Finance';
    else if (sym === 'BUIDL' || lowerName.includes('blackrock')) issuer = 'BlackRock / Securitize';
    else if (sym === 'USYC' || lowerName.includes('hashnote') || lowerName.includes('circle')) issuer = 'Circle / Hashnote';
    else if (sym === 'USTB' || lowerName.includes('superstate')) issuer = 'Superstate';
    else if (lowerName.includes('franklin') || sym === 'BENJI') issuer = 'Franklin Templeton';
    return { issuer, underlying_ticker: 'UST' };
  }

  // Ondo tokenized equities/ETFs (typically end in ON, e.g. SPYON, QQQON, NVDAON, CRCLON)
  if (categories.includes('ondo-tokenized-assets') || lowerName.includes('ondo tokenized')) {
    const underlying = sym.endsWith('ON') && sym.length > 2 ? sym.slice(0, -2) : sym;
    return { issuer: 'Ondo Finance', underlying_ticker: underlying };
  }

  // BackedFi xStocks (typically end in X, e.g. NVDAX, SPYX, TSLAX)
  if (categories.includes('xstocks-ecosystem') || lowerName.includes('xstock')) {
    const underlying = sym.endsWith('X') && sym.length > 2 ? sym.slice(0, -1) : sym;
    return { issuer: 'Backed xStocks', underlying_ticker: underlying };
  }

  // Remora Markets rStocks (typically end in R, e.g. NVDAR)
  if (categories.includes('remora-markets-tokenized-rstocks') || lowerName.includes('remora')) {
    const underlying = sym.endsWith('R') && sym.length > 2 ? sym.slice(0, -1) : sym;
    return { issuer: 'Remora Markets', underlying_ticker: underlying };
  }

  return { issuer: 'Solana RWA', underlying_ticker: sym };
}
