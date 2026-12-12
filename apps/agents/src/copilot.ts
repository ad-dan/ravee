import {
  assessGroupSpread,
  getCleanAssetDisplay,
  groupAssetsByUnderlying,
  scoreGroupExecution,
  type CopilotCitation,
  type CopilotIntent,
  type CopilotRequest,
  type CopilotResponse,
  type RwaAsset,
  type RwaPulseItem,
} from '@ravee/shared';
import { SwrCache } from './cache.js';
import { getLlmClient, getLlmModel, isLlmConfigured } from './llm.js';
import {
  getAssetsSnapshot,
  getPulseItemsFast,
  resolveAssetFromSnapshot,
} from './store.js';
import { supabase } from './supabase.js';

export interface PreparedCopilotContext {
  intent: CopilotIntent;
  systemPrompt: string;
  liveDataBlock: string;
  citations: CopilotCitation[];
  model: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  cacheKey: string | null;
}

interface CachedCopilotReply {
  reply: string;
  intent: CopilotIntent;
  model: string;
  citations: CopilotCitation[];
  generated_at: string;
}

interface CopilotStreamChunk {
  choices: Array<{ delta?: { content?: string | null } }>;
}

const copilotReplyCache = new SwrCache<CachedCopilotReply>({
  freshTtlMs: 5 * 60_000, // aligned with sync cycle
  staleTtlMs: 15 * 60_000,
  maxEntries: 120,
});

export function getCopilotCacheStats() {
  return copilotReplyCache.stats();
}

/**
 * Static system prompt — kept 100% invariant across turns/users so LLM
 * providers can cache the system prompt prefix.
 */
const STATIC_SYSTEM_PROMPT = [
  'You are Ravee, a helpful market assistant for people tracking and trading stocks, ETFs, bonds, and gold on Solana.',
  'Users can chat with you generally or ask about specific companies, assets, investing concepts, or live Solana markets. Use your own judgment on whether LIVE DATA is relevant to their question.',
  'Write in plain, simple English from the user’s point of view. Use short bullets when helpful.',
  'Rules:',
  '- When citing live prices, 24h changes, yields, liquidity, or token symbols, ONLY use exact numbers from the LIVE DATA block. Never invent market numbers.',
  '- When asked about a company, ETF, or general topic (e.g. "What is this company?"), explain what it is clearly using your general knowledge, and include its live price/liquidity from LIVE DATA if available.',
  '- If ACTIVE_ASSET is listed in LIVE DATA, assume pronouns like "this company", "this stock", or "it" refer to ACTIVE_ASSET.',
  '- When comparing versions of the same asset (like NVDAX vs NVDAON or PAXG vs XAUT0), clearly explain which has the better price and liquidity in plain words. Never print raw internal field names like ISSUER_SCORES, preferred, or thin_liquidity.',
  '- Keep replies concise (80-180 words unless asked for more detail). No hype, no em dashes, no emojis, no "As an AI..." disclaimers.',
  '- If a requested market number is missing from LIVE DATA, say so directly.',
].join('\n');

const STOPWORDS = new Set([
  'on', 'in', 'at', 'to', 'of', 'is', 'it', 'by', 'or', 'as', 'be', 'do', 'my',
  'we', 'us', 'me', 'so', 'up', 'if', 'no', 'an', 'the', 'and', 'for', 'with',
  'what', 'which', 'how', 'who', 'why', 'where', 'when', 'best', 'compare',
  'about', 'solana', 'rwa', 'rwas', 'token', 'tokens', 'tokenized', 'asset',
  'assets', 'stock', 'stocks', 'etf', 'etfs', 'price', 'prices', 'liquidity',
  'market', 'markets', 'today', 'now', 'right', 'should', 'buy', 'sell', 'trade',
  'this', 'that', 'these', 'those', 'are', 'was', 'were', 'been', 'from', 'into',
  'your', 'their', 'has', 'have', 'had', 'does', 'did', 'can', 'could', 'would',
  'will', 'keep', 'bullets', 'bullet', 'give', 'show', 'tell', 'check', 'please',
  'issuer', 'issuers', 'provider', 'providers', 'spread', 'spreads', 'versus',
  'vs', 'good', 'bad', 'top', 'most', 'more', 'than', 'any', 'all', 'some',
  'company', 'companies', 'corp', 'corporation', 'inc', 'incorporated', 'ltd',
  'limited', 'plc', 'llc', 'group', 'holdings', 'holding', 'trust', 'fund',
  'funds', 'capital', 'partners', 'global', 'international', 'american', 'shares',
  'share', 'equity', 'equities', 'business', 'explain', 'describe', 'mean',
  'meaning', 'work', 'works', 'make', 'makes', 'doing', 'own', 'owns', 'info',
  'information', 'details', 'overview', 'summary', 'hello', 'hey', 'thanks',
]);

