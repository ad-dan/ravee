'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import type { RwaAsset } from '@ravee/shared';
import { getSupabaseClient } from '@/lib/supabase';

const STORAGE_KEY = 'ravee:watchlist:v1';
const SEEDED_KEY = 'ravee:watchlist:seeded:v1';

interface WatchlistContextValue {
  ids: string[];
  isWatched: (coingeckoId: string) => boolean;
  toggle: (coingeckoId: string) => void;
  seedIfEmpty: (assets: RwaAsset[]) => void;
  syncedWithWallet: boolean;
}

const WatchlistContext = createContext<WatchlistContextValue | null>(null);

export function WatchlistProvider({ children }: { children: React.ReactNode }) {
  const { publicKey } = useWallet();
  const walletAddress = publicKey?.toBase58() ?? null;

  const [ids, setIds] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate from localStorage on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setIds(parsed.filter((v): v is string => typeof v === 'string'));
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  // Persist to localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // ignore
    }
  }, [ids, hydrated]);

  // Sync with Supabase when wallet is connected
  useEffect(() => {
    if (!walletAddress) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('ravee_watchlists')
        .select('coingecko_id')
        .eq('wallet_address', walletAddress)
        .order('created_at', { ascending: false });

      if (cancelled || error || !data) return;
      const remoteIds = data.map((r) => r.coingecko_id as string);
      if (remoteIds.length > 0) {
        setIds((prev) => Array.from(new Set([...remoteIds, ...prev])));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [walletAddress]);

  const seedIfEmpty = useCallback(
    (assets: RwaAsset[]) => {
      if (!hydrated || assets.length === 0) return;
      try {
        const alreadySeeded = window.localStorage.getItem(SEEDED_KEY);
        if (alreadySeeded) return;
      } catch {
        return;
      }

      setIds((prev) => {
        if (prev.length > 0) return prev;
        // Pick up to 5 iconic liquid Solana RWAs across categories
        const preferredTickers = ['NVDA', 'SPY', 'TSLA', 'XAU', 'UST', 'AAPL', 'QQQ'];
        const picked: string[] = [];

        for (const ticker of preferredTickers) {
          if (picked.length >= 5) break;
          const match = assets.find(
            (a) =>
              a.underlying_ticker?.toUpperCase() === ticker &&
              !picked.includes(a.coingecko_id)
          );
          if (match) picked.push(match.coingecko_id);
        }

        if (picked.length < 5) {
          for (const a of assets) {
            if (picked.length >= 5) break;
            if (!picked.includes(a.coingecko_id)) picked.push(a.coingecko_id);
          }
        }

        try {
          window.localStorage.setItem(SEEDED_KEY, '1');
        } catch {
          // ignore
        }
        return picked;
      });
    },
    [hydrated]
  );

  const toggle = useCallback(
    (coingeckoId: string) => {
      const exists = ids.includes(coingeckoId);
      setIds((prev) =>
        prev.includes(coingeckoId)
          ? prev.filter((id) => id !== coingeckoId)
          : [coingeckoId, ...prev]
      );

      try {
        window.localStorage.setItem(SEEDED_KEY, '1');
      } catch {
        // ignore
      }

      if (walletAddress) {
        const supabase = getSupabaseClient();
        if (supabase) {
          if (exists) {
            void supabase
              .from('ravee_watchlists')
              .delete()
              .eq('wallet_address', walletAddress)
              .eq('coingecko_id', coingeckoId);
          } else {
            void supabase.from('ravee_watchlists').upsert(
              { wallet_address: walletAddress, coingecko_id: coingeckoId },
              { onConflict: 'wallet_address,coingecko_id' }
            );
          }
        }
      }
    },
    [ids, walletAddress]
  );

  const isWatched = useCallback((id: string) => ids.includes(id), [ids]);

  const value = useMemo(
    () => ({
      ids,
      isWatched,
      toggle,
      seedIfEmpty,
      syncedWithWallet: Boolean(walletAddress),
    }),
    [ids, isWatched, toggle, seedIfEmpty, walletAddress]
  );

  return <WatchlistContext.Provider value={value}>{children}</WatchlistContext.Provider>;
}

export function useWatchlist() {
  const ctx = useContext(WatchlistContext);
  if (!ctx) throw new Error('useWatchlist must be used inside WatchlistProvider');
  return ctx;
}
