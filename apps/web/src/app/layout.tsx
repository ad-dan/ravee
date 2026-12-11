import type { Metadata, Viewport } from 'next';
import { Doto, Geist } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/Providers';
import { SideRail } from '@/components/SideRail';
import { RaveeMark } from '@/components/RaveeMark';

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const doto = Doto({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-pixel',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#060607',
};

export const metadata: Metadata = {
  title: 'ravee · real-world markets on solana',
  description:
    'Track and trade US stocks, ETFs, bonds, and gold on Solana, 24/7.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} ${doto.variable} dark`}>
      <body className="min-h-screen bg-[#060607] text-[#F5F5F7] antialiased">
        <Providers>
          <SideRail />
          <div className="min-h-screen flex flex-col md:pl-[76px] pb-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:pb-0">
            <main className="flex-1 min-w-0">{children}</main>
            <footer className="border-t border-white/[0.11] bg-[#060607]">
              <div className="px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <RaveeMark size={18} />
                  <span className="font-pixel text-[15px] font-bold tracking-[-0.02em] text-[#F5F5F7] lowercase">
                    ravee
                  </span>
                </div>
                <div className="text-[12px] text-[#7C8391]">
                  Data: CoinGecko &amp; GeckoTerminal
                </div>
              </div>
            </footer>
          </div>
        </Providers>
      </body>
    </html>
  );
}
