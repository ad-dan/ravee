import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@ravee/shared'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  webpack(config) {
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.tsx', '.js'],
      '.mjs': ['.mts', '.mjs'],
      '.cjs': ['.cts', '.cjs'],
    };
    return config;
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'coin-images.coingecko.com' },
      { protocol: 'https', hostname: 'assets.coingecko.com' },
      { protocol: 'https', hostname: '**' },
    ],
  },
};

export default nextConfig;
