'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { WatchlistProvider } from '@/hooks/useWatchlist';
import { WalletModal } from './WalletModal';
import { CommandPalette } from './CommandPalette';
import { CopilotDrawer, type CopilotLaunchOptions } from './CopilotDrawer';

interface UIContextValue {
  openWalletModal: () => void;
  openCommandPalette: () => void;
  openCopilot: (opts?: CopilotLaunchOptions) => void;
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
            staleTime: 120_000,
            gcTime: 10 * 60_000,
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
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotLaunch, setCopilotLaunch] = useState<CopilotLaunchOptions | null>(null);

  const openCopilot = useCallback((opts?: CopilotLaunchOptions) => {
    setCommandOpen(false);
    if (opts) setCopilotLaunch(opts);
    setCopilotOpen(true);
  }, []);

  const consumeCopilotLaunch = useCallback(() => {
    setCopilotLaunch(null);
  }, []);

  // Global Cmd+K (search) and Cmd+J (Copilot) shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCopilotOpen(false);
        setCommandOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setCommandOpen(false);
        setCopilotOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const uiValue = useMemo(
    () => ({
      openWalletModal: () => setWalletModalOpen(true),
      openCommandPalette: () => setCommandOpen(true),
      openCopilot,
    }),
    [openCopilot]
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
              <CopilotDrawer
                open={copilotOpen}
                onClose={() => setCopilotOpen(false)}
                launchOptions={copilotLaunch}
                onConsumeLaunchOptions={consumeCopilotLaunch}
              />
            </UIContext.Provider>
          </WatchlistProvider>
        </WalletProvider>
      </ConnectionProvider>
    </QueryClientProvider>
  );
}