export function classifyCopilotIntent(
  text: string,
  hasPortfolio: boolean
): CopilotIntent {
  const q = text.toLowerCase();
  if (
    hasPortfolio &&
    /\b(my portfolio|my holdings|my wallet|my exposure|my allocation|my positions|i hold|i own)\b/.test(
      q
    )
  ) {
    return 'portfolio_check';
  }
  if (/\b(spread|cheaper|cheapest|arbitrage|discount|premium|price gap|gap)\b/.test(q)) {
    return 'spread_scan';
  }
  if (/\b(compare|vs|versus|issuer|provider|best .* to buy|which .* best|liquidity|execution)\b/.test(q)) {
    return 'asset_compare';
  }
  if (/\b(news|headline|catalyst|fed|fomc|cpi|earnings|macro|happening)\b/.test(q)) {
    return 'news_impact';
  }
  if (/\b(recap|brief|summary|overview|top mover|gainer|loser|market today)\b/.test(q)) {
    return 'market_recap';
  }
  return 'general';
}

function fmtUsd(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) return '-';
  if (v >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}

function fmtPrice(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '-';
  if (v >= 100) return `$${v.toFixed(2)}`;
  if (v >= 1) return `$${v.toFixed(3)}`;
  return `$${v.toFixed(4)}`;
}

