import type { Metadata } from 'next';
import { BasketsView } from '@/components/BasketsView';

export const metadata: Metadata = {
  title: 'Baskets · Ravee',
  description:
    'Invest in curated or custom Solana Real-World Asset baskets in one click or automate recurring DCA schedules.',
};

export default function BasketsPage() {
  return <BasketsView />;
}
