'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  CheckCheck,
  GitCompare,
  Newspaper,
  Pause,
  Percent,
  Play,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { AlertKind, RwaAlert } from '@ravee/shared';
import { useAlerts } from '@/hooks/useAlerts';
import { formatPrice } from '@/lib/format';

function formatTimeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d`;
}

interface AlertsDrawerProps {
  open: boolean;
  onClose: () => void;
}

function kindIcon(kind: AlertKind) {
  switch (kind) {
    case 'price_above':
      return <TrendingUp className="w-3.5 h-3.5 text-[#00DC82]" />;
    case 'price_below':
      return <TrendingDown className="w-3.5 h-3.5 text-[#FF3B5C]" />;
    case 'pct_move':
      return <Percent className="w-3.5 h-3.5 text-[#FF7A00]" />;
    case 'spread_gt':
      return <GitCompare className="w-3.5 h-3.5 text-[#FF7A00]" />;
    case 'news_impact':
      return <Newspaper className="w-3.5 h-3.5 text-[#60A5FA]" />;
  }
}

function ruleSummary(alert: RwaAlert): string {
  switch (alert.kind) {
    case 'price_above':
      return `≥ ${formatPrice(alert.threshold)}`;
    case 'price_below':
      return `≤ ${formatPrice(alert.threshold)}`;
    case 'pct_move':
      return `±${alert.threshold ?? 0}% (24h)`;
    case 'spread_gt':
      return `Spread ≥ ${alert.threshold ?? 0}%`;
    case 'news_impact':
      return 'Big news';
  }
}

export function AlertsDrawer({ open, onClose }: AlertsDrawerProps) {
  const {
    alerts,
    events,
    unreadCount,
    isGuest,
    setAlertStatus,
    removeAlert,
    markRead,
  } = useAlerts();

  const [tab, setTab] = useState<'inbox' | 'rules'>('inbox');
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => setVisible(true));
      });
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const timer = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (events.length === 0 && alerts.length > 0) {
      setTab('rules');
    } else if (unreadCount > 0) {
      setTab('inbox');
    }
  }, [open, events.length, alerts.length, unreadCount]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Alerts"
    >
      <div
        className={`w-full sm:w-[420px] h-dvh bg-[#060607] border-l border-white/[0.18] flex flex-col overscroll-contain transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-[64px] px-5 bg-[#0B0C0E] border-b border-white/[0.11] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 bg-[#FF7A00] text-[#060607] flex items-center justify-center">
              <Bell className="w-4 h-4" />
            </span>
            <span className="font-pixel text-[15px] font-bold text-[#F5F5F7] lowercase leading-none">
              alerts
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markRead()}
                title="Mark all read"
                aria-label="Mark all read"
                className="p-2 text-[#A1A7B3] hover:text-[#F5F5F7] border border-transparent hover:border-white/20 transition-colors cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close alerts"
              className="p-2 text-[#A1A7B3] hover:text-[#F5F5F7] border border-transparent hover:border-white/20 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 border-b border-white/[0.11] divide-x divide-white/[0.11] bg-[#08090B] shrink-0">
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`relative py-3 text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              tab === 'inbox'
                ? 'bg-[#111317] text-[#F5F5F7]'
                : 'text-[#7C8391] hover:text-[#F5F5F7]'
            }`}
          >
            {tab === 'inbox' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 inset-x-0 h-[2px] bg-[#FF7A00]"
              />
            )}
            <span>Inbox</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#FF7A00] text-[#060607] tabular-nums leading-none">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`relative py-3 text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              tab === 'rules'
                ? 'bg-[#111317] text-[#F5F5F7]'
                : 'text-[#7C8391] hover:text-[#F5F5F7]'
            }`}
          >
            {tab === 'rules' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 inset-x-0 h-[2px] bg-[#FF7A00]"
              />
            )}
            <span>Rules</span>
            <span className="text-[11px] text-[#7C8391] tabular-nums">{alerts.length}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.08]">
          {tab === 'inbox' ? (
            events.length === 0 ? (
              <div className="px-6 py-16 text-center space-y-2">
                <div className="font-pixel text-[14px] text-[#F5F5F7]">nothing yet</div>
                <p className="text-[12.5px] text-[#7C8391]">
                  Open any asset to set an alert.
                </p>
              </div>
            ) : (
              events.map((ev) => (
                <Link
                  key={ev.id}
                  href={`/asset/${ev.coingecko_id}`}
                  onClick={() => {
                    if (!ev.read) void markRead(ev.id);
                    onClose();
                  }}
                  className={`block px-5 py-3.5 transition-colors hover:bg-[#111317] ${
                    ev.read ? 'bg-[#060607]' : 'bg-[#0D1014]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 shrink-0">{kindIcon(ev.kind)}</div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[#F5F5F7] leading-snug">
                          {ev.title}
                        </span>
                        <span className="text-[11px] text-[#7C8391] tabular-nums shrink-0">
                          {formatTimeAgo(ev.created_at)}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#A1A7B3] leading-relaxed">
                        {ev.summary}
                      </p>
                    </div>
                  </div>
                </Link>
              ))
            )
          ) : alerts.length === 0 ? (
            <div className="px-6 py-16 text-center space-y-2">
              <div className="font-pixel text-[14px] text-[#F5F5F7]">no alerts</div>
              <p className="text-[12.5px] text-[#7C8391]">
                Pick an asset in{' '}
                <Link
                  href="/markets"
                  onClick={onClose}
                  className="text-[#FF7A00] hover:underline"
                >
                  Markets
                </Link>{' '}
                to add one.
              </p>
            </div>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className="px-5 py-3.5 bg-[#060607] hover:bg-[#0B0C0E] transition-colors flex items-center justify-between gap-3"
              >
                <Link
                  href={`/asset/${alert.coingecko_id}`}
                  onClick={onClose}
                  className="min-w-0 flex-1 flex items-center gap-3"
                >
                  <div className="shrink-0">{kindIcon(alert.kind)}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-[#F5F5F7] truncate">
                        {alert.symbol}
                      </span>
                      <span className="text-[12px] text-[#A1A7B3] tabular-nums truncate">
                        {ruleSummary(alert)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#7C8391] flex items-center gap-1.5 mt-0.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          alert.status === 'active'
                            ? 'bg-[#00DC82]'
                            : alert.status === 'triggered'
                              ? 'bg-[#FF7A00]'
                              : 'bg-[#7C8391]'
                        }`}
                      />
                      <span className="capitalize">{alert.status}</span>
                      {alert.last_triggered_at && (
                        <span>· {formatTimeAgo(alert.last_triggered_at)}</span>
                      )}
                    </div>
                  </div>
                </Link>

                <div className="flex items-center gap-1 shrink-0">
                  {alert.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => void setAlertStatus(alert.id, 'paused')}
                      title="Pause"
                      aria-label="Pause alert"
                      className="p-1.5 text-[#7C8391] hover:text-[#F5F5F7] hover:bg-white/[0.06] cursor-pointer transition-colors"
                    >
                      <Pause className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void setAlertStatus(alert.id, 'active')}
                      title={alert.status === 'triggered' ? 'Re-arm' : 'Resume'}
                      aria-label={alert.status === 'triggered' ? 'Re-arm alert' : 'Resume alert'}
                      className="p-1.5 text-[#7C8391] hover:text-[#00DC82] hover:bg-white/[0.06] cursor-pointer transition-colors"
                    >
                      {alert.status === 'triggered' ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void removeAlert(alert.id)}
                    title="Delete"
                    aria-label="Delete alert"
                    className="p-1.5 text-[#7C8391] hover:text-[#FF3B5C] hover:bg-white/[0.06] cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Quiet Guest Note */}
        {isGuest && (
          <div className="px-5 py-2.5 bg-[#0B0C0E] border-t border-white/[0.11] text-[11px] text-[#7C8391]">
            Saved in this browser. Connect a wallet to sync.
          </div>
        )}
      </div>
    </div>
  );
}

export function AlertToastStack() {
  const { toasts, dismissToast, markRead } = useAlerts();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 right-4 z-50 flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-[340px] pointer-events-none"
    >
      {toasts.map(({ event }) => (
        <div
          key={event.id}
          className="pointer-events-auto bg-[#0B0C0E] border border-white/[0.16] border-l-2 border-l-[#FF7A00] shadow-[0_12px_36px_rgba(0,0,0,0.8)] px-3.5 py-3 flex items-start gap-2.5"
        >
          <div className="mt-0.5 shrink-0">{kindIcon(event.kind)}</div>
          <Link
            href={`/asset/${event.coingecko_id}`}
            onClick={() => {
              void markRead(event.id);
              dismissToast(event.id);
            }}
            className="min-w-0 flex-1 space-y-0.5"
          >
            <div className="text-[13px] font-semibold text-[#F5F5F7] leading-snug">
              {event.title}
            </div>
            <p className="text-[11.5px] text-[#A1A7B3] line-clamp-2">{event.summary}</p>
          </Link>
          <button
            type="button"
            onClick={() => dismissToast(event.id)}
            aria-label="Dismiss"
            className="p-1 text-[#7C8391] hover:text-[#F5F5F7] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
