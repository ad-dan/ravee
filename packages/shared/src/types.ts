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
export type PulseSentiment = 'bullish' | 'bearish' | 'neutral';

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

export type AlertKind =
  | 'price_above'
  | 'price_below'
  | 'pct_move'
  | 'spread_gt'
  | 'news_impact';

export type AlertStatus = 'active' | 'triggered' | 'paused';

export interface RwaAlert {
  id: string;
  owner_id: string;
  coingecko_id: string;
  symbol: string;
  asset_name: string;
  underlying_ticker: string | null;
  kind: AlertKind;
  threshold: number | null;
  status: AlertStatus;
  trigger_count: number;
  last_triggered_at: string | null;
  last_trigger_summary: string | null;
  last_trigger_value: number | null;
  created_at: string;
}

export interface RwaAlertEvent {
  id: string;
  alert_id: string | null;
  owner_id: string;
  coingecko_id: string;
  symbol: string;
  asset_name: string;
  kind: AlertKind;
  severity: PulseSeverity;
  title: string;
  summary: string;
  metric_value: number | null;
  pulse_item_id: string | null;
  read: boolean;
  created_at: string;
}

export interface CreateAlertRequest {
  owner_id: string;
  coingecko_id: string;
  kind: AlertKind;
  threshold?: number | null;
}

export interface AlertsSnapshotResponse {
  alerts: RwaAlert[];
  events: RwaAlertEvent[];
  unread_count: number;
}

export interface CopilotMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CopilotPortfolioHolding {
  coingecko_id: string;
  symbol: string;
  name: string;
  category: RwaCategory;
  balance: number;
  value_usd: number;
}

export type CopilotIntent =
  | 'asset_compare'
  | 'spread_scan'
  | 'market_recap'
  | 'portfolio_check'
  | 'news_impact'
  | 'general';

export interface CopilotRequest {
  messages: CopilotMessage[];
  activeAssetId?: string;
  pulseItemId?: string;
  portfolio?: CopilotPortfolioHolding[];
}

export interface CopilotCitation {
  coingecko_id: string;
  symbol: string;
  name: string;
  issuer?: string;
  solana_mint?: string;
  price_usd: number | null;
  price_change_24h: number | null;
  dex_liquidity_usd: number | null;
}

export interface SwapOrderRequest {
  side: 'buy' | 'sell';
  assetMint: string;
  amountUi: number;
  taker?: string;
}

export interface SwapOrderResponse {
  inputMint: string;
  outputMint: string;
  inputDecimals: number;
  outputDecimals: number;
  inAmount: string;
  outAmount: string;
  inAmountUi: number;
  outAmountUi: number;
  inUsdValue: number | null;
  outUsdValue: number | null;
  priceImpactPct: number | null;
  slippageBps: number | null;
  gasless: boolean;
  router: string | null;
  swapType: string | null;
  routeLabels: string[];
  requestId: string | null;
  lastValidBlockHeight: string | number | null;
  transaction: string | null;
  error?: string;
}

export interface SwapExecuteRequest {
  signedTransaction: string;
  requestId: string;
  lastValidBlockHeight?: string | number | null;
}

export interface SwapExecuteResponse {
  status: 'Success' | 'Failed';
  signature: string | null;
  error?: string;
}

export type DcaFrequency = 'hourly' | 'daily' | 'weekly' | 'monthly';

export interface DcaCreateOrderRequest {
  user: string;
  assetMint: string;
  totalUsdcUi: number;
  numberOfOrders: number;
  intervalSeconds: number;
  minPrice?: number | null;
  maxPrice?: number | null;
}

export interface DcaCreateOrderResponse {
  requestId: string | null;
  transaction: string | null;
  inAmount: string;
  inAmountUi: number;
  perOrderUsdcUi: number;
  numberOfOrders: number;
  intervalSeconds: number;
  error?: string;
}

export interface DcaExecuteRequest {
  signedTransaction: string;
  requestId: string;
}

