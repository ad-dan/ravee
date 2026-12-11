import type { Metadata } from 'next';
import { BasketDetailView } from '@/components/BasketDetailView';
import { fetchBasketDetail } from '@/lib/api';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const decoded = decodeURIComponent(id);
  const basket = await fetchBasketDetail(decoded).catch(() => null);

  const title = basket ? `${basket.name} Basket` : 'Basket';
  const description = basket?.description
    ? `${basket.description} Track live composite performance and invest on Solana.`
    : 'Inspect basket performance, composition, and invest or DCA into Solana RWAs in one batch.';

  return {
    title,
    description,
    alternates: {
      canonical: `/baskets/${encodeURIComponent(decoded)}`,
    },
    openGraph: {
      title: `${title} · Ravee`,
      description,
      url: `/baskets/${encodeURIComponent(decoded)}`,
    },
  };
}

export default async function BasketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BasketDetailView id={decodeURIComponent(id)} />;
}
