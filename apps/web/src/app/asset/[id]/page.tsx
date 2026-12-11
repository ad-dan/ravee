import type { Metadata } from 'next';
import { getCleanAssetDisplay } from '@ravee/shared';
import { AssetDetailView } from '@/components/AssetDetailView';
import { fetchAssetDetail } from '@/lib/api';
import { formatPrice } from '@/lib/format';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const decoded = decodeURIComponent(id);
  const detail = await fetchAssetDetail(decoded).catch(() => null);

  if (!detail?.asset) {
    const fallbackSymbol = decoded.toUpperCase();
    const title = `${fallbackSymbol} on Solana`;
    const description = `Track live ${fallbackSymbol} price, multi-issuer spreads, Solana DEX liquidity, and swap via Jupiter on Ravee.`;
    return {
      title,
      description,
      alternates: {
        canonical: `/asset/${encodeURIComponent(decoded)}`,
      },
      openGraph: {
        title: `${title} · Ravee`,
        description,
        url: `/asset/${encodeURIComponent(decoded)}`,
      },
    };
  }

  const asset = detail.asset;
  const clean = getCleanAssetDisplay(asset);
  const priceLabel = asset.price_usd != null ? ` (${formatPrice(asset.price_usd)})` : '';
  const title = `${clean.displaySymbol} ${clean.displayName} Price on Solana`;
  const description = `Live ${clean.displayName} (${clean.displaySymbol})${priceLabel} on Solana by ${clean.providerShort}. Compare sibling issuers, check DEX pool depth, and trade 24/7 via Jupiter.`;

  return {
    title,
    description,
    alternates: {
      canonical: `/asset/${encodeURIComponent(decoded)}`,
    },
    openGraph: {
      title: `${title} · Ravee`,
      description,
      url: `/asset/${encodeURIComponent(decoded)}`,
    },
  };
}

export default async function AssetPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AssetDetailView id={decodeURIComponent(id)} />;
}
