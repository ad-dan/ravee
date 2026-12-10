'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { Search, LogOut } from 'lucide-react';
import { RaveeMark } from './RaveeMark';
import { useUI } from './Providers';
import { getMarketClockStatus, shortAddress, type MarketClockStatus } from '@/lib/format';

const NAV_ITEMS = [
  { href: '/', label: 'Markets' },
  { href: '/pulse', label: 'Pulse' },
  { href: '/portfolio', label: 'Portfolio' },
];

export function TopNav() {
  const pathname = usePathname();
  const { publicKey, connected, disconnect } = useWallet();
  const { openWalletModal, openCommandPalette } = useUI();
  const [clock, setClock] = useState<MarketClockStatus | null>(null);

  useEffect(() => {
    setClock(getMarketClockStatus());
    const id = setInterval(() => setClock(getMarketClockStatus()), 60_000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-[#090A0B]/92 backdrop-blur-md border-b border-white/[0.08]">
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 group shrink-0"
            aria-label="Ravee Home"
          >
            <RaveeMark
              size={24}
              className="transition-transform duration-150 group-hover:scale-105"
            />
            <span className="text-[20px] font-semibold tracking-[-0.03em] text-white lowercase">
              ravee
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === '/'
                  ? pathname === '/' || pathname.startsWith('/asset/')
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-1.5 rounded-full text-[15px] font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-[#1D1F23] text-white border border-white/[0.12]'
                      : 'text-[#8c929c] hover:text-white border border-transparent'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {clock && (
            <div
              className="hidden lg:inline-flex items-center gap-2 px-3 py-1.5 text-[13px] text-[#b4b9c2]"
              title="US stock markets close evenings and weekends, while Solana markets stay open 24/7"
            >
              <span className="led-green" />
              <span>
                {clock.nyseOpen ? 'Wall Street open · 24/7' : 'After hours · 24/7 open'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={openCommandPalette}
            className="te-key inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] cursor-pointer"
            aria-label="Search markets"
          >
            <Search className="w-3.5 h-3.5 text-[#8c929c]" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden sm:inline text-[13px] text-[#7a808a]">⌘K</kbd>
          </button>

          {connected && publicKey ? (
            <div className="inline-flex items-center rounded-full border border-white/[0.14] bg-[#151618] overflow-hidden">
              <Link
                href="/portfolio"
                className="inline-flex items-center gap-2 pl-3.5 pr-2.5 py-1.5 text-[13px] font-medium text-white hover:text-[#FF4D00] transition-colors tabular-nums"
              >
                <span className="led-green" />
                {shortAddress(publicKey.toBase58(), 4)}
              </Link>
              <button
                type="button"
                onClick={() => void disconnect()}
                title="Disconnect wallet"
                aria-label="Disconnect wallet"
                className="px-2.5 py-1.5 border-l border-white/[0.1] text-[#8c929c] hover:text-white transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={openWalletModal}
              className="te-orange-key px-4 py-1.5 text-[13px] font-semibold cursor-pointer shrink-0"
            >
              Connect wallet
            </button>
          )}
        </div>
      </div>

      <div className="flex md:hidden items-center justify-around border-t border-white/[0.08] px-4 h-11 bg-[#090A0B]">
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === '/'
              ? pathname === '/' || pathname.startsWith('/asset/')
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`text-[15px] font-medium ${
                active ? 'text-[#FF4D00]' : 'text-[#8c929c]'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
