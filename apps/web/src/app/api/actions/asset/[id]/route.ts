import { getCleanAssetDisplay, type RwaAsset } from '@ravee/shared';
import { fetchAssetDetail } from '@/lib/api';
import { formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';
import {
  actionError,
  actionJson,
  actionOptions,
  buildJupiterBlinkSwapTx,
  formatCurrencyAmount,
  getCurrencyMeta,
  getRequestOrigin,
  normalizeBlinkCurrency,
  parsePositiveAmount,
  parseSolanaPubkey,
} from '@/lib/solana-actions';

export const dynamic = 'force-dynamic';

async function resolveAssetForBlink(
  rawId: string,
  providerParam: string | null
): Promise<RwaAsset | null> {
  const decoded = decodeURIComponent(rawId);
  const detail = await fetchAssetDetail(decoded).catch(() => null);
  if (!detail?.asset) return null;

  if (providerParam) {
    const match = [detail.asset, ...(detail.peers ?? [])].find(
      (a) => a.coingecko_id.toLowerCase() === providerParam.toLowerCase()
    );
    if (match?.solana_mint) return match;
  }

  return detail.asset.solana_mint ? detail.asset : null;
}

export function OPTIONS() {
  return actionOptions();
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(req.url);
  const provider = url.searchParams.get('provider');

  const asset = await resolveAssetForBlink(id, provider);
  if (!asset || !asset.solana_mint) {
    return actionError('Asset not found.', 404);
  }

  const origin = getRequestOrigin(req);
  const clean = getCleanAssetDisplay(asset);
  const encodedId = encodeURIComponent(asset.coingecko_id);
  const providerSuffix = provider ? `&provider=${encodeURIComponent(provider)}` : '';
  const baseHref = `${origin}/api/actions/asset/${encodedId}`;
  const iconUrl = `${origin}/api/actions/image/asset/${encodedId}`;

  const priceStr = asset.price_usd != null ? formatPrice(asset.price_usd) : 'Live price';
  const chgStr =
    asset.price_change_24h != null ? ` (${formatPercent(asset.price_change_24h)} 24h)` : '';
  const liqStr =
    asset.dex_liquidity_usd && asset.dex_liquidity_usd > 0
      ? ` · ${formatCompactUsd(asset.dex_liquidity_usd)} liquidity`
      : '';

  return actionJson({
    type: 'action',
    icon: iconUrl,
    title: `Buy ${clean.displaySymbol}`,
    description: `${priceStr}${chgStr} · ${clean.providerShort}${liqStr}. Swap with USDC or SOL.`,
    label: `Buy ${clean.displaySymbol}`,
    links: {
      actions: [
        {
          type: 'transaction',
          label: 'Buy $50 USDC',
          href: `${baseHref}?currency=USDC&amount=50${providerSuffix}`,
        },
        {
          type: 'transaction',
          label: 'Buy $250 USDC',
          href: `${baseHref}?currency=USDC&amount=250${providerSuffix}`,
        },
        {
          type: 'transaction',
          label: 'Buy 0.5 SOL',
          href: `${baseHref}?currency=SOL&amount=0.5${providerSuffix}`,
        },
        {
          type: 'transaction',
          label: 'Buy 1 SOL',
          href: `${baseHref}?currency=SOL&amount=1${providerSuffix}`,
        },
        {
          type: 'transaction',
          label: `Buy ${clean.displaySymbol}`,
          href: `${baseHref}?currency={currency}&amount={amount}${providerSuffix}`,
          parameters: [
            {
              name: 'currency',
              label: 'Pay with',
              type: 'radio',
              required: true,
              options: [
                { label: 'USDC', value: 'USDC', selected: true },
                { label: 'SOL', value: 'SOL' },
              ],
            },
            {
              name: 'amount',
              label: 'Amount',
              type: 'number',
              required: true,
              min: 0.01,
            },
          ],
        },
      ],
    },
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(req.url);
  const provider = url.searchParams.get('provider');

  let body: {
    account?: unknown;
    data?: { currency?: string; amount?: string | number };
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return actionError('Invalid JSON request body.', 400);
  }

  const accountKey = parseSolanaPubkey(body?.account);
  if (!accountKey) {
    return actionError('Connect a Solana wallet first.', 400);
  }

  const currency = normalizeBlinkCurrency(
    url.searchParams.get('currency') ?? body?.data?.currency
  );
  const amountUi = parsePositiveAmount(
    url.searchParams.get('amount') ?? body?.data?.amount
  );

  const meta = getCurrencyMeta(currency);
  if (amountUi === null || amountUi < meta.minAssetAmount) {
    return actionError(
      `Minimum is ${formatCurrencyAmount(meta.minAssetAmount, currency)}.`,
      400
    );
  }

  const asset = await resolveAssetForBlink(id, provider);
  if (!asset || !asset.solana_mint) {
    return actionError('Asset not found.', 404);
  }

  try {
    const swap = await buildJupiterBlinkSwapTx({
      account: accountKey.toBase58(),
      currency,
      amountUi,
      outputMint: asset.solana_mint,
    });

    const clean = getCleanAssetDisplay(asset);

    return actionJson({
      type: 'transaction',
      transaction: swap.transaction,
      message: `Buying ${clean.displaySymbol} with ${formatCurrencyAmount(amountUi, currency)}`,
    });
  } catch (err) {
    return actionError(
      err instanceof Error ? err.message : 'Unable to build swap transaction.',
      502
    );
  }
}
