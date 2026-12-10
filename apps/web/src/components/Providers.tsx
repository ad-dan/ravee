'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { WatchlistProvider } from '@/hooks/useWatchlist';
import { WalletModal } from './WalletModal';
import { CommandPalette } from './CommandPalette';

interface UIContextValue {
  openWalletModal: () => void;
  openCommandPalette: () => void;
}

const UIContext = createContext<UIContextValue | null>(null);

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside Providers');
  return ctx;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );

  const endpoint =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com';

  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const uiValue = useMemo(
    () => ({
      openWalletModal: () => setWalletModalOpen(true),
      openCommandPalette: () => setCommandOpen(true),
    }),
    []
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider wallets={wallets} autoConnect>
          <WatchlistProvider>
            <UIContext.Provider value={uiValue}>
              {children}
              <WalletModal
                open={walletModalOpen}
                onClose={() => setWalletModalOpen(false)}
              />
              <CommandPalette
                open={commandOpen}
                onClose={() => setCommandOpen(false)}
              />
            </UIContext.Provider>
          </WatchlistProvider>
        </WalletProvider>
      </ConnectionProvider>
    </QueryClientProvider>
  );
}
