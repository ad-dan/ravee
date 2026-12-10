import type { RwaCategory } from '@ravee/shared';

export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value >= 1000) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
  if (value >= 1) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
  if (value >= 0.01) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    }).format(value);
  }
  return `$${value.toFixed(6)}`;
}

export function formatCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) {
    return '—';
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatPercent(
  value: number | null | undefined,
  opts?: { showPlus?: boolean; decimals?: number }
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const decimals = opts?.decimals ?? 2;
  const showPlus = opts?.showPlus ?? true;
  const prefix = value > 0 && showPlus ? '+' : '';
  return `${prefix}${value.toFixed(decimals)}%`;
}

export function formatBps(deltaRatio: number): string {
  const bps = Math.round(deltaRatio * 10000);
  if (bps === 0) return '0 bps';
  return `${bps > 0 ? '+' : ''}${bps} bps`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(value);
}

export function shortAddress(address: string, chars = 4): string {
  if (!address) return '';
  if (address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}

export function getLiquidityLevel(liquidityUsd: number | null | undefined): 0 | 1 | 2 | 3 | 4 {
  if (!liquidityUsd || liquidityUsd <= 0) return 0;
  if (liquidityUsd >= 1_000_000) return 4;
  if (liquidityUsd >= 250_000) return 3;
  if (liquidityUsd >= 50_000) return 2;
  return 1;
}

export const CATEGORY_META: Record<
  RwaCategory,
  { index: string; label: string; shortLabel: string; subtitle: string }
> = {
  stocks: {
    index: '01',
    label: 'Stocks',
    shortLabel: 'Stocks',
    subtitle: 'Apple, Nvidia, Tesla and more',
  },
  etfs: {
    index: '02',
    label: 'ETFs',
    shortLabel: 'ETFs',
    subtitle: 'S&P 500 and Nasdaq funds',
  },
  treasuries: {
    index: '03',
    label: 'Treasuries',
    shortLabel: 'Treasuries',
    subtitle: 'US Treasury yield on Solana',
  },
  commodities: {
    index: '04',
    label: 'Commodities',
    shortLabel: 'Commodities',
    subtitle: 'Gold and precious metals',
  },
};

export interface MarketClockStatus {
  nyseOpen: boolean;
  label: string;
  sublabel: string;
}

export function getMarketClockStatus(now = new Date()): MarketClockStatus {
  // Compute current time in America/New_York
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  const mins = hour * 60 + minute;
  const nyseOpen = !isWeekend && mins >= 9 * 60 + 30 && mins < 16 * 60;

  if (nyseOpen) {
    return {
      nyseOpen: true,
      label: 'NYSE OPEN',
      sublabel: 'SOLANA 24/7',
    };
  }
  return {
    nyseOpen: false,
    label: 'NYSE CLOSED',
    sublabel: 'RAVEE 24/7',
  };
}

export function formatDexName(dexId: string | null | undefined): string {
  if (!dexId) return 'Solana DEX';
  const map: Record<string, string> = {
    raydium: 'Raydium',
    'raydium-clmm': 'Raydium CLMM',
    orca: 'Orca',
    meteora: 'Meteora',
    'meteora-dlmm': 'Meteora DLMM',
    phoenix: 'Phoenix',
    lifinity: 'Lifinity',
    pumpfun: 'PumpSwap',
  };
  return map[dexId.toLowerCase()] ?? dexId.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
