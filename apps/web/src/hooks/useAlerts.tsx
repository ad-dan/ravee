'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  getCleanAssetDisplay,
  type AlertKind,
  type AlertStatus,
  type RwaAlert,
  type RwaAlertEvent,
  type RwaAsset,
} from '@ravee/shared';
import {
  claimGuestAlertsApi,
  createAlertApi,
  deleteAlertApi,
  fetchUserAlerts,
  markAlertEventsReadApi,
  updateAlertStatusApi,
} from '@/lib/api';
import { getSupabaseClient } from '@/lib/supabase';

const GUEST_ID_KEY = 'ravee:alert-guest-id:v1';
const CLAIMED_WALLETS_KEY = 'ravee:alert-claimed-wallets:v1';

function getOrCreateGuestId(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_ID_KEY);
    if (existing && existing.length >= 12) return existing;
    const raw =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    const next = `guest:${raw}`;
    window.localStorage.setItem(GUEST_ID_KEY, next);
    return next;
  } catch {
    return `guest:${Date.now().toString(36)}`;
  }
}

export interface LiveAlertToast {
  event: RwaAlertEvent;
  receivedAt: number;
}

interface AlertsContextValue {
  ownerId: string | null;
  isGuest: boolean;
  alerts: RwaAlert[];
  events: RwaAlertEvent[];
  unreadCount: number;
  loading: boolean;
  toasts: LiveAlertToast[];
  dismissToast: (eventId: string) => void;
  refresh: () => Promise<void>;
  createAlert: (input: {
    asset: RwaAsset;
    kind: AlertKind;
    threshold?: number | null;
  }) => Promise<RwaAlert>;
  setAlertStatus: (
    alertId: string,
    status: Extract<AlertStatus, 'active' | 'paused'>
  ) => Promise<void>;
  removeAlert: (alertId: string) => Promise<void>;
  markRead: (eventId?: string) => Promise<void>;
  getAlertsForAsset: (coingeckoId: string) => RwaAlert[];
}

const AlertsContext = createContext<AlertsContextValue | null>(null);

