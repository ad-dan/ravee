import type { Metadata } from 'next';
import type { RwaAsset, RwaMarketOverview } from '@ravee/shared';
import { LandingView } from '@/components/LandingView';
import { fetchAssets, fetchOverview } from '@/lib/api';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE } from '@/lib/seo';

export const revalidate = 60;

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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Prefetch timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export default async function HomePage() {
  let initialAssets: RwaAsset[] = [];
  let initialOverview: RwaMarketOverview | null = null;

  try {
    const [assetsRes, overviewRes] = await Promise.allSettled([
      withTimeout(fetchAssets({ sort: 'market_cap', order: 'desc', limit: 80 }), 2500),
      withTimeout(fetchOverview(), 2500),
    ]);

    if (assetsRes.status === 'fulfilled' && Array.isArray(assetsRes.value)) {
      initialAssets = assetsRes.value;
    }
    if (overviewRes.status === 'fulfilled' && overviewRes.value) {
      initialOverview = overviewRes.value;
    }
  } catch {
    // Fallback to client-side fetch when server prefetch is unreachable
  }

  return <LandingView initialAssets={initialAssets} initialOverview={initialOverview} />;
}
