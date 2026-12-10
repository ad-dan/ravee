import type {
  SwapExecuteRequest,
  SwapExecuteResponse,
  SwapOrderRequest,
  SwapOrderResponse,
} from '@ravee/shared';
import { env } from './env.js';

const JUP_SWAP_V2_BASE = 'https://api.jup.ag/swap/v2';
export const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOLANA_WSOL_MINT = 'So11111111111111111111111111111111111111112';

const decimalsCache = new Map<string, number>([
  [SOLANA_USDC_MINT, 6],
  [SOLANA_WSOL_MINT, 9],
]);

async function getMintDecimals(mint: string): Promise<number> {
  const cached = decimalsCache.get(mint);
  if (cached !== undefined) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(env.SOLANA_RPC_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTokenSupply',
        params: [mint],
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        result?: { value?: { decimals?: number } };
      };
      const decimals = json.result?.value?.decimals;
      if (typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= 18) {
        decimalsCache.set(mint, decimals);
        return decimals;
      }
    }
  } catch {
    // fall through to default
  } finally {
    clearTimeout(timer);
  }

  return 8;
}

function uiToBaseUnits(amountUi: number, decimals: number): string {
  const factor = Math.pow(10, decimals);
  const raw = Math.floor(amountUi * factor);
  return String(Math.max(1, raw));
}

function baseUnitsToUi(raw: string | undefined, decimals: number): number {
  if (!raw) return 0;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num / Math.pow(10, decimals);
}

interface JupSwapV2OrderRaw {
  inputMint?: string;
  outputMint?: string;
  inAmount?: string;
  outAmount?: string;
  slippageBps?: number;
  priceImpact?: number;
  priceImpactPct?: string | number;
  inUsdValue?: number;
  outUsdValue?: number;
  gasless?: boolean;
  router?: string;
  swapType?: string;
  requestId?: string;
  lastValidBlockHeight?: string | number;
  transaction?: string | null;
  routePlan?: Array<{
    swapInfo?: {
      label?: string;
    };
  }>;
  error?: string;
  errorMessage?: string;
  message?: string;
}

export async function createJupiterSwapOrder(
  input: SwapOrderRequest
): Promise<SwapOrderResponse> {
  const inputMint = input.side === 'buy' ? SOLANA_USDC_MINT : input.assetMint;
  const outputMint = input.side === 'buy' ? input.assetMint : SOLANA_USDC_MINT;

  const [inputDecimals, outputDecimals] = await Promise.all([
    getMintDecimals(inputMint),
    getMintDecimals(outputMint),
  ]);

  const empty = (error: string): SwapOrderResponse => ({
    inputMint,
    outputMint,
    inputDecimals,
    outputDecimals,
    inAmount: '0',
    outAmount: '0',
    inAmountUi: input.amountUi,
    outAmountUi: 0,
    inUsdValue: null,
    outUsdValue: null,
    priceImpactPct: null,
    slippageBps: null,
    gasless: false,
    router: null,
    swapType: null,
    routeLabels: [],
    requestId: null,
    lastValidBlockHeight: null,
    transaction: null,
    error,
  });

  if (!env.JUPITER_API_KEY) {
    return empty('JUPITER_API_KEY is not configured on the server.');
  }

  const rawAmount = uiToBaseUnits(input.amountUi, inputDecimals);
  const url = new URL(`${JUP_SWAP_V2_BASE}/order`);
  url.searchParams.set('inputMint', inputMint);
  url.searchParams.set('outputMint', outputMint);
  url.searchParams.set('amount', rawAmount);
  if (input.taker) {
    url.searchParams.set('taker', input.taker);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'x-api-key': env.JUPITER_API_KEY,
      },
    });

    const json = (await res.json().catch(() => ({}))) as JupSwapV2OrderRaw;
    if (!res.ok) {
      return empty(
        json.errorMessage ?? json.error ?? json.message ?? `Jupiter Swap API returned HTTP ${res.status}`
      );
    }

    if (json.error || json.errorMessage) {
      return empty(json.errorMessage ?? json.error ?? 'Jupiter could not quote this route.');
    }

    const inAmount = json.inAmount ?? rawAmount;
    const outAmount = json.outAmount ?? '0';

    let priceImpactPct: number | null = null;
    if (typeof json.priceImpact === 'number' && Number.isFinite(json.priceImpact)) {
      priceImpactPct = json.priceImpact;
    } else if (json.priceImpactPct !== undefined) {
      const parsed = Number(json.priceImpactPct);
      if (Number.isFinite(parsed)) {
        priceImpactPct = Math.abs(parsed) < 1 ? parsed * 100 : parsed;
      }
    }

    const routeLabels = Array.from(
      new Set(
        (json.routePlan ?? [])
          .map((r) => r.swapInfo?.label?.trim())
          .filter((l): l is string => Boolean(l))
      )
    );

    return {
      inputMint: json.inputMint ?? inputMint,
      outputMint: json.outputMint ?? outputMint,
      inputDecimals,
      outputDecimals,
      inAmount,
      outAmount,
      inAmountUi: baseUnitsToUi(inAmount, inputDecimals),
      outAmountUi: baseUnitsToUi(outAmount, outputDecimals),
      inUsdValue: typeof json.inUsdValue === 'number' ? json.inUsdValue : null,
      outUsdValue: typeof json.outUsdValue === 'number' ? json.outUsdValue : null,
      priceImpactPct,
      slippageBps: typeof json.slippageBps === 'number' ? json.slippageBps : null,
      gasless: Boolean(json.gasless),
      router: json.router ?? null,
      swapType: json.swapType ?? null,
      routeLabels,
      requestId: json.requestId ?? null,
      lastValidBlockHeight: json.lastValidBlockHeight ?? null,
      transaction: json.transaction ?? null,
    };
  } catch (err) {
    return empty(err instanceof Error ? err.message : 'Failed to fetch Jupiter swap quote');
  } finally {
    clearTimeout(timer);
  }
}

export async function executeJupiterSwap(
  input: SwapExecuteRequest
): Promise<SwapExecuteResponse> {
  if (!env.JUPITER_API_KEY) {
    return {
      status: 'Failed',
      signature: null,
      error: 'JUPITER_API_KEY is not configured on the server.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const payload: Record<string, unknown> = {
      signedTransaction: input.signedTransaction,
      requestId: input.requestId,
    };
    if (input.lastValidBlockHeight !== undefined && input.lastValidBlockHeight !== null) {
      payload.lastValidBlockHeight = String(input.lastValidBlockHeight);
    }

    const res = await fetch(`${JUP_SWAP_V2_BASE}/execute`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': env.JUPITER_API_KEY,
      },
      body: JSON.stringify(payload),
    });

    const json = (await res.json().catch(() => ({}))) as {
      status?: string;
      signature?: string;
      error?: string;
      message?: string;
    };

    if (!res.ok || json.status === 'Failed') {
      return {
        status: 'Failed',
        signature: json.signature ?? null,
        error: json.error ?? json.message ?? `Jupiter execute returned HTTP ${res.status}`,
      };
    }

    return {
      status: 'Success',
      signature: json.signature ?? null,
    };
  } catch (err) {
    return {
      status: 'Failed',
      signature: null,
      error: err instanceof Error ? err.message : 'Failed to execute Jupiter swap',
    };
  } finally {
    clearTimeout(timer);
  }
}
