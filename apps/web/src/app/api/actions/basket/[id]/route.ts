import type { EnrichedBasket, EnrichedBasketLeg } from '@ravee/shared';
import { fetchBasketDetail } from '@/lib/api';
import { formatPercent } from '@/lib/format';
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

type TradableLeg = EnrichedBasketLeg & {
  asset: NonNullable<EnrichedBasketLeg['asset']> & { solana_mint: string };
};

function getTradableLegs(basket: EnrichedBasket): TradableLeg[] {
  return (basket.legs ?? []).filter(
    (leg): leg is TradableLeg =>
      Boolean(leg.asset?.solana_mint) && Number.isFinite(leg.weight_pct) && leg.weight_pct > 0
  );
}

function summarizeLegs(legs: TradableLeg[]): string {
  return legs
    .slice(0, 4)
    .map((l) => `${Math.round(l.weight_pct)}% ${l.asset.symbol.toUpperCase()}`)
    .join(' · ');
}

export function OPTIONS() {
  return actionOptions();
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const decoded = decodeURIComponent(id);
  const basket = await fetchBasketDetail(decoded).catch(() => null);

  if (!basket) {
    return actionError('Basket not found.', 404);
  }

  const legs = getTradableLegs(basket);
  if (legs.length === 0) {
    return actionError('No tradable assets in this basket.', 400);
  }

  const origin = getRequestOrigin(req);
  const routeKey = encodeURIComponent(basket.slug || basket.id);
  const baseHref = `${origin}/api/actions/basket/${routeKey}`;
  const iconUrl = `${origin}/api/actions/image/basket/${routeKey}`;

  const chgStr =
    basket.change_24h != null ? `${formatPercent(basket.change_24h)} 24h · ` : '';
  const composition = summarizeLegs(legs);
  const moreCount = legs.length > 4 ? ` +${legs.length - 4} more` : '';

  return actionJson({
    type: 'action',
    icon: iconUrl,
    title: `Buy ${basket.name}`,
    description: `${chgStr}${composition}${moreCount}. ${legs.length} swaps on Solana.`,
    label: `Buy ${basket.name}`,
    links: {
      actions: [
        {
          type: 'transaction',
          label: 'Buy $100 USDC',
          href: `${baseHref}?currency=USDC&amount=100&leg=0`,
        },
        {
          type: 'transaction',
          label: 'Buy $500 USDC',
          href: `${baseHref}?currency=USDC&amount=500&leg=0`,
        },
        {
          type: 'transaction',
          label: 'Buy 1 SOL',
          href: `${baseHref}?currency=SOL&amount=1&leg=0`,
        },
        {
          type: 'transaction',
          label: `Buy ${basket.name}`,
          href: `${baseHref}?currency={currency}&amount={amount}&leg=0`,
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
              label: 'Amount (min $20 or 0.15 SOL)',
              type: 'number',
              required: true,
              min: 0.15,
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
  const decoded = decodeURIComponent(id);
  const url = new URL(req.url);

  let body: {
    account?: unknown;
    signature?: string;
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
  const totalAmount = parsePositiveAmount(
    url.searchParams.get('amount') ?? body?.data?.amount
  );

  const meta = getCurrencyMeta(currency);
  if (totalAmount === null || totalAmount < meta.minBasketAmount) {
    return actionError(
      `Minimum is ${formatCurrencyAmount(meta.minBasketAmount, currency)}.`,
      400
    );
  }

  const basket = await fetchBasketDetail(decoded).catch(() => null);
  if (!basket) {
    return actionError('Basket not found.', 404);
  }

  const legs = getTradableLegs(basket);
  if (legs.length === 0) {
    return actionError('No tradable assets in this basket.', 400);
  }

  const legRaw = Number(url.searchParams.get('leg') ?? '0');
  const legIndex = Number.isInteger(legRaw) && legRaw >= 0 ? legRaw : 0;
  if (legIndex >= legs.length) {
    return actionError('Invalid basket leg index.', 400);
  }

  const origin = getRequestOrigin(req);
  const routeKey = encodeURIComponent(basket.slug || basket.id);
  const baseHref = `${origin}/api/actions/basket/${routeKey}`;
  const iconUrl = `${origin}/api/actions/image/basket/${routeKey}`;
  const totalWeight = legs.reduce((sum, l) => sum + l.weight_pct, 0) || 100;

  // Chained intermediate step: client POSTs here after previous leg confirms to fetch the next leg's Action card
  if (url.searchParams.get('step') === 'next') {
    const nextLeg = legs[legIndex];
    const nextLegAmount = totalAmount * (nextLeg.weight_pct / totalWeight);
    const nextSymbol = nextLeg.asset.symbol.toUpperCase();

    return actionJson({
      type: 'action',
      icon: iconUrl,
      title: `${basket.name} (${legIndex + 1}/${legs.length})`,
      description: `Next: ${formatCurrencyAmount(nextLegAmount, currency)} into ${nextSymbol} (${Math.round(nextLeg.weight_pct)}%).`,
      label: `Buy ${nextSymbol}`,
      links: {
        actions: [
          {
            type: 'transaction',
            label: `Buy ${nextSymbol} (${formatCurrencyAmount(nextLegAmount, currency)})`,
            href: `${baseHref}?currency=${currency}&amount=${totalAmount}&leg=${legIndex}`,
          },
        ],
      },
    });
  }

  const currentLeg = legs[legIndex];
  const legAmount = totalAmount * (currentLeg.weight_pct / totalWeight);
  const legSymbol = currentLeg.asset.symbol.toUpperCase();

  try {
    const swap = await buildJupiterBlinkSwapTx({
      account: accountKey.toBase58(),
      currency,
      amountUi: legAmount,
      outputMint: currentLeg.asset.solana_mint,
    });

    const isLastLeg = legIndex + 1 >= legs.length;

    return actionJson({
      type: 'transaction',
      transaction: swap.transaction,
      message: `Step ${legIndex + 1}/${legs.length}: buying ${legSymbol} (${formatCurrencyAmount(legAmount, currency)})`,
      links: {
        next: isLastLeg
          ? {
              type: 'inline',
              action: {
                type: 'completed',
                icon: iconUrl,
                title: `${basket.name} bought`,
                description: `All ${legs.length} swaps finished (${formatCurrencyAmount(totalAmount, currency)}).`,
                label: 'Done',
              },
            }
          : {
              type: 'post',
              href: `${baseHref}?currency=${currency}&amount=${totalAmount}&leg=${legIndex + 1}&step=next`,
            },
      },
    });
  } catch (err) {
    return actionError(
      err instanceof Error
        ? err.message
        : `Unable to build swap transaction for ${legSymbol}.`,
      502
    );
  }
}