function fmtPct(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '-';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtAssetRow(a: RwaAsset): string {
  const clean = getCleanAssetDisplay(a);
  return [
    a.symbol.toUpperCase(),
    clean.displayName,
    a.category,
    a.issuer,
    fmtPrice(a.price_usd),
    fmtPct(a.price_change_24h),
    fmtPct(a.price_change_7d),
    fmtUsd(a.dex_liquidity_usd),
    fmtUsd(a.volume_24h),
    a.top_dex_name ?? '-',
  ].join('|');
}

function toCitation(a: RwaAsset): CopilotCitation {
  return {
    coingecko_id: a.coingecko_id,
    symbol: a.symbol.toUpperCase(),
    name: getCleanAssetDisplay(a).displayName,
    issuer: a.issuer,
    solana_mint: a.solana_mint,
    price_usd: a.price_usd,
    price_change_24h: a.price_change_24h,
    dex_liquidity_usd: a.dex_liquidity_usd,
  };
}

function buildSingleTurnCacheKey(
  trimmedMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
  hasPortfolio: boolean,
  activeAssetId?: string,
  pulseItemId?: string
): string | null {
  // Only cache first-turn, non-personalized prompts (ideal for demo/starter clicks)
  if (trimmedMessages.length !== 1 || trimmedMessages[0].role !== 'user' || hasPortfolio) {
    return null;
  }
  const normalizedPrompt = trimmedMessages[0].content
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return [
    normalizedPrompt,
    (activeAssetId ?? '').toLowerCase(),
    pulseItemId ?? '',
  ].join('::');
}

export async function prepareCopilotContext(
  req: CopilotRequest
): Promise<PreparedCopilotContext> {
  // Trim history to last 6 turns with tighter per-turn caps to save input tokens
  const trimmedMessages = req.messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0)
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, m.role === 'assistant' ? 700 : 1000),
    }));

  const latestUserText =
    [...trimmedMessages].reverse().find((m) => m.role === 'user')?.content ?? '';

  const hasPortfolio = Array.isArray(req.portfolio) && req.portfolio.length > 0;
  const intent = classifyCopilotIntent(latestUserText, hasPortfolio);

  const [snap, recentPulse] = await Promise.all([
    getAssetsSnapshot(),
    getPulseItemsFast({ limit: 6 }),
  ]);

  const assets = snap.assets;
  const assetById = snap.byId;
  const groups = groupAssetsByUnderlying(assets);

  // Load specific pulse item if user clicked "Ask Copilot" from a Pulse card
  let focusedPulse: RwaPulseItem | null = null;
  if (req.pulseItemId) {
    focusedPulse = recentPulse.find((p) => p.id === req.pulseItemId) ?? null;
    if (!focusedPulse) {
      const { data: singlePulse } = await supabase
        .from('ravee_pulse_items')
        .select('*')
        .eq('id', req.pulseItemId)
        .maybeSingle();
      if (singlePulse) focusedPulse = singlePulse as RwaPulseItem;
    }
  }

  // Deterministic retrieval of relevant assets
  const selected = new Map<string, RwaAsset>();
  const addAssetAndPeers = (asset: RwaAsset | null | undefined) => {
    if (!asset) return;
    selected.set(asset.coingecko_id, asset);
    const group = groups.find((g) =>
      g.providers.some((p) => p.coingecko_id === asset.coingecko_id)
    );
    if (group) {
      for (const peer of group.providers) {
        selected.set(peer.coingecko_id, peer);
      }
    }
  };

  // 1. Active asset on screen + its Solana peers (supports coingecko_id, mint, ticker, or symbol)
  const activeAsset = req.activeAssetId
    ? resolveAssetFromSnapshot(snap, req.activeAssetId)
    : null;
  if (activeAsset) {
    addAssetAndPeers(activeAsset);
  }

  // 2. Assets referenced by focused pulse item
  if (focusedPulse) {
    for (const id of focusedPulse.related_asset_ids ?? []) {
      addAssetAndPeers(assetById.get(id));
    }
  }

  // 3. Portfolio holdings only when intent is portfolio_check
  if (intent === 'portfolio_check' && hasPortfolio && req.portfolio) {
    for (const h of req.portfolio.slice(0, 8)) {
      const found = assetById.get(h.coingecko_id);
      if (found) selected.set(found.coingecko_id, found);
    }
  }

  // 4. Keyword / ticker / category matching from user's question
  const qLower = latestUserText.toLowerCase();
  const tokens = qLower
    .replace(/[^a-z0-9\s&$]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\$+/, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  const wantedCategories = new Set<string>();
  if (/\b(gold|xau|commodity|commodities|silver)\b/.test(qLower)) wantedCategories.add('commodities');
  if (/\b(treasur|yield|bond|t-bill|tbill|usdy|buidl|ousg)\b/.test(qLower)) wantedCategories.add('treasuries');
  if (/\b(etf|etfs|s&p|spy|qqq|nasdaq|index)\b/.test(qLower)) wantedCategories.add('etfs');
  if (/\b(stock|stocks|equit|share)\b/.test(qLower)) wantedCategories.add('stocks');

  const scoredMatches: Array<{ group: (typeof groups)[number]; rank: number }> = [];
  for (const group of groups) {
    const clean = getCleanAssetDisplay(group.primary);
    const exactSymbols = new Set(
      [
        clean.displaySymbol.toLowerCase(),
        (group.primary.underlying_ticker ?? '').toLowerCase(),
        ...group.providers.map((p) => p.symbol.toLowerCase()),
      ].filter(Boolean)
    );
    const nameHay = [clean.displayName, ...group.providers.map((p) => p.name)]
      .join(' ')
      .toLowerCase();
    const issuerHay = group.providers.map((p) => p.issuer).join(' ').toLowerCase();

    let rank = 0;
    for (const tok of tokens) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (exactSymbols.has(tok)) {
        rank = Math.max(rank, 100);
      } else if (new RegExp(`\\b${escaped}\\b`, 'i').test(nameHay)) {
        rank = Math.max(rank, 70);
      } else if (tok.length >= 4 && nameHay.includes(tok)) {
        rank = Math.max(rank, 50);
      } else if (tok.length >= 4 && issuerHay.includes(tok)) {
        rank = Math.max(rank, 35);
      }
    }

    if (rank > 0) {
      scoredMatches.push({ group, rank });
    }
  }

  scoredMatches.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    return b.group.totalLiquidityUsd - a.group.totalLiquidityUsd;
  });

  for (const { group } of scoredMatches.slice(0, 4)) {
    for (const p of group.providers) {
      selected.set(p.coingecko_id, p);
    }
  }

  // Category fill if user explicitly asked about a category
  if (wantedCategories.size > 0 && selected.size < 6) {
    const catSorted = assets
      .filter((a) => wantedCategories.has(a.category))
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0));
    for (const a of catSorted.slice(0, 5)) {
      selected.set(a.coingecko_id, a);
    }
  }

  const explicitMatchCount = selected.size;

  // Only pad LIVE DATA with top-liquid assets if nothing matched or user asked for a market recap
  if (selected.size === 0 || (intent === 'market_recap' && selected.size < 6)) {
    const topLiquid = [...assets]
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
      .slice(0, 6);
    for (const a of topLiquid) {
      selected.set(a.coingecko_id, a);
    }
  }

  const matchedAssets = Array.from(selected.values()).slice(0, 8);
  const matchedIds = new Set(matchedAssets.map((a) => a.coingecko_id));

  // Build compact pipe-delimited live data block (~55-70% fewer tokens than JSON)
  const lines: string[] = [
    `INTENT: ${intent}`,
    ...(activeAsset
      ? [
          `ACTIVE_ASSET: ${activeAsset.symbol.toUpperCase()} (${getCleanAssetDisplay(activeAsset).displayName}, issuer: ${activeAsset.issuer})`,
        ]
      : []),
    `OVERVIEW: ${snap.overview.total_assets} Solana RWAs | MCap ${fmtUsd(snap.overview.total_market_cap)} | 24h Vol ${fmtUsd(snap.overview.total_volume_24h)} | DEX Liq ${fmtUsd(snap.overview.total_dex_liquidity)}`,
    'ASSETS (SYM|NAME|CAT|ISSUER|PRICE|24H|7D|DEX_LIQ|VOL24H|DEX):',
    ...matchedAssets.map(fmtAssetRow),
  ];

  // Execution scores for multi-issuer groups among matched assets
  const executionRankings = groups
    .filter((g) => g.providers.length > 1 && g.providers.some((p) => matchedIds.has(p.coingecko_id)))
    .slice(0, 3)
    .map((g) => ({
      underlying: g.primary.underlying_ticker,
      spread: assessGroupSpread(g),
      scores: scoreGroupExecution(g.providers),
    }));

  if (executionRankings.length > 0) {
    lines.push('ISSUER_SCORES:');
    for (const r of executionRankings) {
      const spreadStr = r.spread
        ? `spread ${r.spread.spread_pct.toFixed(2)}% (${r.spread.verdict})`
        : 'spread 0%';
      const issuerList = r.scores
        .map(
          (s) =>
            `${s.symbol.toUpperCase()}[${s.issuer}] ${s.score}/100 ${s.verdict} (vsMed ${fmtPct(s.price_vs_median_pct)}; ${s.reason})`
        )
        .join(' ; ');
      lines.push(`- ${r.underlying} (${spreadStr}): ${issuerList}`);
    }
  }

  // Top spreads across the market only for spread_scan / market_recap
  if (intent === 'spread_scan' || intent === 'market_recap') {
    const topSpreads = groups
      .map((g) => assessGroupSpread(g))
      .filter((s): s is NonNullable<typeof s> => s !== null && s.spread_pct >= 0.25)
      .sort((a, b) => {
        if (a.actionable !== b.actionable) return a.actionable ? -1 : 1;
        return b.spread_pct - a.spread_pct;
      })
      .slice(0, 5);

    if (topSpreads.length > 0) {
      lines.push('TOP_SPREADS:');
      for (const s of topSpreads) {
        lines.push(
          `- ${s.underlying_ticker}: ${s.cheaper.symbol.toUpperCase()} ${fmtPrice(s.cheaper.price_usd)} (liq ${fmtUsd(s.cheaper.dex_liquidity_usd)}) vs ${s.pricier.symbol.toUpperCase()} ${fmtPrice(s.pricier.price_usd)} (liq ${fmtUsd(s.pricier.dex_liquidity_usd)}) | gap ${s.spread_pct.toFixed(2)}% | ${s.verdict}`
        );
      }
    }
  }

  if (focusedPulse) {
    lines.push(
      `FOCUSED_PULSE [${focusedPulse.kind}/${focusedPulse.severity}]: ${focusedPulse.title} — ${focusedPulse.summary}`
    );
    if (focusedPulse.body && focusedPulse.body !== focusedPulse.summary) {
      lines.push(focusedPulse.body.slice(0, 500));
    }
  }

  // Only include latest pulse feed when relevant to the intent
  if (
    intent === 'news_impact' ||
    intent === 'market_recap' ||
    (intent === 'general' && !req.activeAssetId && !focusedPulse)
  ) {
    const pulseSlice = recentPulse.slice(0, 3);
    if (pulseSlice.length > 0) {
      lines.push('LATEST_PULSE:');
      for (const p of pulseSlice) {
        lines.push(`- [${p.kind}/${p.severity}] ${p.title}: ${p.summary.slice(0, 160)}`);
      }
    }
  }

  // Include full wallet holdings only when user asks about portfolio; otherwise a 1-line note
  if (hasPortfolio && req.portfolio) {
    const totalVal = req.portfolio.reduce((s, h) => s + h.value_usd, 0);
    if (intent === 'portfolio_check') {
      lines.push(`WALLET_PORTFOLIO (total ${fmtUsd(totalVal)}):`);
      for (const h of req.portfolio.slice(0, 10)) {
        lines.push(
          `- ${h.symbol.toUpperCase()} (${h.category}): ${h.balance} units = $${h.value_usd.toFixed(2)}`
        );
      }
    } else {
      lines.push(`WALLET_NOTE: user holds ${req.portfolio.length} RWA positions totaling ${fmtUsd(totalVal)}`);
    }
  }

  const liveDataBlock = `LIVE DATA:\n${lines.join('\n')}`;
  // Only attach citation/swap cards when specific assets were matched or for market recaps
  const citations =
    explicitMatchCount > 0 || intent === 'market_recap' || intent === 'spread_scan'
      ? matchedAssets.slice(0, 6).map(toCitation)
      : [];
  const cacheKey = buildSingleTurnCacheKey(
    trimmedMessages,
    hasPortfolio,
    req.activeAssetId,
    req.pulseItemId
  );

  return {
    intent,
    systemPrompt: STATIC_SYSTEM_PROMPT,
    liveDataBlock,
    citations,
    model: getLlmModel('copilot'),
    messages: trimmedMessages,
    cacheKey,
  };
}

