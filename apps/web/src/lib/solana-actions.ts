import { NextResponse } from 'next/server';
import { PublicKey } from '@solana/web3.js';
import { getSiteUrl } from './seo';

export const SOLANA_MAINNET_CHAIN_ID = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
export const ACTIONS_VERSION = '2.4';

export const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SOLANA_WSOL_MINT = 'So11111111111111111111111111111111111111112';

export type BlinkInputCurrency = 'USDC' | 'SOL';

export const ACTIONS_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': ACTIONS_VERSION,
  'X-Blockchain-Ids': SOLANA_MAINNET_CHAIN_ID,
};

export function actionJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: ACTIONS_CORS_HEADERS,
  });
}

export function actionError(message: string, status = 400): NextResponse {
  return actionJson({ message }, status);
}

export function actionOptions(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: ACTIONS_CORS_HEADERS,
  });
}

export function getRequestOrigin(req: Request): string {
  const forwardedHost = req.headers.get('x-forwarded-host');
  const forwardedProto = req.headers.get('x-forwarded-proto') ?? 'https';
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost.split(',')[0].trim()}`;
  }
  try {
    const parsed = new URL(req.url);
    if (parsed.origin && parsed.origin !== 'null') {
      return parsed.origin;
    }
  } catch {
    // fallback below
  }
  return getSiteUrl();
}

export function parseSolanaPubkey(raw: unknown): PublicKey | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return new PublicKey(trimmed);
  } catch {
    return null;
  }
}

export function normalizeBlinkCurrency(raw: string | null | undefined): BlinkInputCurrency {
  if (typeof raw === 'string' && raw.trim().toUpperCase() === 'SOL') {
    return 'SOL';
  }
  return 'USDC';
}

export function parsePositiveAmount(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

export function getCurrencyMeta(currency: BlinkInputCurrency): {
  mint: string;
  decimals: number;
  symbol: BlinkInputCurrency;
  minAssetAmount: number;
  minBasketAmount: number;
} {
  if (currency === 'SOL') {
    return {
      mint: SOLANA_WSOL_MINT,
      decimals: 9,
      symbol: 'SOL',
      minAssetAmount: 0.01,
      minBasketAmount: 0.15,
    };
  }
  return {
    mint: SOLANA_USDC_MINT,
    decimals: 6,
    symbol: 'USDC',
    minAssetAmount: 1,
    minBasketAmount: 20,
  };
}

export function formatCurrencyAmount(amount: number, currency: BlinkInputCurrency): string {
  if (currency === 'USDC') {
    return `$${amount >= 100 ? amount.toFixed(0) : Number(amount.toFixed(2))} USDC`;
  }
  return `${Number(amount.toFixed(4))} SOL`;
}

export function buildDialToUrl(actionUrl: string): string {
  return `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}`;
}

export function buildXShareUrl(text: string, url: string): string {
  const params = new URLSearchParams({ text, url });
  return `https://x.com/intent/tweet?${params.toString()}`;
}

interface JupV1QuoteResponse {
  inputMint?: string;
  outputMint?: string;
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string;
  routePlan?: Array<{
    swapInfo?: {
      label?: string;
    };
  }>;
  error?: string;
  message?: string;
}

interface JupV1SwapResponse {
  swapTransaction?: string;
  lastValidBlockHeight?: number;
  error?: string;
  message?: string;
}

export interface BlinkSwapTxResult {
  transaction: string;
  outAmountRaw: string;
  priceImpactPct: number | null;
  routeLabel: string | null;
}

function jupiterHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const apiKey = process.env.JUPITER_API_KEY?.trim();
  if (apiKey) {
    headers['x-api-key'] = apiKey;
  }
  return headers;
}

/**
 * Builds an RPC-broadcastable Jupiter Swap v1 VersionedTransaction (base64)
 * for Solana Actions / Blinks. Supports both USDC and native SOL (auto-wrapped).
 */
export async function buildJupiterBlinkSwapTx(params: {
  account: string;
  currency: BlinkInputCurrency;
  amountUi: number;
  outputMint: string;
  slippageBps?: number;
}): Promise<BlinkSwapTxResult> {
  const meta = getCurrencyMeta(params.currency);
  const inAmountRaw = Math.max(1, Math.floor(params.amountUi * Math.pow(10, meta.decimals)));
  const slippageBps = params.slippageBps ?? 100; // 1% default for RWA pools

  const jupBase = process.env.JUPITER_API_KEY?.trim()
    ? 'https://api.jup.ag/swap/v1'
    : 'https://lite-api.jup.ag/swap/v1';

  const quoteUrl = new URL(`${jupBase}/quote`);
  quoteUrl.searchParams.set('inputMint', meta.mint);
  quoteUrl.searchParams.set('outputMint', params.outputMint);
  quoteUrl.searchParams.set('amount', String(inAmountRaw));
  quoteUrl.searchParams.set('slippageBps', String(slippageBps));
  quoteUrl.searchParams.set('restrictIntermediateTokens', 'true');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);

  try {
    const quoteRes = await fetch(quoteUrl.toString(), {
      method: 'GET',
      headers: jupiterHeaders(),
      signal: controller.signal,
      cache: 'no-store',
    });

    const quoteJson = (await quoteRes.json().catch(() => null)) as JupV1QuoteResponse | null;
    if (!quoteRes.ok || !quoteJson || !quoteJson.outAmount) {
      const errMsg =
        quoteJson?.error ||
        quoteJson?.message ||
        `No Jupiter liquidity route available right now (HTTP ${quoteRes.status}).`;
      throw new Error(errMsg);
    }

    const swapRes = await fetch(`${jupBase}/swap`, {
      method: 'POST',
      headers: jupiterHeaders(),
      signal: controller.signal,
      cache: 'no-store',
      body: JSON.stringify({
        quoteResponse: quoteJson,
        userPublicKey: params.account,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        dynamicSlippage: true,
        prioritizationFeeLamports: 'auto',
      }),
    });

    const swapJson = (await swapRes.json().catch(() => null)) as JupV1SwapResponse | null;
    if (!swapRes.ok || !swapJson?.swapTransaction) {
      const errMsg =
        swapJson?.error ||
        swapJson?.message ||
        `Failed to build Solana swap transaction (HTTP ${swapRes.status}).`;
      throw new Error(errMsg);
    }

    const parsedImpact =
      quoteJson.priceImpactPct !== undefined ? Number(quoteJson.priceImpactPct) : null;
    const routeLabel =
      quoteJson.routePlan
        ?.map((r) => r.swapInfo?.label)
        .filter((v): v is string => Boolean(v))
        .slice(0, 2)
        .join(' → ') ?? null;

    return {
      transaction: swapJson.swapTransaction,
      outAmountRaw: quoteJson.outAmount,
      priceImpactPct: Number.isFinite(parsedImpact) ? parsedImpact : null,
      routeLabel,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('Jupiter quote timed out. Please try again.');
    }
    throw err instanceof Error ? err : new Error('Failed to build swap transaction.');
  } finally {
    clearTimeout(timer);
  }
}
