import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@ravee/shared'],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'coin-images.coingecko.com' },
      { protocol: 'https', hostname: 'assets.coingecko.com' },
      { protocol: 'https', hostname: '**' },
    ],
  },
};

export default nextConfig;
