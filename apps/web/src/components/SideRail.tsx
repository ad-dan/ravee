'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  Activity,
  Bell,
  Layers,
  Zap,
  Newspaper,
  Briefcase,
  Search,
  Terminal,
  Wallet,
  LogOut,
} from 'lucide-react';
import { RaveeMark } from './RaveeMark';
import { useUI } from './Providers';
import { useAlerts } from '@/hooks/useAlerts';
import { getMarketClockStatus, shortAddress, type MarketClockStatus } from '@/lib/format';

const NAV_ITEMS = [
  { href: '/markets', label: 'Markets', icon: Activity },
  { href: '/baskets', label: 'Baskets', icon: Layers },
  { href: '/leverage', label: 'Leverage', icon: Zap },
  { href: '/news', label: 'News', icon: Newspaper },
  { href: '/portfolio', label: 'Portfolio', icon: Briefcase },
];

export function SideRail() {
  const pathname = usePathname();
  const { publicKey, connected, disconnect } = useWallet();
  const { openWalletModal, openCommandPalette, openCopilot, openAlertsDrawer } = useUI();
  const { unreadCount, alerts } = useAlerts();
  const activeAlertCount = alerts.filter((a) => a.status === 'active').length;
  const [clock, setClock] = useState<MarketClockStatus | null>(null);

  useEffect(() => {
    setClock(getMarketClockStatus());
    const id = setInterval(() => setClock(getMarketClockStatus()), 60_000);
    return () => clearInterval(id);
  }, []);

  const isActive = (href: string) =>
    href === '/markets'
      ? pathname === '/markets' || pathname.startsWith('/asset/')
      : pathname.startsWith(href);

  return (
    <>
      {/* Desktop 76px Industrial Hardware Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex fixed inset-y-0 left-0 z-40 w-[76px] flex-col justify-between bg-[#060607] border-r border-white/[0.11]"
      >
        <div className="flex flex-col w-full">
          {/* Brand Cap */}
          <Link
            href="/"
            className="group h-[72px] w-full bg-[#FF7A00] hover:bg-[#FF8F24] text-[#060607] flex flex-col items-center justify-center gap-1 border-b border-black/40 transition-colors duration-150"
            aria-label="Ravee Home"
          >
            <RaveeMark size={26} inverted interactive />
            <span className="font-pixel text-[12px] font-bold tracking-[-0.02em] lowercase leading-none">
              ravee
            </span>
          </Link>

          <nav
            className="flex flex-col w-full divide-y divide-white/[0.11] border-b border-white/[0.11]"
            aria-label="Desktop sections"
          >
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative h-[68px] w-full flex flex-col items-center justify-center gap-1.5 transition-[background-color,color] duration-150 ${
                    active
                      ? 'bg-[#111317] text-[#F5F5F7]'
                      : 'bg-[#060607] text-[#A1A7B3] hover:bg-[#0B0C0E] hover:text-[#F5F5F7]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="te-rail-indicator absolute inset-y-0 left-0 w-[3px] bg-[#FF7A00]"
                    />
                  )}
                  <Icon
                    className={`w-[18px] h-[18px] ${
                      active ? 'text-[#FF7A00]' : ''
                    }`}
                  />
                  <span className="text-[11px] font-semibold leading-none">{label}</span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={openCommandPalette}
              title="Search markets (⌘K)"
              aria-label="Search markets"
              className="h-[68px] w-full bg-[#060607] text-[#A1A7B3] hover:bg-[#0B0C0E] hover:text-[#F5F5F7] flex flex-col items-center justify-center gap-1.5 transition-[background-color,color] duration-150 cursor-pointer"
            >
              <Search className="w-[18px] h-[18px]" />
              <span className="text-[11px] font-semibold leading-none">Search</span>
            </button>

            <button
              type="button"
              onClick={openAlertsDrawer}
              title={
                unreadCount > 0
                  ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`
                  : `Alerts (${activeAlertCount} active)`
              }
              aria-label="Open alerts"
              className="relative h-[68px] w-full bg-[#060607] text-[#A1A7B3] hover:bg-[#0B0C0E] hover:text-[#F5F5F7] flex flex-col items-center justify-center gap-1.5 transition-[background-color,color] duration-150 cursor-pointer"
            >
              <div className="relative">
                <Bell
                  className={`w-[18px] h-[18px] ${
                    unreadCount > 0 ? 'text-[#FF7A00]' : ''
                  }`}
                />
                {unreadCount > 0 ? (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FF7A00] text-[#060607] text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                ) : activeAlertCount > 0 ? (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#00DC82]" />
                ) : null}
              </div>
              <span className="text-[11px] font-semibold leading-none">Alerts</span>
            </button>

            <button
              type="button"
              onClick={() => openCopilot()}
              title="Ask Ravee (⌘J)"
              aria-label="Ask Ravee"
              className="h-[68px] w-full bg-[#060607] text-[#FF7A00] hover:bg-[#FF7A00] hover:text-[#060607] flex flex-col items-center justify-center gap-1.5 transition-[background-color,color] duration-150 cursor-pointer"
            >
              <Terminal className="w-[18px] h-[18px]" />
              <span className="text-[11px] font-bold leading-none">Ask</span>
            </button>
          </nav>
        </div>

        {/* Bottom Hardware Telemetry + Wallet */}
        <div className="flex flex-col w-full border-t border-white/[0.11]">
          {clock && (
            <div
              className="py-3 px-1 flex flex-col items-center justify-center gap-1 border-b border-white/[0.11] bg-[#08090B]"
              title={
                clock.nyseOpen
                  ? 'Wall Street open · Solana RWA markets open 24/7'
                  : 'Wall Street after hours · Solana RWA markets open 24/7'
              }
            >
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#00DC82] te-led-pulse" />
                <span className="text-[11px] font-semibold text-[#F5F5F7] tabular-nums">
                  24/7
                </span>
              </div>
              <span className="text-[10px] text-[#7C8391] leading-none">
                {clock.nyseOpen ? 'NYSE on' : 'After hrs'}
              </span>
            </div>
          )}

          {connected && publicKey ? (
            <div className="flex flex-col w-full divide-y divide-white/[0.11]">
              <Link
                href="/portfolio"
                title={`Connected wallet: ${publicKey.toBase58()}`}
                className="py-3 bg-[#0B0C0E] hover:bg-[#111317] flex flex-col items-center justify-center gap-1 transition-colors duration-150"
              >
                <span className="w-2 h-2 rounded-full bg-[#00DC82]" />
                <span className="text-[11px] font-semibold text-[#F5F5F7] tabular-nums">
                  {shortAddress(publicKey.toBase58(), 2)}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void disconnect()}
                title="Disconnect wallet"
                aria-label="Disconnect wallet"
                className="py-2.5 bg-[#060607] text-[#7C8391] hover:text-[#F5F5F7] hover:bg-[#111317] flex items-center justify-center transition-colors duration-150 cursor-pointer"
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

      {/* Mobile Compact Sticky Top Header */}
      <header className="flex md:hidden sticky top-0 z-40 items-center justify-between px-4 h-14 bg-[#060607]/95 backdrop-blur-md border-b border-white/[0.11]">
        <Link href="/" className="group flex items-center gap-2.5 min-h-[44px]" aria-label="Ravee Home">
          <RaveeMark size={24} interactive />
          <div className="flex items-center gap-2">
            <span className="font-pixel text-[18px] font-bold text-[#F5F5F7] lowercase leading-none">
              ravee
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#A1A7B3] tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00DC82]" />
              24/7
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAlertsDrawer}
            aria-label="Open alerts"
            className="relative te-btn-outline min-h-[38px] w-[38px] flex items-center justify-center cursor-pointer"
          >
            <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-[#FF7A00]' : 'text-[#A1A7B3]'}`} />
            {unreadCount > 0 ? (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FF7A00] text-[#060607] text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            ) : activeAlertCount > 0 ? (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#00DC82]" />
            ) : null}
          </button>

          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="Search markets"
            className="te-dashed-slot min-h-[38px] px-3 py-1.5 text-[13px] text-[#F5F5F7] cursor-pointer inline-flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5 text-[#FF7A00]" />
            <span>Search</span>
          </button>

          {connected && publicKey ? (
            <button
              type="button"
              onClick={openWalletModal}
              aria-label="Wallet options"
              className="te-btn-outline min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] tabular-nums cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#00DC82]" />
              {shortAddress(publicKey.toBase58(), 3)}
            </button>
          ) : (
            <button
              type="button"
              onClick={openWalletModal}
              className="te-btn-orange min-h-[38px] px-3.5 py-1.5 text-[13px] font-bold cursor-pointer"
            >
              Connect
            </button>
          )}
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar with Safe-Area Support */}
      <nav
        aria-label="Mobile navigation"
        style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom, 0px))' }}
        className="flex md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B0C0E]/95 backdrop-blur-md border-t border-white/[0.11] divide-x divide-white/[0.08]"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex-1 min-h-[54px] pt-1.5 pb-1 flex flex-col items-center justify-center gap-1 transition-colors duration-150 ${
                active ? 'bg-[#111317] text-[#F5F5F7] font-semibold' : 'text-[#A1A7B3]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-0 h-[2.5px] bg-[#FF7A00]"
                />
              )}
              <Icon className={`w-4 h-4 ${active ? 'text-[#FF7A00]' : ''}`} />
              <span className="text-[11px] leading-none">{label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => openCopilot()}
          className="flex-1 min-h-[54px] pt-1.5 pb-1 flex flex-col items-center justify-center gap-1 text-[#FF7A00] font-semibold cursor-pointer hover:bg-[#111317] transition-colors duration-150"
        >
          <Terminal className="w-4 h-4" />
          <span className="text-[11px] leading-none">Ask</span>
        </button>
      </nav>
    </>
  );
}
