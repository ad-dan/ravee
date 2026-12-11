import type { Metadata } from 'next';
import { PulseView } from '@/components/PulseView';

const DESCRIPTION =
  'Real-time Solana real-world asset news, issuer spread alerts, and market briefs powered by CoinGecko Pro and on-chain DEX data.';

export const metadata: Metadata = {
  title: 'News',
  description: DESCRIPTION,
  alternates: {
    canonical: '/news',
  },
  openGraph: {
    title: 'News · Ravee',
    description: DESCRIPTION,
    url: '/news',
  },
};

export default function NewsPage() {
  return <PulseView />;
}
