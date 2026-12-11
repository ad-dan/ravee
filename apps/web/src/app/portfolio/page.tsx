import type { Metadata } from 'next';
import { PortfolioView } from '@/components/PortfolioView';

export const metadata: Metadata = {
  title: 'Portfolio',
  description:
    'Connect your Solana wallet to track tokenized stock, ETF, treasury, and gold holdings, watchlists, and recurring DCA orders.',
  alternates: {
    canonical: '/portfolio',
  },
  robots: {
    index: false,
    follow: true,
  },
};

export default function PortfolioPage() {
  return <PortfolioView />;
}
