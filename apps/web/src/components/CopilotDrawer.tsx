'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import type {
  CopilotCitation,
  CopilotIntent,
  CopilotMessage,
  CopilotPortfolioHolding,
  RwaAsset,
} from '@ravee/shared';
import {
  Terminal,
  X,
  ArrowUp,
  Square,
  RotateCcw,
  ArrowUpRight,
  ArrowRightLeft,
  Wallet,
} from 'lucide-react';
import { fetchAssets, streamCopilot } from '@/lib/api';
import { formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';
import { CopilotSwapCard } from './CopilotSwapCard';

export interface CopilotLaunchOptions {
  activeAssetId?: string;
  pulseItemId?: string;
  suggestedPrompts?: string[];
}

interface CopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  launchOptions: CopilotLaunchOptions | null;
  onConsumeLaunchOptions: () => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CopilotCitation[];
  intent?: CopilotIntent;
  streaming?: boolean;
  error?: string;
}

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

function renderInlineBold(line: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#F5F5F7]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedCopilotText({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[14px] leading-[1.6] text-[#D4D8E0]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const isLast = idx === lines.length - 1;
        const cursor =
          streaming && isLast ? (
            <span
              aria-hidden="true"
              className="inline-block w-[7px] h-[14px] bg-[#FF7A00] align-middle ml-1 animate-pulse"
            />
          ) : null;

        if (line.trim() === '') {
          return <div key={idx} className="h-1" />;
        }

        if (/^(\s*[-•*]\s+)/.test(line)) {
          const content = line.replace(/^\s*[-•*]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[#FF7A00] font-bold select-none mt-[1px]">›</span>
              <span className="flex-1">
                {renderInlineBold(content)}
                {cursor}
              </span>
            </div>
          );
        }

        return (
          <p key={idx}>
            {renderInlineBold(line)}
            {cursor}
          </p>
        );
      })}
    </div>
  );
}