export function AlertsProvider({ children }: { children: React.ReactNode }) {
  const { publicKey } = useWallet();
  const walletAddress = publicKey?.toBase58() ?? null;

  const [guestId, setGuestId] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<RwaAlert[]>([]);
  const [events, setEvents] = useState<RwaAlertEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<LiveAlertToast[]>([]);

  const seenEventIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setGuestId(getOrCreateGuestId());
  }, []);

  const ownerId = walletAddress ?? guestId;
  const isGuest = !walletAddress;

  // When a guest connects a wallet, claim any guest alerts into that wallet
  useEffect(() => {
    if (!walletAddress || !guestId) return;
    let claimed: string[] = [];
    try {
      const raw = window.localStorage.getItem(CLAIMED_WALLETS_KEY);
      if (raw) claimed = JSON.parse(raw);
    } catch {
      // ignore
    }
    if (claimed.includes(walletAddress)) return;

    void claimGuestAlertsApi(guestId, walletAddress)
      .then(() => {
        try {
          window.localStorage.setItem(
            CLAIMED_WALLETS_KEY,
            JSON.stringify([...claimed, walletAddress])
          );
        } catch {
          // ignore
        }
      })
      .catch(() => {});
  }, [walletAddress, guestId]);

  const refresh = useCallback(async () => {
    if (!ownerId) return;
    setLoading(true);
    try {
      const snap = await fetchUserAlerts(ownerId);
      setAlerts(snap.alerts);
      setEvents(snap.events);
      for (const ev of snap.events) {
        seenEventIdsRef.current.add(ev.id);
      }
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  }, [ownerId]);

  useEffect(() => {
    if (!ownerId) return;
    void refresh();
  }, [ownerId, refresh]);

  const pushToast = useCallback((event: RwaAlertEvent) => {
    setToasts((prev) => {
      if (prev.some((t) => t.event.id === event.id)) return prev;
      return [{ event, receivedAt: Date.now() }, ...prev].slice(0, 3);
    });
    // Auto-dismiss after 8 seconds
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.event.id !== event.id));
    }, 8000);
  }, []);

  const dismissToast = useCallback((eventId: string) => {
    setToasts((prev) => prev.filter((t) => t.event.id !== eventId));
  }, []);

  // Supabase Realtime subscription for live alert triggers & status updates
  useEffect(() => {
    if (!ownerId) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`ravee-alerts-${ownerId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ravee_alert_events',
          filter: `owner_id=eq.${ownerId}`,
        },
        (payload) => {
          const ev = payload.new as RwaAlertEvent;
          if (!ev?.id || seenEventIdsRef.current.has(ev.id)) return;
          seenEventIdsRef.current.add(ev.id);
          setEvents((prev) => [ev, ...prev.filter((x) => x.id !== ev.id)].slice(0, 60));
          pushToast(ev);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'ravee_alerts',
          filter: `owner_id=eq.${ownerId}`,
        },
        (payload) => {
          const updated = payload.new as RwaAlert;
          if (!updated?.id) return;
          setAlerts((prev) =>
            prev.map((a) => (a.id === updated.id ? updated : a))
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [ownerId, pushToast]);

  const createAlert = useCallback(
    async ({
      asset,
      kind,
      threshold,
    }: {
      asset: RwaAsset;
      kind: AlertKind;
      threshold?: number | null;
    }) => {
      const effectiveOwner = ownerId ?? getOrCreateGuestId();
      const clean = getCleanAssetDisplay(asset);
      const created = await createAlertApi(
        {
          owner_id: effectiveOwner,
          coingecko_id: asset.coingecko_id,
          kind,
          threshold: kind === 'news_impact' ? null : threshold,
        },
        {
          symbol: clean.displaySymbol,
          name: clean.displayName,
          underlying_ticker: asset.underlying_ticker,
        }
      );

      setAlerts((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
      return created;
    },
    [ownerId]
  );

  const setAlertStatus = useCallback(
    async (alertId: string, status: Extract<AlertStatus, 'active' | 'paused'>) => {
      if (!ownerId) return;
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, status } : a))
      );
      try {
        const updated = await updateAlertStatusApi(alertId, ownerId, status);
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      } catch {
        void refresh();
      }
    },
    [ownerId, refresh]
  );

  const removeAlert = useCallback(
    async (alertId: string) => {
      if (!ownerId) return;
      setAlerts((prev) => prev.filter((a) => a.id !== alertId));
      try {
        await deleteAlertApi(alertId, ownerId);
      } catch {
        void refresh();
      }
    },
    [ownerId, refresh]
  );

  const markRead = useCallback(
    async (eventId?: string) => {
      if (!ownerId) return;
      setEvents((prev) =>
        prev.map((e) =>
          !eventId || e.id === eventId ? { ...e, read: true } : e
        )
      );
      try {
        await markAlertEventsReadApi(ownerId, eventId);
      } catch {
        // ignore
      }
    },
    [ownerId]
  );

  const getAlertsForAsset = useCallback(
    (coingeckoId: string) => alerts.filter((a) => a.coingecko_id === coingeckoId),
    [alerts]
  );

  const unreadCount = useMemo(
    () => events.reduce((acc, e) => acc + (e.read ? 0 : 1), 0),
    [events]
  );

  const value = useMemo<AlertsContextValue>(
    () => ({
      ownerId,
      isGuest,
      alerts,
      events,
      unreadCount,
      loading,
      toasts,
      dismissToast,
      refresh,
      createAlert,
      setAlertStatus,
      removeAlert,
      markRead,
      getAlertsForAsset,
    }),
    [
      ownerId,
      isGuest,
      alerts,
      events,
      unreadCount,
      loading,
      toasts,
      dismissToast,
      refresh,
      createAlert,
      setAlertStatus,
      removeAlert,
      markRead,
      getAlertsForAsset,
    ]
  );

  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}

export function useAlerts() {
  const ctx = useContext(AlertsContext);
  if (!ctx) throw new Error('useAlerts must be used inside AlertsProvider');
  return ctx;
}
