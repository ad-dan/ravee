'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Trash2, X } from 'lucide-react';
import {
  assessGroupSpread,
  getCleanAssetDisplay,
  groupAssetsByUnderlying,
  type AlertKind,
  type RwaAlert,
  type RwaAsset,
} from '@ravee/shared';
import { ModalDialog } from './ui/Primitives';
import { AssetAvatar } from './AssetAvatar';
import { useAlerts } from '@/hooks/useAlerts';
import { formatPrice } from '@/lib/format';

export interface CreateAlertTarget {
  asset: RwaAsset;
  peers?: RwaAsset[];
}

interface CreateAlertModalProps {
  open: boolean;
  target: CreateAlertTarget | null;
  onClose: () => void;
}

type TriggerTab = 'price' | 'pct_move' | 'spread' | 'news';

function ruleLabel(alert: RwaAlert): string {
  switch (alert.kind) {
    case 'price_above':
      return `Above ${formatPrice(alert.threshold)}`;
    case 'price_below':
      return `Below ${formatPrice(alert.threshold)}`;
    case 'pct_move':
      return `±${alert.threshold ?? 0}% (24h)`;
    case 'spread_gt':
      return `Spread ≥ ${alert.threshold ?? 0}%`;
    case 'news_impact':
      return 'Big news';
  }
}

function priceDecimals(price: number): number {
  if (price >= 100) return 2;
  if (price >= 1) return 3;
  return 4;
}

