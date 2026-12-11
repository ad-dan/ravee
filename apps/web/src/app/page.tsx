import type { Metadata } from 'next';
import { LandingView } from '@/components/LandingView';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE } from '@/lib/seo';

export const metadata: Metadata = {
  title: {
    absolute: DEFAULT_TITLE,
  },
  description: DEFAULT_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    url: '/',
  },
};

export default function HomePage() {
  return <LandingView />;
}
