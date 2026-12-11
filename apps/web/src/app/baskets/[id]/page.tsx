import type { Metadata } from 'next';
import { BasketDetailView } from '@/components/BasketDetailView';

export const metadata: Metadata = {
  title: 'Basket · Ravee',
  description:
    'Inspect basket performance, composition, and invest or DCA into Solana RWAs in one batch.',
};

export default async function BasketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BasketDetailView id={decodeURIComponent(id)} />;
}