export interface DcaExecuteResponse {
  status: 'Success' | 'Failed';
  signature: string | null;
  error?: string;
}

export interface DcaCancelRequest {
  user: string;
  order: string;
}

export interface DcaCancelResponse {
  requestId: string | null;
  transaction: string | null;
  error?: string;
}

export interface DcaOrder {
  orderKey: string;
  userPubkey: string;
  inputMint: string;
  outputMint: string;
  inDepositedUi: number;
  inUsedUi: number;
  inLeftUi: number;
  outReceivedUi: number;
  inAmountPerCycleUi: number;
  cycleFrequencySeconds: number;
  totalOrders: number;
  completedOrders: number;
  status: 'active' | 'completed' | 'cancelled';
  createdAt: string | null;
  updatedAt: string | null;
  asset: {
    coingecko_id: string;
    symbol: string;
    name: string;
    issuer: string;
    image_url: string | null;
    price_usd: number | null;
  } | null;
}

export interface BasketLeg {
  coingecko_id: string;
  weight_pct: number;
}

export interface RwaBasket {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  kind: 'curated' | 'custom';
  wallet_address: string | null;
  legs: BasketLeg[];
  created_at: string;
}

export interface EnrichedBasketLeg {
  coingecko_id: string;
  weight_pct: number;
  asset: RwaAsset;
}

export interface EnrichedBasket {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  kind: 'curated' | 'custom';
  wallet_address: string | null;
  legs: EnrichedBasketLeg[];
  change_24h: number | null;
  change_7d: number | null;
  avg_liquidity_usd: number;
  min_liquidity_usd: number;
  sparkline_7d: number[];
  category_breakdown: Array<{
    category: RwaCategory;
    weight_pct: number;
  }>;
  created_at: string;
}

export interface CreateBasketRequest {
  wallet_address: string;
  name: string;
  description?: string;
  legs: BasketLeg[];
}

export interface KaminoLeverageMarket {
  id: string;
  marketName: string;
  marketPubkey: string;
  reservePubkey: string;
  collateralMint: string;
  collateralSymbol: string;
  debtSymbol: string;
  debtMint: string;
  maxLtv: number;
  liquidationLtv: number;
  maxLeverage: number;
  supplyApy: number;
  debtBorrowApy: number;
  totalSupplyUsd: number;
  availableBorrowUsd: number;
  bestRateForUnderlying: boolean;
  kaminoUrl: string;
  asset: RwaAsset;
}

export interface KaminoUserPosition {
  obligationAddress: string;
  marketName: string;
  marketPubkey: string;
  collateralSymbol: string;
  collateralUsd: number;
  debtSymbol: string;
  debtUsd: number;
  ltvPct: number;
  liquidationLtvPct: number;
  healthFactor: number | null;
  kaminoUrl: string;
}

export interface CopilotResponse {
  reply: string;
  citations: CopilotCitation[];
  intent?: CopilotIntent;
  generated_at: string;
}

export interface RwaPredictionMarket {
  event_id: string;
  market_id: string;
  title: string;
  outcome_label: string | null;
  yes_pct: number;
  no_pct: number;
  volume_usd: number;
  venue: string;
  url: string;
  match_type: 'direct' | 'macro';
}

export interface RwaAssetNewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  published_at: string;
}

export interface RwaAssetTechnicals {
  coingecko_id: string;
  rsi_14: number | null;
  rsi_signal: 'Oversold' | 'Neutral' | 'Overbought' | null;
  sma_50: number | null;
  sma_200: number | null;
  trend_label: string | null;
  trend_positive: boolean | null;
  high_52w: number | null;
  low_52w: number | null;
  range_52w_pct: number | null;
  return_30d: number | null;
  return_1y: number | null;
  volatility_30d: number | null;
  volatility_label: 'Low' | 'Moderate' | 'High' | null;
  days_available: number;
  computed_at: string;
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
