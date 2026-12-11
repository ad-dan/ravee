import type {
  KaminoLeverageMarket,
  KaminoUserPosition,
  RwaAsset,
} from '@ravee/shared';
import { getAssetsSnapshot } from './store.js';

const KAMINO_API_BASE = 'https://api.kamino.finance';
const CACHE_TTL_MS = 60_000;

const KAMINO_RWA_MARKETS: Array<{
  name: string;
  shortName: string;
  pubkey: string;
  preferredDebtSymbols: string[];
}> = [
  {
    name: 'Sentora xStocks Market',
    shortName: 'Sentora xStocks',
    pubkey: '8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr',
    preferredDebtSymbols: ['PYUSD', 'USDC', 'USDG'],
  },
  {
    name: 'xStocks Market',
    shortName: 'xStocks Market',
    pubkey: '5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua',
    preferredDebtSymbols: ['USDC', 'PYUSD', 'USDG'],
  },
  {
    name: 'PAXG Market',
    shortName: 'PAXG Gold Market',
    pubkey: '7G9hUEyKbxLdRmvNwpe5V1D23gXdcXoSuwoFRCBa2c2j',
    preferredDebtSymbols: ['USDG', 'USDC', 'PYUSD'],
  },
  {
    name: 'Backpack Market',
    shortName: 'Backpack Market',
    pubkey: '4iRHKGsTq3e4uut6e4PfyV9AEbNuXaMu9JaSP378p9qy',
    preferredDebtSymbols: ['USDC', 'USDG', 'PYUSD'],
  },
];

interface KaminoReserveMetricRaw {
  reserve?: string;
  liquidityToken?: string;
  liquidityTokenMint?: string;
  maxLtv?: string | number;
  liquidationLtv?: string | number;
  liquidationThreshold?: string | number;
  supplyApy?: string | number;
  borrowApy?: string | number;
  totalSupplyUsd?: string | number;
  totalBorrowUsd?: string | number;
}

let cachedMarkets: { data: KaminoLeverageMarket[]; fetchedAt: number } | null = null;
let inFlightMarkets: Promise<KaminoLeverageMarket[]> | null = null;

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

export async function fetchKaminoRwaMarkets(
  force = false
): Promise<KaminoLeverageMarket[]> {
  if (!force && cachedMarkets && Date.now() - cachedMarkets.fetchedAt < CACHE_TTL_MS) {
    return cachedMarkets.data;
  }
  if (!force && inFlightMarkets) {
    return inFlightMarkets;
  }

  const run = loadKaminoRwaMarkets();
  inFlightMarkets = run;
  try {
    return await run;
  } finally {
    if (inFlightMarkets === run) {
      inFlightMarkets = null;
    }
  }
}

async function loadKaminoRwaMarkets(): Promise<KaminoLeverageMarket[]> {

  const snap = await getAssetsSnapshot();
  const byMint = new Map<string, RwaAsset>();
  for (const asset of snap.assets) {
    byMint.set(asset.solana_mint, asset);
  }

  const results: KaminoLeverageMarket[] = [];

  await Promise.all(
    KAMINO_RWA_MARKETS.map(async (marketCfg) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(
          `${KAMINO_API_BASE}/kamino-market/${marketCfg.pubkey}/reserves/metrics`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const reserves = (await res.json()) as KaminoReserveMetricRaw[];
        if (!Array.isArray(reserves)) return;

        // Pick primary stablecoin debt reserve for this market
        let debtReserve: KaminoReserveMetricRaw | undefined;
        for (const sym of marketCfg.preferredDebtSymbols) {
          debtReserve = reserves.find(
            (r) => (r.liquidityToken ?? '').toUpperCase() === sym
          );
          if (debtReserve) break;
        }
        if (!debtReserve) return;

        const debtSupplyUsd = toNum(debtReserve.totalSupplyUsd, 0);
        const debtBorrowUsd = toNum(debtReserve.totalBorrowUsd, 0);
        const availableBorrowUsd = Math.max(0, debtSupplyUsd - debtBorrowUsd);
        const debtBorrowApy = toNum(debtReserve.borrowApy, 0);
        const debtSymbol = debtReserve.liquidityToken ?? 'USDC';
        const debtMint = debtReserve.liquidityTokenMint ?? '';

        if (availableBorrowUsd < 1000) return;

        for (const reserve of reserves) {
          const mint = reserve.liquidityTokenMint;
          if (!mint) continue;
          const asset = byMint.get(mint);
          if (!asset || asset.price_usd === null || asset.price_usd <= 0) continue;

          const maxLtv = toNum(reserve.maxLtv, 0);
          if (maxLtv <= 0.05 || maxLtv >= 0.98) continue;

          // Kamino liquidation threshold is typically maxLtv + 5–10% if omitted from summary endpoint
          const rawLiqLtv = toNum(
            reserve.liquidationLtv ?? reserve.liquidationThreshold,
            0
          );
          const liquidationLtv =
            rawLiqLtv > maxLtv && rawLiqLtv < 0.99
              ? rawLiqLtv
              : Math.min(0.95, Number((maxLtv + 0.08).toFixed(2)));

          const maxLeverage = Number((1 / (1 - maxLtv)).toFixed(2));
          const totalSupplyUsd = toNum(reserve.totalSupplyUsd, 0);
          if (totalSupplyUsd < 100) continue;

          results.push({
            id: `${marketCfg.pubkey}:${reserve.reserve ?? mint}`,
            marketName: marketCfg.shortName,
            marketPubkey: marketCfg.pubkey,
            reservePubkey: reserve.reserve ?? mint,
            collateralMint: mint,
            collateralSymbol: reserve.liquidityToken ?? asset.symbol,
            debtSymbol,
            debtMint,
            maxLtv,
            liquidationLtv,
            maxLeverage,
            supplyApy: toNum(reserve.supplyApy, 0),
            debtBorrowApy,
            totalSupplyUsd: Math.round(totalSupplyUsd),
            availableBorrowUsd: Math.round(availableBorrowUsd),
            bestRateForUnderlying: false,
            kaminoUrl: `https://app.kamino.finance/lending/market/${marketCfg.pubkey}`,
            asset,
          });
        }
      } catch {
        // Skip unreachable market
      } finally {
        clearTimeout(timer);
      }
    })
  );

  // Mark the lowest borrow-APY market per underlying ticker
  const bestByUnderlying = new Map<string, KaminoLeverageMarket>();
  for (const m of results) {
    const key = (m.asset.underlying_ticker ?? m.asset.symbol).toUpperCase();
    const cur = bestByUnderlying.get(key);
    if (
      !cur ||
      m.debtBorrowApy < cur.debtBorrowApy ||
      (m.debtBorrowApy === cur.debtBorrowApy &&
        m.availableBorrowUsd > cur.availableBorrowUsd)
    ) {
      bestByUnderlying.set(key, m);
    }
  }
  for (const best of bestByUnderlying.values()) {
    best.bestRateForUnderlying = true;
  }

  // Sort by supplied TVL desc, with best-rate markets surfaced naturally
  results.sort((a, b) => b.totalSupplyUsd - a.totalSupplyUsd);

  // Preserve last known good cache if upstream Kamino API temporarily fails
  if (results.length === 0 && cachedMarkets && cachedMarkets.data.length > 0) {
    return cachedMarkets.data;
  }

  cachedMarkets = { data: results, fetchedAt: Date.now() };
  return results;
}

