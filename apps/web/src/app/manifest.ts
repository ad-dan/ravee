import type { MetadataRoute } from 'next';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_NAME } from '@/lib/seo';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: DEFAULT_TITLE,
    short_name: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    start_url: '/markets',
    display: 'standalone',
    background_color: '#060607',
    theme_color: '#060607',
    categories: ['finance', 'business'],
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}
