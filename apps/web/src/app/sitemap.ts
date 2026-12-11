import type { MetadataRoute } from 'next';
import { getAssetRouteSlug } from '@ravee/shared';
import { fetchAssets } from '@/lib/api';
import { getSiteUrl } from '@/lib/seo';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${siteUrl}/markets`,
      lastModified: now,
      changeFrequency: 'hourly',
      priority: 0.9,
    },
    {
      url: `${siteUrl}/baskets`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.8,
    },
    {
      url: `${siteUrl}/leverage`,
      lastModified: now,
      changeFrequency: 'hourly',
      priority: 0.8,
    },
    {
      url: `${siteUrl}/news`,
      lastModified: now,
      changeFrequency: 'hourly',
      priority: 0.7,
    },
  ];

  let assetRoutes: MetadataRoute.Sitemap = [];
  try {
    const assets = await fetchAssets({ sort: 'market_cap', order: 'desc', limit: 250 });
    const seen = new Set<string>();
    assetRoutes = assets
      .map((asset) => {
        const slug = getAssetRouteSlug(asset);
        if (!slug || seen.has(slug)) return null;
        seen.add(slug);
        return {
          url: `${siteUrl}/asset/${encodeURIComponent(slug)}`,
          lastModified: asset.last_synced_at ? new Date(asset.last_synced_at) : now,
          changeFrequency: 'hourly' as const,
          priority: 0.75,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  } catch {
    // Keep static sitemap entries if market feed is unreachable during build
  }

  return [...staticRoutes, ...assetRoutes];
}
