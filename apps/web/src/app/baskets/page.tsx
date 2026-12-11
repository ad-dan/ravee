import type { Metadata } from 'next';
import { BasketsView } from '@/components/BasketsView';

const DESCRIPTION =
  'Invest in curated or custom Solana real-world asset baskets in one click or automate recurring DCA schedules.';

export const metadata: Metadata = {
  title: 'Baskets',
  description: DESCRIPTION,
  alternates: {
    canonical: '/baskets',
  },
  openGraph: {
    title: 'Baskets · Ravee',
    description: DESCRIPTION,
    url: '/baskets',
  },
};

export default function BasketsPage() {
  return <BasketsView />;
}
