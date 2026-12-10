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
  Wallet,
} from 'lucide-react';
import { fetchAssets, streamCopilot } from '@/lib/api';
import { formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';

export interface CopilotLaunchOptions {
  activeAssetId?: string;
  pulseItemId?: string;
  initialPrompt?: string;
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
        <strong key={idx} className="font-semibold text-white">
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
    <div className="space-y-1.5 text-[13.5px] leading-[1.6] text-[#d4d8e0]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const isLast = idx === lines.length - 1;
        const cursor =
          streaming && isLast ? (
            <span
              aria-hidden="true"
              className="inline-block w-[7px] h-[14px] bg-[#FF5500] align-middle ml-1 animate-pulse"
            />
          ) : null;

        if (line.trim() === '') {
          return <div key={idx} className="h-1" />;
        }

        if (/^(\s*[-•*]\s+)/.test(line)) {
          const content = line.replace(/^\s*[-•*]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[#FF5500] font-mono select-none mt-[1px]">›</span>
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

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingCharsRef = useRef<string>('');
  const streamDoneRef = useRef<boolean>(true);
  const rafIdRef = useRef<number | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);

  // Infer active asset from URL if on /asset/[id]
  const routeAssetId = useMemo(() => {
    if (!pathname?.startsWith('/asset/')) return undefined;
    const slug = pathname.slice('/asset/'.length).split('/')[0];
    return slug ? decodeURIComponent(slug) : undefined;
  }, [pathname]);

  const effectiveAssetId = contextAssetId ?? routeAssetId;

  const { data: assets = [] } = useQuery({
    queryKey: ['ravee-assets', 'all'],
    queryFn: () => fetchAssets({ limit: 250 }),
    staleTime: 60_000,
    enabled: open,
  });

  // Wallet-aware RWA holdings (fetched only when drawer is open & wallet connected)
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

  // Smooth requestAnimationFrame character-drain loop for natural typing feel
  const startTypingLoop = useCallback(
    (turnId: string) => {
      stopTypingLoop();
      const tick = () => {
        const pending = pendingCharsRef.current;
        if (pending.length > 0) {
          // Adaptive typing cadence: brisk & smooth, catches up if network sends a burst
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

        // Stream finished & buffer drained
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

      const historyMessages: CopilotMessage[] = [
        ...turns.map((t) => ({ role: t.role, content: t.content })),
        { role: 'user', content: text },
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
                        content: t.content || `Unable to reach Copilot: ${errMsg}`,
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
                    content: t.content || `Copilot error: ${msg}`,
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

  // Consume launch options (e.g. "Ask Copilot" from Asset Detail, Pulse card, or Cmd+K)
  useEffect(() => {
    if (!open || !launchOptions) return;
    if (launchOptions.activeAssetId) setContextAssetId(launchOptions.activeAssetId);
    if (launchOptions.pulseItemId) setContextPulseId(launchOptions.pulseItemId);

    const promptToSend = launchOptions.initialPrompt;
    const override = {
      activeAssetId: launchOptions.activeAssetId,
      pulseItemId: launchOptions.pulseItemId,
    };
    onConsumeLaunchOptions();

    if (promptToSend) {
      void sendMessage(promptToSend, override);
    }
  }, [open, launchOptions, onConsumeLaunchOptions, sendMessage]);

  // Focus input when opened & Escape to close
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

  // Auto-scroll to bottom as characters type in
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns]);

  // Cleanup on unmount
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
    if (activeAssetObj) {
      const sym = activeAssetObj.symbol.toUpperCase();
      return [
        `Compare Solana issuers for ${activeAssetObj.underlying_ticker ?? sym} — which has the best execution score?`,
        `Check ${sym} DEX liquidity and 24h momentum on Solana`,
        `Are there any active spreads or news affecting ${sym}?`,
      ];
    }
    const base = [
      'What are the biggest actionable multi-issuer spreads on Solana right now?',
      'Which tokenized gold token on Solana has the best liquidity and price?',
      'Give me a quick recap of today’s Solana RWA market and latest news',
    ];
    if (connected && portfolioHoldings.length > 0) {
      base.unshift('Analyze my connected Solana RWA portfolio exposure and liquidity');
    }
    return base;
  }, [activeAssetObj, connected, portfolioHoldings.length]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Ravee Copilot"
    >
      <div
        className="w-full sm:w-[460px] h-full bg-black border-l border-white/[0.18] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-[64px] px-5 border-b border-white/[0.14] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 bg-[#FF5500] text-black flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-pixel text-[15px] text-white leading-none">
                  ravee copilot
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 border border-white/20 text-[#a8adb8]">
                  ⌘J
                </span>
              </div>
              <div className="text-[11px] text-[#767b85] mt-0.5">
                Live Solana RWA desk analyst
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
                }}
                title="Clear conversation"
                className="p-2 text-[#767b85] hover:text-white border border-transparent hover:border-white/20 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Copilot"
              className="p-2 text-[#a8adb8] hover:text-white border border-white/[0.14] hover:border-white/40 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Context strip (Active asset / Wallet awareness) */}
        {(activeAssetObj || (connected && portfolioHoldings.length > 0)) && (
          <div className="px-5 py-2 border-b border-white/[0.14] bg-white/[0.02] flex flex-wrap items-center gap-2 text-[11px]">
            {activeAssetObj && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[#FF5500]/50 text-[#FF5500] font-mono">
                CONTEXT: {activeAssetObj.symbol.toUpperCase()}
              </span>
            )}
            {connected && portfolioHoldings.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[#00e676]/40 text-[#00e676] font-mono">
                <Wallet className="w-3 h-3" />
                {portfolioHoldings.length} RWA HOLDING{portfolioHoldings.length > 1 ? 'S' : ''} LINKED
              </span>
            )}
          </div>
        )}

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {turns.length === 0 ? (
            <div className="space-y-6 pt-2">
              <div>
                <p className="text-[14px] text-white font-medium mb-1.5">
                  Ask anything about Solana RWAs
                </p>
                <p className="text-[13px] text-[#8b949e] leading-relaxed">
                  Grounded in live CoinGecko prices, GeckoTerminal Solana DEX depth, multi-issuer execution scores, and Market Pulse signals.
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-[0.08em] text-[#767b85] font-semibold">
                  Quick prompts
                </div>
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="w-full text-left px-3.5 py-2.5 bg-black border border-white/[0.14] hover:border-[#FF5500] text-[13px] text-[#d4d8e0] hover:text-white transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((turn) => (
              <div key={turn.id} className="space-y-2.5">
                {turn.role === 'user' ? (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] px-3.5 py-2.5 bg-white text-black text-[13.5px] font-medium leading-relaxed">
                      {turn.content}
                    </div>
                  </div>
                ) : (
                  <div className="border-l-2 border-[#FF5500] pl-3.5 space-y-3">
                    <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.08em] text-[#767b85]">
                      <span className="text-[#FF5500] font-bold">COPILOT</span>
                      {turn.intent && <span>· {turn.intent.replace('_', ' ')}</span>}
                      {turn.streaming && <span className="text-white">· TYPING</span>}
                    </div>

                    {turn.content ? (
                      <FormattedCopilotText
                        text={turn.content}
                        streaming={turn.streaming}
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 text-[12px] font-mono text-[#767b85]">
                        <span>Reading live Solana RWA data</span>
                        <span className="inline-block w-[7px] h-[13px] bg-[#FF5500] animate-pulse" />
                      </div>
                    )}

                    {/* Citations */}
                    {turn.citations && turn.citations.length > 0 && !turn.streaming && (
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        {turn.citations.map((c) => {
                          const up = (c.price_change_24h ?? 0) >= 0;
                          return (
                            <Link
                              key={c.coingecko_id}
                              href={`/asset/${c.coingecko_id}`}
                              onClick={onClose}
                              className="inline-flex items-center gap-1.5 px-2 py-1 bg-black border border-white/[0.16] hover:border-[#FF5500] text-[11px] transition-colors"
                            >
                              <span className="font-mono font-bold text-white">
                                {c.symbol}
                              </span>
                              <span className="font-mono text-[#a8adb8] tabular-nums">
                                {formatPrice(c.price_usd)}
                              </span>
                              {c.price_change_24h !== null && (
                                <span
                                  className={`font-mono tabular-nums ${
                                    up ? 'text-[#00e676]' : 'text-[#ff3b30]'
                                  }`}
                                >
                                  {formatPercent(c.price_change_24h)}
                                </span>
                              )}
                              {c.dex_liquidity_usd ? (
                                <span className="text-[#767b85] font-mono hidden sm:inline">
                                  · {formatCompactUsd(c.dex_liquidity_usd)}
                                </span>
                              ) : null}
                              <ArrowUpRight className="w-3 h-3 text-[#767b85]" />
                            </Link>
                          );
                        })}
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
          className="p-4 border-t border-white/[0.14] bg-black shrink-0"
        >
          <div className="flex items-center gap-2 te-dashed-slot px-3 py-2">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about spreads, issuers, liquidity, or news…"
              className="flex-1 bg-transparent text-[13.5px] text-white placeholder:text-[#767b85] focus:outline-none"
            />
            {isBusy ? (
              <button
                type="button"
                onClick={stopStreaming}
                aria-label="Stop generating"
                className="w-8 h-8 bg-white text-black flex items-center justify-center hover:bg-[#e6e6e6] transition-colors cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                className="w-8 h-8 te-btn-orange disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer shrink-0"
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