function buildLlmMessages(ctx: PreparedCopilotContext) {
  // Attach LIVE DATA to the latest user message so the static system prompt +
  // earlier conversation turns remain identical and eligible for prefix caching.
  const msgs = ctx.messages.map((m, idx) => {
    if (idx === ctx.messages.length - 1 && m.role === 'user') {
      return {
        role: 'user' as const,
        content: `${ctx.liveDataBlock}\n\nUSER QUESTION:\n${m.content}`,
      };
    }
    return { role: m.role, content: m.content };
  });

  return [{ role: 'system' as const, content: ctx.systemPrompt }, ...msgs];
}

function buildMuseParams(
  ctx: PreparedCopilotContext,
  stream: boolean,
  modelOverride?: string
) {
  const model = modelOverride ?? ctx.model;
  return {
    model,
    temperature: 0.25,
    // Reasoning models count reasoning_tokens against max_tokens; give ample
    // headroom so reasoning never starves the visible reply.
    max_tokens: 8192,
    stream,
    // Keep reasoning concise on reasoning models so content tokens stream quickly
    ...(model.includes('muse-ember') || model.includes('lfm-3')
      ? { reasoning: { effort: 'low' } }
      : {}),
    messages: buildLlmMessages(ctx),
  };
}

function getCopilotFallbackModel(primaryModel: string): string | null {
  const fallback = getLlmModel('copilot_fallback').trim();
  if (!fallback || fallback === primaryModel) return null;
  return fallback;
}

