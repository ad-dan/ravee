import type { Metadata } from 'next';
import { LeverageView } from '@/components/LeverageView';

export const metadata: Metadata = {
  title: 'Leverage · Ravee',
  description:
    'Compare live Kamino Finance borrow rates, simulate RWA Multiply leverage and liquidation prices, and track open Solana RWA positions.',
};

export default function LeveragePage() {
  return <LeverageView />;
}
