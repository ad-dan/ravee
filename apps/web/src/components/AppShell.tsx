'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { SideRail } from './SideRail';
import { RaveeMark } from './RaveeMark';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLanding = pathname === '/';

  if (isLanding) {
    return <main className="min-h-screen w-full">{children}</main>;
  }

  return (
    <>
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
    </>
  );
}