async function* streamCachedText(text: string): AsyncGenerator<CopilotStreamChunk> {
  const chunkSize = 48;
  for (let i = 0; i < text.length; i += chunkSize) {
    yield { choices: [{ delta: { content: text.slice(i, i + chunkSize) } }] };
  }
}

async function* streamWithFallback(
  ctx: PreparedCopilotContext
): AsyncGenerator<CopilotStreamChunk> {
  const openai = getLlmClient('copilot');
  const fallbackModel = getCopilotFallbackModel(ctx.model);
  let emittedChars = 0;
  let primaryError: unknown = null;

  try {
    const primaryStream = (await openai.chat.completions.create(
      buildMuseParams(ctx, true, ctx.model) as Parameters<
        typeof openai.chat.completions.create
      >[0] & { stream: true }
    )) as AsyncIterable<CopilotStreamChunk>;

    for await (const chunk of primaryStream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) emittedChars += delta.length;
      yield chunk;
    }
  } catch (err) {
    primaryError = err;
  }

  if (emittedChars > 0) {
    if (primaryError) throw primaryError;
    return;
  }

  if (!fallbackModel) {
    if (primaryError) throw primaryError;
    return;
  }

  console.warn(
    `[copilot] Primary model ${ctx.model} ${primaryError ? 'failed' : 'returned empty output'}; falling back to ${fallbackModel}`,
    primaryError instanceof Error ? primaryError.message : ''
  );

  const fallbackStream = (await openai.chat.completions.create(
    buildMuseParams(ctx, true, fallbackModel) as Parameters<
      typeof openai.chat.completions.create
    >[0] & { stream: true }
  )) as AsyncIterable<CopilotStreamChunk>;

  for await (const chunk of fallbackStream) {
    yield chunk;
  }
}