interface KaminoObligationRaw {
  obligationAddress?: string;
  refreshedStats?: {
    userTotalDeposit?: string | number;
    userTotalBorrow?: string | number;
    loanToValue?: string | number;
    liquidationLtv?: string | number;
  };
  state?: {
    deposits?: Array<{
      depositReserve?: string;
      marketValueSf?: string | number;
    }>;
    borrows?: Array<{
      borrowReserve?: string;
      marketValueSf?: string | number;
    }>;
  };
}

export async function fetchKaminoUserPositions(
  walletAddress: string
): Promise<KaminoUserPosition[]> {
  const marketsPromise = fetchKaminoRwaMarkets().catch(() => [] as KaminoLeverageMarket[]);

  const rawByMarket = await Promise.all(
    KAMINO_RWA_MARKETS.map(async (marketCfg) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(
          `${KAMINO_API_BASE}/kamino-market/${marketCfg.pubkey}/users/${encodeURIComponent(
            walletAddress
          )}/obligations`,
          { signal: controller.signal }
        );
        if (!res.ok) return { marketCfg, obligations: [] as KaminoObligationRaw[] };
        const obligations = (await res.json()) as KaminoObligationRaw[];
        return {
          marketCfg,
          obligations: Array.isArray(obligations) ? obligations : [],
        };
      } catch {
        return { marketCfg, obligations: [] as KaminoObligationRaw[] };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const markets = await marketsPromise;
  const reserveToSymbol = new Map<string, string>();
  for (const m of markets) {
    reserveToSymbol.set(m.reservePubkey, m.collateralSymbol);
  }

  const positions: KaminoUserPosition[] = [];

  for (const { marketCfg, obligations } of rawByMarket) {
    for (const ob of obligations) {
      const stats = ob.refreshedStats;
      if (!stats) continue;
      const collateralUsd = toNum(stats.userTotalDeposit, 0);
      const debtUsd = toNum(stats.userTotalBorrow, 0);
      if (collateralUsd < 0.5 && debtUsd < 0.5) continue;

      const ltv = toNum(stats.loanToValue, collateralUsd > 0 ? debtUsd / collateralUsd : 0);
      const liqLtv = toNum(stats.liquidationLtv, 0.75);
      const ltvPct = Number((ltv * 100).toFixed(2));
      const liquidationLtvPct = Number((liqLtv * 100).toFixed(2));
      const healthFactor =
        ltv > 0 ? Number((liqLtv / ltv).toFixed(2)) : null;

      const firstDepReserve = ob.state?.deposits?.find(
        (d) => d.depositReserve && d.depositReserve !== '11111111111111111111111111111111'
      )?.depositReserve;

      positions.push({
        obligationAddress: ob.obligationAddress ?? marketCfg.pubkey,
        marketName: marketCfg.shortName,
        marketPubkey: marketCfg.pubkey,
        collateralSymbol:
          (firstDepReserve && reserveToSymbol.get(firstDepReserve)) || 'Collateral',
        collateralUsd: Number(collateralUsd.toFixed(2)),
        debtSymbol: marketCfg.preferredDebtSymbols[0] ?? 'USDC',
        debtUsd: Number(debtUsd.toFixed(2)),
        ltvPct,
        liquidationLtvPct,
        healthFactor,
        kaminoUrl: `https://app.kamino.finance/lending/market/${marketCfg.pubkey}`,
      });
    }
  }

  return positions.sort((a, b) => b.collateralUsd - a.collateralUsd);
}
