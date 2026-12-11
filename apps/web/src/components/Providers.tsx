'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { WatchlistProvider } from '@/hooks/useWatchlist';
import { AlertsProvider } from '@/hooks/useAlerts';
import type { CopilotLaunchOptions } from './CopilotDrawer';
import type { CreateAlertTarget } from './CreateAlertModal';
import { AlertToastStack } from './AlertsDrawer';

const WalletModal = dynamic(() => import('./WalletModal').then((m) => m.WalletModal), {
  ssr: false,
});
const CommandPalette = dynamic(() => import('./CommandPalette').then((m) => m.CommandPalette), {
  ssr: false,
});
const CopilotDrawer = dynamic(() => import('./CopilotDrawer').then((m) => m.CopilotDrawer), {
  ssr: false,
});
const AlertsDrawer = dynamic(() => import('./AlertsDrawer').then((m) => m.AlertsDrawer), {
  ssr: false,
});
const CreateAlertModal = dynamic(
  () => import('./CreateAlertModal').then((m) => m.CreateAlertModal),
  { ssr: false }
);

interface UIContextValue {
  openWalletModal: () => void;
  openCommandPalette: () => void;
  openCopilot: (opts?: CopilotLaunchOptions) => void;
  openAlertsDrawer: () => void;
  openCreateAlert: (target: CreateAlertTarget) => void;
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
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [createAlertTarget, setCreateAlertTarget] = useState<CreateAlertTarget | null>(null);
  const [walletMounted, setWalletMounted] = useState(false);
  const [commandMounted, setCommandMounted] = useState(false);
  const [copilotMounted, setCopilotMounted] = useState(false);
  const [alertsMounted, setAlertsMounted] = useState(false);
  const [createAlertMounted, setCreateAlertMounted] = useState(false);
  const [copilotLaunch, setCopilotLaunch] = useState<CopilotLaunchOptions | null>(null);

  const openWalletModal = useCallback(() => {
    setWalletMounted(true);
    setWalletModalOpen(true);
  }, []);

  const openCommandPalette = useCallback(() => {
    setCommandMounted(true);
    setCommandOpen(true);
  }, []);

  const openCopilot = useCallback((opts?: CopilotLaunchOptions) => {
    setCommandOpen(false);
    setAlertsDrawerOpen(false);
    if (opts) setCopilotLaunch(opts);
    setCopilotMounted(true);
    setCopilotOpen(true);
  }, []);

  const openAlertsDrawer = useCallback(() => {
    setCommandOpen(false);
    setCopilotOpen(false);
    setAlertsMounted(true);
    setAlertsDrawerOpen(true);
  }, []);

  const openCreateAlert = useCallback((target: CreateAlertTarget) => {
    setCreateAlertTarget(target);
    setCreateAlertMounted(true);
  }, []);

  const consumeCopilotLaunch = useCallback(() => {
    setCopilotLaunch(null);
  }, []);

  // Global Cmd+K (search) and Cmd+J (Ask Ravee) shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCopilotOpen(false);
        setCommandMounted(true);
        setCommandOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setCommandOpen(false);
        setCopilotMounted(true);
        setCopilotOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const uiValue = useMemo(
    () => ({
      openWalletModal,
      openCommandPalette,
      openCopilot,
      openAlertsDrawer,
      openCreateAlert,
    }),
    [openWalletModal, openCommandPalette, openCopilot, openAlertsDrawer, openCreateAlert]
  );

  const handleWalletError = useCallback((error: Error) => {
    // Wallet rejections and not-ready states are handled inline in UI flows
    if (process.env.NODE_ENV === 'development') {
      console.warn('[ravee] wallet adapter:', error.message);
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider wallets={wallets} autoConnect onError={handleWalletError}>
          <WatchlistProvider>
            <AlertsProvider>
              <UIContext.Provider value={uiValue}>
                {children}
                <AlertToastStack />
                {walletMounted && (
                  <WalletModal
                    open={walletModalOpen}
                    onClose={() => setWalletModalOpen(false)}
                  />
                )}
                {commandMounted && (
                  <CommandPalette
                    open={commandOpen}
                    onClose={() => setCommandOpen(false)}
                  />
                )}
                {copilotMounted && (
                  <CopilotDrawer
                    open={copilotOpen}
                    onClose={() => setCopilotOpen(false)}
                    launchOptions={copilotLaunch}
                    onConsumeLaunchOptions={consumeCopilotLaunch}
                  />
                )}
                {alertsMounted && (
                  <AlertsDrawer
                    open={alertsDrawerOpen}
                    onClose={() => setAlertsDrawerOpen(false)}
                  />
                )}
                {createAlertMounted && (
                  <CreateAlertModal
                    open={createAlertTarget !== null}
                    target={createAlertTarget}
                    onClose={() => setCreateAlertTarget(null)}
                  />
                )}
              </UIContext.Provider>
            </AlertsProvider>
          </WatchlistProvider>
        </WalletProvider>
      </ConnectionProvider>
    </QueryClientProvider>
  );
}