export function CopilotDrawer({
  open,
  onClose,
  launchOptions,
  onConsumeLaunchOptions,
}: CopilotDrawerProps) {
  const pathname = usePathname();
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [contextAssetId, setContextAssetId] = useState<string | undefined>(undefined);
  const [contextPulseId, setContextPulseId] = useState<string | undefined>(undefined);
  const [contextPrompts, setContextPrompts] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingCharsRef = useRef<string>('');
  const streamDoneRef = useRef<boolean>(true);
  const rafIdRef = useRef<number | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);

  const routeAssetId = useMemo(() => {
    if (!pathname?.startsWith('/asset/')) return undefined;
    const slug = pathname.slice('/asset/'.length).split('/')[0];
    return slug ? decodeURIComponent(slug) : undefined;
  }, [pathname]);

  const effectiveAssetId = contextAssetId ?? routeAssetId;
  const [activeSwapTarget, setActiveSwapTarget] = useState<{
    turnId: string;
    citation: CopilotCitation;
    solanaMint: string;
  } | null>(null);

  const { data: assets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 300 }),
    staleTime: 120_000,
    enabled: open,
  });

  const { data: portfolioHoldings = [] } = useQuery<CopilotPortfolioHolding[]>({
    queryKey: ['ravee-copilot-portfolio', publicKey?.toBase58(), assets.length],
    enabled: open && connected && Boolean(publicKey) && assets.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      if (!publicKey) return [];
      const [legacy, t2022] = await Promise.all([
        connection
          .getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID })
          .catch(() => ({ value: [] })),
        connection
          .getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_2022_PROGRAM_ID })
          .catch(() => ({ value: [] })),
      ]);

      const byMint = new Map<string, RwaAsset>();
      for (const a of assets) byMint.set(a.solana_mint, a);

      const balances = new Map<string, number>();
      for (const acc of [...legacy.value, ...t2022.value]) {
        const info = acc.account.data?.parsed?.info;
        const mint = info?.mint as string | undefined;
        const uiAmount = Number(info?.tokenAmount?.uiAmount ?? 0);
        if (mint && Number.isFinite(uiAmount) && uiAmount > 0 && byMint.has(mint)) {
          balances.set(mint, (balances.get(mint) ?? 0) + uiAmount);
        }
      }

      const holdings: CopilotPortfolioHolding[] = [];
      for (const [mint, balance] of balances.entries()) {
        const asset = byMint.get(mint);
        if (!asset) continue;
        holdings.push({
          coingecko_id: asset.coingecko_id,
          symbol: asset.symbol.toUpperCase(),
          name: asset.name,
          category: asset.category,
          balance: Number(balance.toFixed(6)),
          value_usd: Number((balance * (asset.price_usd ?? 0)).toFixed(2)),
        });
      }
      holdings.sort((a, b) => b.value_usd - a.value_usd);
      return holdings;
    },
  });

  const stopTypingLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    streamDoneRef.current = true;
    const remaining = pendingCharsRef.current;
    pendingCharsRef.current = '';
    stopTypingLoop();

    const targetId = activeTurnIdRef.current;
    if (targetId) {
      setTurns((prev) =>
        prev.map((t) =>
          t.id === targetId
            ? {
                ...t,
                content: t.content + remaining,
                streaming: false,
              }
            : t
        )
      );
      activeTurnIdRef.current = null;
    }
    setIsBusy(false);
  }, [stopTypingLoop]);

  const startTypingLoop = useCallback(
    (turnId: string) => {
      stopTypingLoop();
      const tick = () => {
        const pending = pendingCharsRef.current;
        if (pending.length > 0) {
          const step = pending.length > 140 ? 8 : pending.length > 50 ? 4 : 2;
          const nextSlice = pending.slice(0, step);
          pendingCharsRef.current = pending.slice(step);

          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId ? { ...t, content: t.content + nextSlice } : t
            )
          );
          rafIdRef.current = requestAnimationFrame(tick);
          return;
        }

        if (!streamDoneRef.current) {
          rafIdRef.current = requestAnimationFrame(tick);
          return;
        }

        rafIdRef.current = null;
        activeTurnIdRef.current = null;
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, streaming: false } : t))
        );
        setIsBusy(false);
      };

      rafIdRef.current = requestAnimationFrame(tick);
    },
    [stopTypingLoop]
  );

  const sendMessage = useCallback(
    async (
      rawText: string,
      overrideContext?: { activeAssetId?: string; pulseItemId?: string }
    ) => {
      const text = rawText.trim();
      if (!text) return;

      if (isBusy) {
        stopStreaming();
      }

      const userTurnId = `u-${Date.now()}`;
      const assistantTurnId = `a-${Date.now() + 1}`;

      const sanitizedHistory: CopilotMessage[] = turns
        .filter((t) => !t.error && t.content.trim().length > 0)
        .map((t) => ({
          role: t.role,
          content: t.content.trim().slice(0, 2000),
        }))
        .slice(-19);

      const historyMessages: CopilotMessage[] = [
        ...sanitizedHistory,
        { role: 'user', content: text.slice(0, 2000) },
      ];

      setTurns((prev) => [
        ...prev,
        { id: userTurnId, role: 'user', content: text },
        { id: assistantTurnId, role: 'assistant', content: '', streaming: true },
      ]);
      setInput('');
      setIsBusy(true);

      pendingCharsRef.current = '';
      streamDoneRef.current = false;
      activeTurnIdRef.current = assistantTurnId;

      const controller = new AbortController();
      abortRef.current = controller;
      startTypingLoop(assistantTurnId);

      try {
        await streamCopilot(
          {
            messages: historyMessages,
            activeAssetId: overrideContext?.activeAssetId ?? effectiveAssetId,
            pulseItemId: overrideContext?.pulseItemId ?? contextPulseId,
            portfolio: portfolioHoldings.length > 0 ? portfolioHoldings : undefined,
          },
          {
            onMeta: (meta) => {
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === assistantTurnId
                    ? { ...t, citations: meta.citations, intent: meta.intent }
                    : t
                )
              );
            },
            onDelta: (delta) => {
              pendingCharsRef.current += delta;
            },
            onDone: () => {
              streamDoneRef.current = true;
            },
            onError: (errMsg) => {
              streamDoneRef.current = true;
              pendingCharsRef.current = '';
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === assistantTurnId
                    ? {
                        ...t,
                        content: t.content || `Could not get an answer: ${errMsg}`,
                        error: errMsg,
                        streaming: false,
                      }
                    : t
                )
              );
              setIsBusy(false);
            },
          },
          controller.signal
        );
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          const msg = err instanceof Error ? err.message : 'Network error';
          streamDoneRef.current = true;
          pendingCharsRef.current = '';
          setTurns((prev) =>
            prev.map((t) =>
              t.id === assistantTurnId
                ? {
                    ...t,
                    content: t.content || `Something went wrong: ${msg}`,
                    error: msg,
                    streaming: false,
                  }
                : t
            )
          );
          setIsBusy(false);
        }
      } finally {
        streamDoneRef.current = true;
      }
    },
    [
      isBusy,
      stopStreaming,
      turns,
      effectiveAssetId,
      contextPulseId,
      portfolioHoldings,
      startTypingLoop,
    ]
  );

  useEffect(() => {
    setContextAssetId(undefined);
  }, [pathname]);

  useEffect(() => {
    if (!open || !launchOptions) return;
    setContextAssetId(launchOptions.activeAssetId);
    setContextPulseId(launchOptions.pulseItemId);
    setContextPrompts(launchOptions.suggestedPrompts ?? []);
    onConsumeLaunchOptions();
  }, [open, launchOptions, onConsumeLaunchOptions]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopTypingLoop();
    };
  }, [stopTypingLoop]);

  const activeAssetObj = useMemo(
    () => (effectiveAssetId ? assets.find((a) => a.coingecko_id === effectiveAssetId) : undefined),
    [effectiveAssetId, assets]
  );

  const starterPrompts = useMemo(() => {
    let defaults: string[];
    if (activeAssetObj) {
      const sym = activeAssetObj.symbol.toUpperCase();
      defaults = [
        `Which version of ${activeAssetObj.underlying_ticker ?? sym} has the best price and liquidity?`,
        `How is ${sym} trading today?`,
        `Any news or price gaps on ${sym}?`,
      ];
    } else {
      defaults = [
        'Where are the biggest price gaps right now?',
        'Which gold token is easiest to trade?',
        "Catch me up on today's market news",
      ];
      if (connected && portfolioHoldings.length > 0) {
        defaults.unshift('Review my portfolio');
      }
    }

    if (contextPrompts.length === 0) return defaults;
    const merged: string[] = [];
    for (const p of [...contextPrompts, ...defaults]) {
      const trimmed = p.trim();
      if (trimmed && !merged.includes(trimmed)) {
        merged.push(trimmed);
      }
      if (merged.length >= 4) break;
    }
    return merged;
  }, [activeAssetObj, connected, portfolioHoldings.length, contextPrompts]);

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

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Ask Ravee"
    >
      <div
        className={`w-full sm:w-[460px] h-dvh bg-[#060607] border-l border-white/[0.18] flex flex-col overscroll-contain transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-[64px] px-5 border-b border-white/[0.11] bg-[#0B0C0E] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 bg-[#FF7A00] text-[#060607] flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-pixel text-[15px] font-bold text-[#F5F5F7] leading-none">
                  ask ravee
                </span>
                <span className="te-keycap">⌘J</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  stopStreaming();
                  setTurns([]);
                  setContextPulseId(undefined);
                  setContextPrompts([]);
                }}
                title="Clear conversation"
                aria-label="Clear conversation"
                className="p-2 text-[#A1A7B3] hover:text-[#F5F5F7] border border-transparent hover:border-white/20 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Ask Ravee"
              className="p-2 text-[#A1A7B3] hover:text-[#F5F5F7] border border-white/[0.14] hover:border-white/40 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Context strip */}
        {(activeAssetObj || (connected && portfolioHoldings.length > 0)) && (
          <div className="px-5 py-2 border-b border-white/[0.11] bg-[#08090B] flex flex-wrap items-center gap-2 text-[12px]">
            {activeAssetObj && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[#FF7A00]/45 bg-[#FF7A00]/10 text-[#FF7A00] font-semibold">
                {activeAssetObj.symbol.toUpperCase()}
              </span>
            )}
            {connected && portfolioHoldings.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[#00DC82]/35 bg-[#00DC82]/10 text-[#00DC82] font-semibold tabular-nums">
                <Wallet className="w-3 h-3" />
                {portfolioHoldings.length} {portfolioHoldings.length === 1 ? 'holding' : 'holdings'}
              </span>
            )}
          </div>
        )}

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-5 overscroll-contain">
          {turns.length === 0 ? (
            <div className="space-y-2 pt-1">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="w-full text-left px-3.5 py-3 bg-[#0B0C0E] border border-white/[0.12] hover:border-[#FF7A00] text-[13.5px] text-[#D4D8E0] hover:text-[#F5F5F7] transition-colors duration-150 cursor-pointer flex items-center justify-between gap-3"
                >
                  <span>{prompt}</span>
                  <ArrowUpRight className="w-4 h-4 text-[#FF7A00] shrink-0" />
                </button>
              ))}
            </div>
          ) : (
            turns.map((turn) => (
              <div key={turn.id} className="space-y-2.5">
                {turn.role === 'user' ? (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] px-3.5 py-2.5 bg-[#F5F2EB] text-[#060607] text-[14px] font-medium leading-relaxed">
                      {turn.content}
                    </div>
                  </div>
                ) : (
                  <div className="border-l-2 border-[#FF7A00] pl-3.5 space-y-3">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-[#7C8391]">
                      <span className="text-[#FF7A00] font-pixel">ravee</span>
                      {turn.streaming && <span className="text-[#F5F5F7]">· Thinking</span>}
                    </div>

                    {turn.content ? (
                      <FormattedCopilotText
                        text={turn.content}
                        streaming={turn.streaming}
                      />
                    ) : turn.streaming ? (
                      <div className="flex items-center">
                        <span className="inline-block w-[7px] h-[14px] bg-[#FF7A00] animate-pulse" />
                      </div>
                    ) : (
                      <p className="text-[13.5px] text-[#A1A7B3]">
                        No response received. Try asking again.
                      </p>
                    )}

                    {/* Citations & Quick Swap */}
                    {turn.citations && turn.citations.length > 0 && !turn.streaming && (
                      <div className="pt-1 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {turn.citations.map((c) => {
                            const up = (c.price_change_24h ?? 0) >= 0;
                            const resolvedMint =
                              c.solana_mint ??
                              assets.find((a) => a.coingecko_id === c.coingecko_id)?.solana_mint;
                            const isSwapOpen =
                              activeSwapTarget?.turnId === turn.id &&
                              activeSwapTarget.citation.coingecko_id === c.coingecko_id;
                            return (
                              <div
                                key={c.coingecko_id}
                                className="inline-flex items-stretch bg-[#0B0C0E] border border-white/[0.14] hover:border-[#FF7A00]/60 text-[12px] transition-colors tabular-nums"
                              >
                                <Link
                                  href={`/asset/${c.coingecko_id}`}
                                  onClick={onClose}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 hover:text-[#F5F5F7]"
                                >
                                  <span className="font-semibold text-[#F5F5F7]">
                                    {c.symbol}
                                  </span>
                                  <span className="text-[#A1A7B3]">
                                    {formatPrice(c.price_usd)}
                                  </span>
                                  {c.price_change_24h !== null && (
                                    <span
                                      className={`font-semibold ${
                                        up ? 'text-[#00DC82]' : 'text-[#FF3B5C]'
                                      }`}
                                    >
                                      {formatPercent(c.price_change_24h)}
                                    </span>
                                  )}
                                  {c.dex_liquidity_usd ? (
                                    <span className="text-[#7C8391] hidden sm:inline">
                                      · {formatCompactUsd(c.dex_liquidity_usd)}
                                    </span>
                                  ) : null}
                                  <ArrowUpRight className="w-3 h-3 text-[#7C8391]" />
                                </Link>
                                {resolvedMint && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveSwapTarget(
                                        isSwapOpen
                                          ? null
                                          : { turnId: turn.id, citation: c, solanaMint: resolvedMint }
                                      )
                                    }
                                    title={`Swap ${c.symbol} via Jupiter`}
                                    className={`px-2 py-1 border-l border-white/[0.12] inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                                      isSwapOpen
                                        ? 'bg-[#FF7A00] text-[#060607]'
                                        : 'text-[#FF7A00] hover:bg-[#FF7A00]/15'
                                    }`}
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>Swap</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {activeSwapTarget?.turnId === turn.id && (
                          <CopilotSwapCard
                            citation={activeSwapTarget.citation}
                            solanaMint={activeSwapTarget.solanaMint}
                            onClose={() => setActiveSwapTarget(null)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
          className="p-4 border-t border-white/[0.11] bg-[#0B0C0E] shrink-0"
        >
          <div className="flex items-center gap-2 te-dashed-slot px-3 py-2">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask..."
              className="flex-1 bg-transparent text-[14px] text-[#F5F5F7] placeholder:text-[#7C8391] focus:outline-none"
            />
            {isBusy ? (
              <button
                type="button"
                onClick={stopStreaming}
                aria-label="Stop generating"
                className="w-9 h-9 te-btn-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                className="w-9 h-9 te-btn-orange disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer shrink-0"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
