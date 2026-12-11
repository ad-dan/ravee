export function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    'https://ravee.app';

  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export const SITE_NAME = 'Ravee';
export const DEFAULT_TITLE = 'Ravee · Solana Real-World Markets';
export const DEFAULT_DESCRIPTION =
  'Track and trade tokenized US stocks, ETFs, treasuries, and gold on Solana 24/7. Compare multi-issuer spreads, DEX pool liquidity, curated baskets, and Kamino borrow markets.';

export const SEO_KEYWORDS = [
  'Ravee',
  'Solana RWA',
  'Solana real-world assets',
  'tokenized stocks Solana',
  'tokenized ETFs Solana',
  'tokenized treasuries Solana',
  'tokenized gold Solana',
  'xStocks',
  'Ondo Finance Solana',
  'Jupiter RWA swap',
  'Kamino RWA leverage',
  'Solana DEX liquidity',
  'CoinGecko RWA',
  '24/7 stock trading Solana',
];
