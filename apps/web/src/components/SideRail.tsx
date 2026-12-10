'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  Activity,
  Radio,
  Briefcase,
  Search,
  Terminal,
  Wallet,
  LogOut,
} from 'lucide-react';
import { RaveeMark } from './RaveeMark';
import { useUI } from './Providers';
import { getMarketClockStatus, shortAddress, type MarketClockStatus } from '@/lib/format';

const NAV_ITEMS = [
  { href: '/', label: 'Markets', icon: Activity },
  { href: '/pulse', label: 'Pulse', icon: Radio },
  { href: '/portfolio', label: 'Portfolio', icon: Briefcase },
];

export function SideRail() {
  const pathname = usePathname();
  const { publicKey, connected, disconnect } = useWallet();
  const { openWalletModal, openCommandPalette, openCopilot } = useUI();
  const [clock, setClock] = useState<MarketClockStatus | null>(null);

  useEffect(() => {
    setClock(getMarketClockStatus());
    const id = setInterval(() => setClock(getMarketClockStatus()), 60_000);
    return () => clearInterval(id);
  }, []);

  const isActive = (href: string) =>
    href === '/'
      ? pathname === '/' || pathname.startsWith('/asset/')
      : pathname.startsWith(href);

  return (
    <>
      {/* Desktop Sharp 72px Teenage Engineering Grid Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex fixed inset-y-0 left-0 z-40 w-[72px] flex-col justify-between bg-black border-r border-white/[0.14]"
      >
        {/* Top: Solid Orange Brand Block + Sharp Grid Nav Cells */}
        <div className="flex flex-col w-full">
          <Link
            href="/"
            className="h-[72px] w-full bg-[#FF5500] hover:bg-[#FF6A1F] text-black flex flex-col items-center justify-center gap-1 border-b border-black transition-colors"
            aria-label="Ravee Home"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="10.5" r="5" fill="#000000" />
              <rect x="3" y="17" width="18" height="2.4" fill="#000000" />
            </svg>
            <span className="font-pixel text-[11px] font-bold tracking-[-0.02em] lowercase leading-none">
              ravee
            </span>
          </Link>

          <nav className="flex flex-col w-full divide-y divide-white/[0.14] border-b border-white/[0.14]">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`h-[68px] w-full flex flex-col items-center justify-center gap-1.5 transition-colors duration-150 ${
                    active
                      ? 'bg-white text-black'
                      : 'bg-black text-[#a8adb8] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  <span className="text-[11px] font-semibold leading-none">{label}</span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={openCommandPalette}
              title="Search markets (⌘K)"
              aria-label="Search markets"
              className="h-[68px] w-full bg-black text-[#a8adb8] hover:bg-white/[0.06] hover:text-white flex flex-col items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer"
            >
              <Search className="w-[18px] h-[18px]" />
              <span className="text-[11px] font-semibold leading-none">Search</span>
            </button>

            <button
              type="button"
              onClick={() => openCopilot()}
              title="Open Ravee Copilot (⌘J)"
              aria-label="Open Ravee Copilot"
              className="h-[68px] w-full bg-black text-[#FF5500] hover:bg-[#FF5500] hover:text-black flex flex-col items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer"
            >
              <Terminal className="w-[18px] h-[18px]" />
              <span className="text-[11px] font-bold leading-none">Copilot</span>
            </button>
          </nav>
        </div>

        {/* Bottom: 24/7 Status Cell + Wallet Block */}
        <div className="flex flex-col w-full border-t border-white/[0.14]">
          {clock && (
            <div
              className="py-3 flex flex-col items-center justify-center gap-1 border-b border-white/[0.14]"
              title={
                clock.nyseOpen
                  ? 'Wall Street open · Solana 24/7'
                  : 'Wall Street after hours · Solana open 24/7'
              }
            >
              <span className="w-2 h-2 bg-[#00E676]" />
              <span className="text-[11px] font-semibold text-white tabular-nums">
                24/7
              </span>
            </div>
          )}

          {connected && publicKey ? (
            <div className="flex flex-col w-full divide-y divide-white/[0.14]">
              <Link
                href="/portfolio"
                title={`Connected: ${publicKey.toBase58()}`}
                className="py-3 bg-black hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1 transition-colors"
              >
                <span className="w-2 h-2 bg-[#00E676]" />
                <span className="text-[11px] font-semibold text-white tabular-nums">
                  {shortAddress(publicKey.toBase58(), 2)}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void disconnect()}
                title="Disconnect wallet"
                aria-label="Disconnect wallet"
                className="py-2.5 bg-black text-[#767b85] hover:text-white hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={openWalletModal}
              title="Connect Solana wallet"
              aria-label="Connect wallet"
              className="h-[68px] w-full te-btn-orange flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-[18px] h-[18px]" />
              <span className="text-[11px] font-bold leading-none">Wallet</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Compact Top Header */}
      <header className="flex md:hidden sticky top-0 z-40 items-center justify-between px-4 h-14 bg-black border-b border-white/[0.14]">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Ravee Home">
          <RaveeMark size={20} />
          <span className="font-pixel text-[17px] text-white lowercase">
            ravee
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="Search markets"
            className="te-dashed-slot px-3 py-1.5 text-[13px] text-white cursor-pointer inline-flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search</span>
          </button>

          {connected && publicKey ? (
            <Link
              href="/portfolio"
              className="te-btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] tabular-nums"
            >
              <span className="w-2 h-2 bg-[#00E676]" />
              {shortAddress(publicKey.toBase58(), 3)}
            </Link>
          ) : (
            <button
              type="button"
              onClick={openWalletModal}
              className="te-btn-orange px-3.5 py-1.5 text-[13px] font-bold cursor-pointer"
            >
              Connect
            </button>
          )}
        </div>
      </header>

      {/* Mobile Bottom Grid Bar */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden fixed bottom-0 inset-x-0 z-40 h-15 bg-black border-t border-white/[0.14] divide-x divide-white/[0.14]"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex-1 flex flex-col items-center justify-center gap-1 ${
                active ? 'bg-white text-black font-semibold' : 'text-[#a8adb8]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[11px]">{label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => openCopilot()}
          className="flex-1 flex flex-col items-center justify-center gap-1 text-[#FF5500] font-semibold cursor-pointer"
        >
          <Terminal className="w-4 h-4" />
          <span className="text-[11px]">Copilot</span>
        </button>
      </nav>
    </>
  );
}
