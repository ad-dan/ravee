import type { Metadata } from 'next';
import { DM_Sans, Silkscreen } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/Providers';
import { SideRail } from '@/components/SideRail';
import { RaveeMark } from '@/components/RaveeMark';

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const silkscreen = Silkscreen({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-pixel',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ravee · real-world markets on solana',
  description:
    'Track US stocks, ETFs, treasuries, and gold on Solana 24/7 with live prices and on-chain depth.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${dmSans.variable} ${silkscreen.variable} dark`}>
      <body className="min-h-screen bg-black text-white antialiased">
        <Providers>
          <SideRail />
          <div className="min-h-screen flex flex-col md:pl-[72px] pb-16 md:pb-0">
            <main className="flex-1">{children}</main>
            <footer className="border-t border-white/[0.14]">
              <div className="px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <RaveeMark size={16} />
                  <span className="font-pixel text-[14px] text-white lowercase">
                    ravee
                  </span>
                  <span className="text-white/25">/</span>
                  <span className="text-[13px] text-[#767b85]">
                    Real-world markets on Solana, open 24/7
                  </span>
                </div>
                <div className="text-[13px] text-[#767b85]">
                  Live data by CoinGecko and GeckoTerminal
                </div>
              </div>
            </footer>
          </div>
        </Providers>
      </body>
    </html>
  );
}