export function CreateAlertModal({ open, target, onClose }: CreateAlertModalProps) {
  const { createAlert, removeAlert, getAlertsForAsset } = useAlerts();

  const asset = target?.asset ?? null;
  const peers = target?.peers ?? [];
  const hasPeers = peers.length > 0;
  const currentPrice =
    typeof asset?.price_usd === 'number' && asset.price_usd > 0 ? asset.price_usd : null;

  const liveSpread = useMemo(() => {
    if (!asset || peers.length === 0) return null;
    const groups = groupAssetsByUnderlying([asset, ...peers]);
    if (groups.length === 0) return null;
    return assessGroupSpread(groups[0]);
  }, [asset, peers]);

  const [tab, setTab] = useState<TriggerTab>('price');
  const [priceInput, setPriceInput] = useState('');
  const [pctInput, setPctInput] = useState('5');
  const [spreadInput, setSpreadInput] = useState('0.5');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedLabel, setSavedLabel] = useState<string | null>(null);

  useEffect(() => {
    if (!asset) return;
    setTab('price');
    if (currentPrice !== null) {
      const initial = currentPrice * 0.97;
      setPriceInput(initial.toFixed(priceDecimals(currentPrice)));
    } else {
      setPriceInput('');
    }
    setPctInput('5');
    setSpreadInput(
      liveSpread && liveSpread.spread_pct > 0.3
        ? Math.max(0.5, Number((liveSpread.spread_pct + 0.2).toFixed(1))).toString()
        : '0.5'
    );
    setError(null);
    setSavedLabel(null);
  }, [asset?.coingecko_id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!asset) return null;

  const clean = getCleanAssetDisplay(asset);
  const existingAlerts = getAlertsForAsset(asset.coingecko_id);
  const hasNewsAlert = existingAlerts.some(
    (a) => a.kind === 'news_impact' && a.status === 'active'
  );

  // Derived price target state: direction is inferred automatically from currentPrice
  const parsedPrice = Number(priceInput);
  const validPrice = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null;
  const priceDeltaPct =
    validPrice !== null && currentPrice !== null
      ? ((validPrice - currentPrice) / currentPrice) * 100
      : null;
  const inferredPriceDir: 'price_above' | 'price_below' =
    priceDeltaPct !== null && priceDeltaPct >= 0 ? 'price_above' : 'price_below';
  const clampedPriceSliderPct =
    priceDeltaPct !== null ? Math.max(-25, Math.min(25, priceDeltaPct)) : -3;

  const parsedPct = Number(pctInput);
  const clampedPctSlider = Number.isFinite(parsedPct)
    ? Math.max(0.5, Math.min(25, parsedPct))
    : 5;

  const parsedSpread = Number(spreadInput);
  const clampedSpreadSlider = Number.isFinite(parsedSpread)
    ? Math.max(0.1, Math.min(5, parsedSpread))
    : 0.5;

  const handlePriceSlider = (pctOffset: number) => {
    if (currentPrice === null) return;
    // Snap cleanly past 0 so the user never lands on an ambiguous 0% target
    const effective = Math.abs(pctOffset) < 0.25 ? (pctOffset >= 0 ? 0.5 : -0.5) : pctOffset;
    const next = currentPrice * (1 + effective / 100);
    setPriceInput(next.toFixed(priceDecimals(currentPrice)));
    setError(null);
    setSavedLabel(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedLabel(null);

    let kind: AlertKind;
    let threshold: number | null = null;

    if (tab === 'price') {
      if (validPrice === null) {
        setError('Enter a target price.');
        return;
      }
      kind = inferredPriceDir;
      threshold = validPrice;
    } else if (tab === 'pct_move') {
      if (!Number.isFinite(parsedPct) || parsedPct <= 0 || parsedPct > 500) {
        setError('Enter a % between 0.1 and 500.');
        return;
      }
      kind = 'pct_move';
      threshold = parsedPct;
    } else if (tab === 'spread') {
      if (!Number.isFinite(parsedSpread) || parsedSpread <= 0 || parsedSpread > 100) {
        setError('Enter a spread under 100%.');
        return;
      }
      kind = 'spread_gt';
      threshold = parsedSpread;
    } else {
      kind = 'news_impact';
      threshold = null;
    }

    setSubmitting(true);
    try {
      const created = await createAlert({ asset, kind, threshold });
      setSavedLabel(ruleLabel(created));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const tabs: Array<{ id: TriggerTab; label: string }> = [
    { id: 'price', label: 'Price' },
    { id: 'pct_move', label: '% Move' },
    ...(hasPeers ? [{ id: 'spread' as const, label: 'Spread' }] : []),
    { id: 'news', label: 'News' },
  ];

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel={`Alert for ${clean.displayName}`}
      maxWidthClass="max-w-[360px]"
    >
      <div className="w-full bg-[#060607] border border-white/[0.18] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Header */}
        <div className="h-[50px] px-4 bg-[#0B0C0E] border-b border-white/[0.11] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <AssetAvatar
              src={asset.image_url}
              symbol={clean.displaySymbol}
              name={clean.displayName}
              size={22}
            />
            <span className="font-pixel text-[14px] font-bold text-[#F5F5F7] lowercase truncate">
              {clean.displaySymbol.toLowerCase()} alert
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {currentPrice !== null && (
              <span className="text-[12px] text-[#7C8391] tabular-nums">
                {formatPrice(currentPrice)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-[#A1A7B3] hover:text-[#F5F5F7] transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Trigger Tabs */}
        <div
          className={`grid border-b border-white/[0.11] divide-x divide-white/[0.11] bg-[#08090B] ${
            hasPeers ? 'grid-cols-4' : 'grid-cols-3'
          }`}
          role="tablist"
          aria-label="Alert type"
        >
          {tabs.map(({ id: tabId, label }) => {
            const active = tab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(tabId);
                  setError(null);
                  setSavedLabel(null);
                }}
                className={`relative py-2.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#111317] text-[#F5F5F7]'
                    : 'text-[#7C8391] hover:text-[#F5F5F7]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-0 h-[2px] bg-[#FF7A00]"
                  />
                )}
                {label}
              </button>
            );
          })}
        </div>

        <div className="p-4 space-y-4">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {tab === 'price' && (
              <div className="space-y-3">
                <div className="te-dashed-slot px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1 min-w-0 flex-1">
                    <span className="text-[16px] text-[#7C8391]">$</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={priceInput}
                      onChange={(e) => {
                        setPriceInput(e.target.value);
                        setSavedLabel(null);
                      }}
                      placeholder="0.00"
                      aria-label="Target price"
                      className="w-full bg-transparent text-[22px] font-bold text-[#F5F5F7] tabular-nums focus:outline-none"
                    />
                  </div>
                  {priceDeltaPct !== null && (
                    <span
                      className={`text-[12px] font-semibold tabular-nums shrink-0 ${
                        priceDeltaPct >= 0 ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                      }`}
                    >
                      {priceDeltaPct >= 0 ? '+' : ''}
                      {priceDeltaPct.toFixed(1)}%
                    </span>
                  )}
                </div>

                {currentPrice !== null && (
                  <div className="space-y-1">
                    <div className="relative flex items-center">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-[1px] h-2.5 bg-white/30"
                      />
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={0.5}
                        value={clampedPriceSliderPct}
                        onChange={(e) => handlePriceSlider(Number(e.target.value))}
                        aria-label="Adjust target price"
                        className="te-slider"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#7C8391] tabular-nums">
                      <span>-25%</span>
                      <span
                        className={
                          inferredPriceDir === 'price_above'
                            ? 'text-[#00DC82]'
                            : 'text-[#FF3B5C]'
                        }
                      >
                        {inferredPriceDir === 'price_above' ? 'Rises above' : 'Drops below'}
                      </span>
                      <span>+25%</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'pct_move' && (
              <div className="space-y-3">
                <div className="te-dashed-slot px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1 min-w-0 flex-1">
                    <span className="text-[16px] text-[#7C8391]">±</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="500"
                      value={pctInput}
                      onChange={(e) => {
                        setPctInput(e.target.value);
                        setSavedLabel(null);
                      }}
                      placeholder="5"
                      aria-label="24h percent move"
                      className="w-full bg-transparent text-[22px] font-bold text-[#F5F5F7] tabular-nums focus:outline-none"
                    />
                  </div>
                  <span className="text-[12px] text-[#7C8391] shrink-0">% in 24h</span>
                </div>

                <div className="space-y-1">
                  <input
                    type="range"
                    min={0.5}
                    max={25}
                    step={0.5}
                    value={clampedPctSlider}
                    onChange={(e) => {
                      setPctInput(Number(e.target.value).toString());
                      setSavedLabel(null);
                    }}
                    aria-label="Adjust 24h move percent"
                    className="te-slider"
                  />
                  <div className="flex items-center justify-between text-[11px] text-[#7C8391] tabular-nums">
                    <span>0.5%</span>
                    <span>
                      {currentPrice !== null && Number.isFinite(parsedPct) && parsedPct > 0
                        ? `±${formatPrice((currentPrice * parsedPct) / 100)}`
                        : 'Up or down'}
                    </span>
                    <span>25%</span>
                  </div>
                </div>
              </div>
            )}

            {tab === 'spread' && hasPeers && (
              <div className="space-y-3">
                <div className="te-dashed-slot px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1 min-w-0 flex-1">
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="100"
                      value={spreadInput}
                      onChange={(e) => {
                        setSpreadInput(e.target.value);
                        setSavedLabel(null);
                      }}
                      placeholder="0.5"
                      aria-label="Issuer spread percent"
                      className="w-full bg-transparent text-[22px] font-bold text-[#F5F5F7] tabular-nums focus:outline-none"
                    />
                  </div>
                  <span className="text-[12px] text-[#7C8391] shrink-0">% gap</span>
                </div>

                <div className="space-y-1">
                  <input
                    type="range"
                    min={0.1}
                    max={5}
                    step={0.1}
                    value={clampedSpreadSlider}
                    onChange={(e) => {
                      setSpreadInput(Number(e.target.value).toFixed(1));
                      setSavedLabel(null);
                    }}
                    aria-label="Adjust issuer spread"
                    className="te-slider"
                  />
                  <div className="flex items-center justify-between text-[11px] text-[#7C8391] tabular-nums">
                    <span>0.1%</span>
                    <span>
                      Now {liveSpread ? `${liveSpread.spread_pct.toFixed(2)}%` : '—'}
                    </span>
                    <span>5%</span>
                  </div>
                </div>
              </div>
            )}

            {tab === 'news' && (
              <div className="py-2 text-[13px] text-[#A1A7B3] leading-relaxed">
                {hasNewsAlert ? (
                  <span className="inline-flex items-center gap-1.5 text-[#00DC82] font-semibold">
                    <Check className="w-3.5 h-3.5" />
                    Following {clean.displaySymbol} news.
                  </span>
                ) : (
                  <span>Ping me when big news hits {clean.displayName}.</span>
                )}
              </div>
            )}

            {error && (
              <div className="px-3 py-2 bg-[#FF3B5C]/10 border border-[#FF3B5C]/30 text-[12px] text-[#FF3B5C]">
                {error}
              </div>
            )}

            {savedLabel && (
              <div className="px-3 py-2 bg-[#00DC82]/10 border border-[#00DC82]/30 text-[12px] text-[#00DC82] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Saved · {savedLabel}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || (tab === 'news' && hasNewsAlert)}
              className="w-full py-2.5 te-btn-orange text-[13px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? 'Saving...'
                  : tab === 'news'
                    ? hasNewsAlert
                      ? 'Following'
                      : 'Follow news'
                    : 'Set alert'}
              </span>
            </button>
          </form>

          {existingAlerts.length > 0 && (
            <div className="pt-3 border-t border-white/[0.11] space-y-1.5">
              <div className="divide-y divide-white/[0.08] border border-white/[0.1] max-h-[120px] overflow-y-auto">
                {existingAlerts.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0C0E]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          a.status === 'active'
                            ? 'bg-[#00DC82]'
                            : a.status === 'triggered'
                              ? 'bg-[#FF7A00]'
                              : 'bg-[#7C8391]'
                        }`}
                      />
                      <span className="text-[12px] font-medium text-[#F5F5F7] truncate tabular-nums">
                        {ruleLabel(a)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeAlert(a.id)}
                      aria-label="Delete alert"
                      className="p-1 text-[#7C8391] hover:text-[#FF3B5C] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
