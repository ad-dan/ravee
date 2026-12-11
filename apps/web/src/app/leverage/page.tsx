import type { Metadata } from 'next';
import { LeverageView } from '@/components/LeverageView';

const DESCRIPTION =
  'Compare live Kamino Finance borrow rates, simulate Solana RWA Multiply leverage and liquidation prices, and track open positions.';

export const metadata: Metadata = {
  title: 'Leverage',
  description: DESCRIPTION,
  alternates: {
    canonical: '/leverage',
  },
  openGraph: {
    title: 'Leverage · Ravee',
    description: DESCRIPTION,
    url: '/leverage',
  },
};

export default function LeveragePage() {
  return <LeverageView />;
}
