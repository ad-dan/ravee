import type {
  DcaCancelRequest,
  DcaCancelResponse,
  DcaCreateOrderRequest,
  DcaCreateOrderResponse,
  DcaExecuteRequest,
  DcaExecuteResponse,
  DcaOrder,
  RwaAsset,
} from '@ravee/shared';
import { env } from './env.js';
import { SOLANA_USDC_MINT } from './jupiter-swap.js';
import { getAssetsSnapshot } from './store.js';

const JUP_RECURRING_BASE = 'https://api.jup.ag/recurring/v1';
const USDC_DECIMALS = 6;
export const MIN_DCA_TOTAL_USDC = 100;

function buildJupHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (env.JUPITER_API_KEY) {
    headers['x-api-key'] = env.JUPITER_API_KEY;
  }
  return headers;
}

function usdcUiToBaseUnits(amountUi: number): number {
  return Math.max(1, Math.floor(amountUi * Math.pow(10, USDC_DECIMALS)));
}

function toNumber(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

interface JupCreateOrderRaw {
  requestId?: string;
  transaction?: string;
  tx?: string;
  error?: string;
  errorMessage?: string;
  message?: string;
}

export async function createJupiterDcaOrder(
  input: DcaCreateOrderRequest
): Promise<DcaCreateOrderResponse> {
  const inAmountRaw = usdcUiToBaseUnits(input.totalUsdcUi);
  const perOrderUsdcUi = input.totalUsdcUi / input.numberOfOrders;

  if (input.totalUsdcUi < MIN_DCA_TOTAL_USDC) {
    return {
      requestId: null,
      transaction: null,
      inAmount: String(inAmountRaw),
      inAmountUi: input.totalUsdcUi,
      perOrderUsdcUi,
      numberOfOrders: input.numberOfOrders,
      intervalSeconds: input.intervalSeconds,
      error: `Jupiter Recurring requires a minimum total deposit of $${MIN_DCA_TOTAL_USDC} USDC.`,
    };
  }

  if (input.numberOfOrders < 2) {
    return {
      requestId: null,
      transaction: null,
      inAmount: String(inAmountRaw),
      inAmountUi: input.totalUsdcUi,
      perOrderUsdcUi,
      numberOfOrders: input.numberOfOrders,
      intervalSeconds: input.intervalSeconds,
      error: 'DCA requires at least 2 scheduled orders.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(`${JUP_RECURRING_BASE}/createOrder`, {
      method: 'POST',
      signal: controller.signal,
      headers: buildJupHeaders(),
      body: JSON.stringify({
        user: input.user,
        inputMint: SOLANA_USDC_MINT,
        outputMint: input.assetMint,
        params: {
          time: {
            inAmount: inAmountRaw,
            numberOfOrders: input.numberOfOrders,
            interval: input.intervalSeconds,
            minPrice: input.minPrice ?? null,
            maxPrice: input.maxPrice ?? null,
            startAt: null,
          },
        },
      }),
    });

    const raw = (await res.json().catch(() => null)) as JupCreateOrderRaw | null;
    const tx = raw?.transaction ?? raw?.tx ?? null;

    if (!res.ok || !tx) {
      return {
        requestId: raw?.requestId ?? null,
        transaction: null,
        inAmount: String(inAmountRaw),
        inAmountUi: input.totalUsdcUi,
        perOrderUsdcUi,
        numberOfOrders: input.numberOfOrders,
        intervalSeconds: input.intervalSeconds,
        error:
          raw?.errorMessage ??
          raw?.error ??
          raw?.message ??
          `Jupiter Recurring createOrder failed (HTTP ${res.status}).`,
      };
    }

    return {
      requestId: raw?.requestId ?? null,
      transaction: tx,
      inAmount: String(inAmountRaw),
      inAmountUi: input.totalUsdcUi,
      perOrderUsdcUi,
      numberOfOrders: input.numberOfOrders,
      intervalSeconds: input.intervalSeconds,
    };
  } catch (err) {
    return {
      requestId: null,
      transaction: null,
      inAmount: String(inAmountRaw),
      inAmountUi: input.totalUsdcUi,
      perOrderUsdcUi,
      numberOfOrders: input.numberOfOrders,
      intervalSeconds: input.intervalSeconds,
      error: err instanceof Error ? err.message : 'Unable to reach Jupiter Recurring API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function executeJupiterDca(
  input: DcaExecuteRequest
): Promise<DcaExecuteResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);

  try {
    const res = await fetch(`${JUP_RECURRING_BASE}/execute`, {
      method: 'POST',
      signal: controller.signal,
      headers: buildJupHeaders(),
      body: JSON.stringify({
        signedTransaction: input.signedTransaction,
        requestId: input.requestId,
      }),
    });

    const raw = (await res.json().catch(() => null)) as {
      status?: string;
      signature?: string;
      error?: string;
      errorMessage?: string;
      message?: string;
    } | null;

    if (!res.ok || raw?.status === 'Failed' || !raw?.signature) {
      return {
        status: 'Failed',
        signature: raw?.signature ?? null,
        error:
          raw?.errorMessage ??
          raw?.error ??
          raw?.message ??
          `Jupiter Recurring execute failed (HTTP ${res.status}).`,
      };
    }

    return {
      status: 'Success',
      signature: raw.signature,
    };
  } catch (err) {
    return {
      status: 'Failed',
      signature: null,
      error: err instanceof Error ? err.message : 'Failed to execute Jupiter DCA transaction.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function cancelJupiterDcaOrder(
  input: DcaCancelRequest
): Promise<DcaCancelResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(`${JUP_RECURRING_BASE}/cancelOrder`, {
      method: 'POST',
      signal: controller.signal,
      headers: buildJupHeaders(),
      body: JSON.stringify({
        user: input.user,
        order: input.order,
        recurringType: 'time',
      }),
    });

    const raw = (await res.json().catch(() => null)) as JupCreateOrderRaw | null;
    const tx = raw?.transaction ?? raw?.tx ?? null;

    if (!res.ok || !tx) {
      return {
        requestId: raw?.requestId ?? null,
        transaction: null,
        error:
          raw?.errorMessage ??
          raw?.error ??
          raw?.message ??
          `Jupiter Recurring cancelOrder failed (HTTP ${res.status}).`,
      };
    }

    return {
      requestId: raw?.requestId ?? null,
      transaction: tx,
    };
  } catch (err) {
    return {
      requestId: null,
      transaction: null,
      error: err instanceof Error ? err.message : 'Unable to reach Jupiter Recurring API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

interface RawRecurringOrder {
  orderKey?: string;
  publicKey?: string;
  userPubkey?: string;
  inputMint?: string;
  outputMint?: string;
  inDeposited?: string | number;
  inUsed?: string | number;
  inLeft?: string | number;
  outReceived?: string | number;
  inAmountPerCycle?: string | number;
  cycleFrequency?: string | number;
  rawInDeposited?: string | number;
  rawInUsed?: string | number;
  rawInLeft?: string | number;
  rawOutReceived?: string | number;
  rawInAmountPerCycle?: string | number;
  userClosed?: boolean;
  createdAt?: string;
  updatedAt?: string;
  trades?: Array<unknown>;
}

function normalizeOrder(
  raw: RawRecurringOrder,
  userFallback: string,
  orderStatus: 'active' | 'history',
  byMint: Map<string, RwaAsset>
): DcaOrder | null {
  const orderKey = raw.orderKey ?? raw.publicKey;
  const inputMint = raw.inputMint;
  const outputMint = raw.outputMint;
  if (!orderKey || !inputMint || !outputMint) return null;

  const inDepositedUi = toNumber(raw.inDeposited, 0);
  const inUsedUi = toNumber(raw.inUsed, 0);
  const inLeftUi =
    raw.inLeft !== undefined ? toNumber(raw.inLeft, 0) : Math.max(0, inDepositedUi - inUsedUi);
  const outReceivedUi = toNumber(raw.outReceived, 0);
  const inAmountPerCycleUi = toNumber(raw.inAmountPerCycle, 0);
  const cycleFrequencySeconds = toNumber(raw.cycleFrequency, 86400);

  const totalOrders =
    inAmountPerCycleUi > 0 ? Math.max(1, Math.round(inDepositedUi / inAmountPerCycleUi)) : 1;
  const completedFromTrades = Array.isArray(raw.trades) ? raw.trades.length : 0;
  const completedFromUsed =
    inAmountPerCycleUi > 0 ? Math.round(inUsedUi / inAmountPerCycleUi) : 0;
  const completedOrders = Math.min(totalOrders, Math.max(completedFromTrades, completedFromUsed));

  let status: DcaOrder['status'] = 'active';
  if (orderStatus === 'history') {
    status = raw.userClosed ? 'cancelled' : 'completed';
  }

  const matched = byMint.get(outputMint) ?? byMint.get(inputMint) ?? null;

  return {
    orderKey,
    userPubkey: raw.userPubkey ?? userFallback,
    inputMint,
    outputMint,
    inDepositedUi,
    inUsedUi,
    inLeftUi,
    outReceivedUi,
    inAmountPerCycleUi,
    cycleFrequencySeconds,
    totalOrders,
    completedOrders,
    status,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
    asset: matched
      ? {
          coingecko_id: matched.coingecko_id,
          symbol: matched.symbol,
          name: matched.name,
          issuer: matched.issuer,
          image_url: matched.image_url,
          price_usd: matched.price_usd,
        }
      : null,
  };
}

export async function fetchJupiterDcaOrders(
  user: string,
  orderStatus: 'active' | 'history' = 'active'
): Promise<DcaOrder[]> {
  const url = new URL(`${JUP_RECURRING_BASE}/getRecurringOrders`);
  url.searchParams.set('user', user);
  url.searchParams.set('orderStatus', orderStatus);
  url.searchParams.set('recurringType', 'time');
  url.searchParams.set('includeFailedTx', 'false');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const [res, snap] = await Promise.all([
      fetch(url.toString(), {
        method: 'GET',
        signal: controller.signal,
        headers: buildJupHeaders(),
      }),
      getAssetsSnapshot().catch(() => null),
    ]);

    if (!res.ok) return [];

    const json = (await res.json().catch(() => null)) as {
      time?: RawRecurringOrder[];
      all?: RawRecurringOrder[];
      orders?: RawRecurringOrder[];
    } | null;

    const rawList = json?.time ?? json?.all ?? json?.orders ?? [];
    if (!Array.isArray(rawList) || rawList.length === 0) return [];

    const byMint = new Map<string, RwaAsset>();
    if (snap) {
      for (const a of snap.assets) {
        byMint.set(a.solana_mint, a);
      }
    }

    const normalized: DcaOrder[] = [];
    for (const item of rawList) {
      const order = normalizeOrder(item, user, orderStatus, byMint);
      if (order) normalized.push(order);
    }
    return normalized;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