async function* tapAndCacheStream(
  rawStream: AsyncIterable<CopilotStreamChunk>,
  cacheKey: string,
  meta: Omit<CachedCopilotReply, 'reply' | 'generated_at'>
): AsyncGenerator<CopilotStreamChunk> {
  let full = '';
  for await (const chunk of rawStream) {
    const delta = chunk.choices[0]?.delta?.content;
    if (delta) full += delta;
    yield chunk;
  }
  const trimmed = full.trim();
  if (trimmed.length > 0) {
    copilotReplyCache.set(cacheKey, {
      ...meta,
      reply: trimmed,
      generated_at: new Date().toISOString(),
    });
  }
}

export async function generateCopilotReply(
  req: CopilotRequest
): Promise<CopilotResponse> {
  if (!isLlmConfigured('copilot')) {
    throw new Error('LLM_COPILOT_API_KEY is not configured');
  }

  const ctx = await prepareCopilotContext(req);

  if (ctx.cacheKey) {
    const cached = copilotReplyCache.get(ctx.cacheKey);
    if (cached) {
      return {
        reply: cached.value.reply,
        citations: cached.value.citations,
        intent: cached.value.intent,
        generated_at: cached.value.generated_at,
      };
    }
  }

  const openai = getLlmClient('copilot');
  const fallbackModel = getCopilotFallbackModel(ctx.model);
  let reply = '';
  let usedModel = ctx.model;

  try {
    const completion = await openai.chat.completions.create(
      buildMuseParams(ctx, false, ctx.model) as Parameters<
        typeof openai.chat.completions.create
      >[0]
    );
    if ('choices' in completion) {
      reply = completion.choices[0]?.message?.content?.trim() ?? '';
    }
  } catch (err) {
    if (!fallbackModel) throw err;
    console.warn(
      `[copilot] Primary model ${ctx.model} failed; falling back to ${fallbackModel}:`,
      err instanceof Error ? err.message : String(err)
    );
  }

  if (!reply && fallbackModel) {
    usedModel = fallbackModel;
    const fallbackCompletion = await openai.chat.completions.create(
      buildMuseParams(ctx, false, fallbackModel) as Parameters<
        typeof openai.chat.completions.create
      >[0]
    );
    if ('choices' in fallbackCompletion) {
      reply = fallbackCompletion.choices[0]?.message?.content?.trim() ?? '';
    }
  }

  const finalReply = reply || 'No response generated.';
  const generatedAt = new Date().toISOString();
  if (ctx.cacheKey && finalReply !== 'No response generated.') {
    copilotReplyCache.set(ctx.cacheKey, {
      reply: finalReply,
      intent: ctx.intent,
      model: usedModel,
      citations: ctx.citations,
      generated_at: generatedAt,
    });
  }

  return {
    reply: finalReply,
    citations: ctx.citations,
    intent: ctx.intent,
    generated_at: generatedAt,
  };
}

export async function createCopilotStream(req: CopilotRequest) {
  if (!isLlmConfigured('copilot')) {
    throw new Error('LLM_COPILOT_API_KEY is not configured');
  }

  const ctx = await prepareCopilotContext(req);

  if (ctx.cacheKey) {
    const cached = copilotReplyCache.get(ctx.cacheKey);
    if (cached) {
      return {
        ctx: {
          ...ctx,
          intent: cached.value.intent,
          model: cached.value.model,
          citations: cached.value.citations,
        },
        stream: streamCachedText(cached.value.reply),
      };
    }
  }

  const rawStream = streamWithFallback(ctx);

  const stream = ctx.cacheKey
    ? tapAndCacheStream(rawStream, ctx.cacheKey, {
        intent: ctx.intent,
        model: ctx.model,
        citations: ctx.citations,
      })
    : rawStream;

  return {
    ctx,
    stream,
  };
}
