import type { Metadata } from 'next';
import { DiscoverView } from '@/components/DiscoverView';

const DESCRIPTION =
  'Browse live Solana real-world asset markets across US stocks, ETFs, treasuries, and gold with 7-day charts, issuer comparisons, and DEX pool liquidity.';

export const metadata: Metadata = {
  title: 'Markets',
  description: DESCRIPTION,
  alternates: {
    canonical: '/markets',
  },
  openGraph: {
    title: 'Markets · Ravee',
    description: DESCRIPTION,
    url: '/markets',
  },
};

export default function MarketsPage() {
  return <DiscoverView />;
}
