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
import { getLlmClient, getLlmModel, isLlmConfigured } from './llm.js';
import { supabase } from './supabase.js';

export interface PreparedCopilotContext {
  intent: CopilotIntent;
  systemPrompt: string;
  citations: CopilotCitation[];
  model: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

const STOPWORDS = new Set([
  'on',
  'in',
  'at',
  'to',
  'of',
  'is',
  'it',
  'by',
  'or',
  'as',
  'be',
  'do',
  'my',
  'we',
  'us',
  'me',
  'so',
  'up',
  'if',
  'no',
  'an',
  'the',
  'and',
  'for',
  'with',
  'what',
  'which',
  'how',
  'best',
  'compare',
  'about',
  'solana',
  'rwa',
  'rwas',
  'token',
  'tokens',
  'tokenized',
  'asset',
  'assets',
  'stock',
  'stocks',
  'etf',
  'etfs',
  'price',
  'prices',
  'liquidity',
  'market',
  'markets',
  'today',
  'now',
  'right',
  'should',
  'buy',
  'sell',
  'trade',
  'this',
  'that',
  'are',
  'from',
  'into',
  'your',
  'their',
  'has',
  'have',
  'does',
  'can',
  'keep',
  'bullets',
  'bullet',
  'give',
  'show',
  'tell',
  'check',
  'please',
  'issuer',
  'issuers',
  'provider',
  'providers',
  'spread',
  'spreads',
  'versus',
  'vs',
  'good',
  'top',
  'most',
  'more',
  'than',
  'any',
  'all',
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

function fmtCompactAsset(a: RwaAsset) {
  const clean = getCleanAssetDisplay(a);
  return {
    id: a.coingecko_id,
    symbol: a.symbol.toUpperCase(),
    name: clean.displayName,
    underlying: a.underlying_ticker,
    category: a.category,
    issuer: a.issuer,
    price_usd: a.price_usd,
    chg_24h_pct: a.price_change_24h !== null ? Number(a.price_change_24h.toFixed(2)) : null,
    chg_7d_pct: a.price_change_7d !== null ? Number(a.price_change_7d.toFixed(2)) : null,
    mcap_usd: a.market_cap,
    vol_24h_usd: a.volume_24h,
    dex_liq_usd: a.dex_liquidity_usd,
    dex_vol_24h_usd: a.dex_volume_24h,
    top_dex: a.top_dex_name,
  };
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

export async function prepareCopilotContext(
  req: CopilotRequest
): Promise<PreparedCopilotContext> {
  const trimmedMessages = req.messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0)
    .slice(-8)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 1500),
    }));

  const latestUserText =
    [...trimmedMessages].reverse().find((m) => m.role === 'user')?.content ?? '';

  const hasPortfolio = Array.isArray(req.portfolio) && req.portfolio.length > 0;
  const intent = classifyCopilotIntent(latestUserText, hasPortfolio);

  const [{ data: assetRows, error: assetErr }, { data: pulseRows }] = await Promise.all([
    supabase.from('ravee_assets').select('*'),
    supabase
      .from('ravee_pulse_items')
      .select('id, kind, severity, title, summary, related_asset_ids, metrics, created_at')
      .order('created_at', { ascending: false })
      .limit(6),
  ]);

  if (assetErr) throw new Error(`Copilot failed loading assets: ${assetErr.message}`);

  const assets = (assetRows ?? []) as RwaAsset[];
  const recentPulse = (pulseRows ?? []) as RwaPulseItem[];
  const assetById = new Map(assets.map((a) => [a.coingecko_id, a]));
  const groups = groupAssetsByUnderlying(assets);

  // Also load specific pulse item if user clicked "Ask Copilot" from a Pulse card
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
  const addAssetAndPeers = (asset: RwaAsset | undefined) => {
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

  // 1. Active asset on screen + its Solana peers
  if (req.activeAssetId) {
    addAssetAndPeers(assetById.get(req.activeAssetId));
  }

  // 2. Assets referenced by focused pulse item
  if (focusedPulse) {
    for (const id of focusedPulse.related_asset_ids ?? []) {
      addAssetAndPeers(assetById.get(id));
    }
  }

  // 3. Portfolio holdings if user asked about portfolio
  if (hasPortfolio && req.portfolio) {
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
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  // Category shortcuts
  const wantedCategories = new Set<string>();
  if (/\b(gold|xau|commodity|commodities|silver)\b/.test(qLower)) wantedCategories.add('commodities');
  if (/\b(treasur|yield|bond|t-bill|tbill|usdy|buidl|ousg)\b/.test(qLower)) wantedCategories.add('treasuries');
  if (/\b(etf|etfs|s&p|spy|qqq|nasdaq|index)\b/.test(qLower)) wantedCategories.add('etfs');
  if (/\b(stock|stocks|equit|share)\b/.test(qLower)) wantedCategories.add('stocks');

  // Score groups by match specificity + DEX liquidity so exact ticker/name matches win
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
      if (exactSymbols.has(tok)) {
        rank = Math.max(rank, 100);
      } else if (new RegExp(`\\b${tok}\\b`, 'i').test(nameHay)) {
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

  for (const { group } of scoredMatches.slice(0, 6)) {
    for (const p of group.providers) {
      selected.set(p.coingecko_id, p);
    }
  }

  // Category fill if user asked about a category
  if (wantedCategories.size > 0 && selected.size < 10) {
    const catSorted = assets
      .filter((a) => wantedCategories.has(a.category))
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0));
    for (const a of catSorted.slice(0, 6)) {
      selected.set(a.coingecko_id, a);
    }
  }

  // Fallback fill with top liquid assets if nothing matched
  if (selected.size < 6) {
    const topLiquid = [...assets]
      .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
      .slice(0, 8);
    for (const a of topLiquid) {
      selected.set(a.coingecko_id, a);
    }
  }

  const matchedAssets = Array.from(selected.values()).slice(0, 12);

  // Compute execution scores for any multi-issuer groups among matched assets
  const matchedIds = new Set(matchedAssets.map((a) => a.coingecko_id));
  const executionRankings = groups
    .filter((g) => g.providers.length > 1 && g.providers.some((p) => matchedIds.has(p.coingecko_id)))
    .slice(0, 4)
    .map((g) => ({
      underlying: g.primary.underlying_ticker,
      spread: assessGroupSpread(g),
      scores: scoreGroupExecution(g.providers),
    }));

  // Top spreads across the entire market when intent is spread_scan or market_recap
  const topSpreads =
    intent === 'spread_scan' || intent === 'market_recap'
      ? groups
          .map((g) => assessGroupSpread(g))
          .filter((s): s is NonNullable<typeof s> => s !== null && s.spread_pct >= 0.25)
          .sort((a, b) => {
            if (a.actionable !== b.actionable) return a.actionable ? -1 : 1;
            return b.spread_pct - a.spread_pct;
          })
          .slice(0, 5)
          .map((s) => ({
            underlying: s.underlying_ticker,
            cheaper: `${s.cheaper.symbol.toUpperCase()} ($${s.cheaper.price_usd?.toFixed(2)}, liq $${Math.round(s.cheaper.dex_liquidity_usd ?? 0)})`,
            pricier: `${s.pricier.symbol.toUpperCase()} ($${s.pricier.price_usd?.toFixed(2)}, liq $${Math.round(s.pricier.dex_liquidity_usd ?? 0)})`,
            spread_pct: s.spread_pct,
            verdict: s.verdict,
          }))
      : [];

  // Compact market overview
  let totalMcap = 0;
  let totalVol = 0;
  let totalLiq = 0;
  for (const a of assets) {
    totalMcap += a.market_cap ?? 0;
    totalVol += a.volume_24h ?? 0;
    totalLiq += a.dex_liquidity_usd ?? 0;
  }

  const contextPayload: Record<string, unknown> = {
    intent,
    market_overview: {
      tracked_solana_rwas: assets.length,
      total_market_cap_usd: Math.round(totalMcap),
      total_volume_24h_usd: Math.round(totalVol),
      total_solana_dex_liquidity_usd: Math.round(totalLiq),
    },
    matched_assets: matchedAssets.map(fmtCompactAsset),
  };

  if (executionRankings.length > 0) {
    contextPayload.issuer_execution_scores = executionRankings.map((r) => ({
      underlying: r.underlying,
      spread_pct: r.spread?.spread_pct ?? 0,
      spread_verdict: r.spread?.verdict ?? 'normal',
      issuers: r.scores.map((s) => ({
        symbol: s.symbol.toUpperCase(),
        issuer: s.issuer,
        score: s.score,
        verdict: s.verdict,
        price_vs_median_pct: s.price_vs_median_pct,
        reason: s.reason,
      })),
    }));
  }

  if (topSpreads.length > 0) {
    contextPayload.top_market_spreads = topSpreads;
  }

  if (focusedPulse) {
    contextPayload.focused_pulse_item = {
      kind: focusedPulse.kind,
      severity: focusedPulse.severity,
      title: focusedPulse.title,
      summary: focusedPulse.summary,
      body: focusedPulse.body,
      created_at: focusedPulse.created_at,
    };
  }

  contextPayload.latest_pulse = recentPulse.slice(0, 4).map((p) => ({
    kind: p.kind,
    severity: p.severity,
    title: p.title,
    summary: p.summary,
    created_at: p.created_at,
  }));

  if (hasPortfolio && req.portfolio) {
    const totalVal = req.portfolio.reduce((s, h) => s + h.value_usd, 0);
    contextPayload.connected_wallet_portfolio = {
      total_value_usd: Number(totalVal.toFixed(2)),
      holdings: req.portfolio.slice(0, 12),
    };
  }

  const systemPrompt = [
    'You are Ravee Copilot, a crisp, calm Solana Real-World Asset (RWA) desk analyst.',
    'Answer in plain English with concise bullets and exact numbers grounded STRICTLY in the LIVE DATA JSON below.',
    'Rules:',
    '- NEVER invent prices, yields, liquidity, or token symbols not present in the LIVE DATA JSON.',
    '- When comparing Solana issuers of the same underlying (e.g. NVDAX vs NVDAON, PAXG vs XAUT0), cite our issuer_execution_scores (score/100, preferred vs thin_liquidity) and DEX liquidity.',
    '- Keep responses tight (typically 80-180 words unless the user asks for a deep dive). No hype, no emojis, no "As an AI..." disclaimers.',
    '- If an asset or figure is not in the live dataset, say so directly.',
    '',
    'LIVE DATA JSON:',
    JSON.stringify(contextPayload),
  ].join('\n');

  const citations = matchedAssets.slice(0, 6).map(toCitation);

  return {
    intent,
    systemPrompt,
    citations,
    model: getLlmModel('copilot'),
    messages: trimmedMessages,
  };
}

export async function generateCopilotReply(
  req: CopilotRequest
): Promise<CopilotResponse> {
  if (!isLlmConfigured()) {
    throw new Error('LLM_API_KEY is not configured');
  }

  const ctx = await prepareCopilotContext(req);
  const openai = getLlmClient();
  const fallbackModel = getLlmModel('copilot_fallback');

  const buildParams = (model: string, stream: boolean) => ({
    model,
    temperature: 0.25,
    max_tokens: 2048,
    stream,
    // Keep reasoning concise on reasoning-enabled models (like meta/muse-ember-1.1:free)
    // so content tokens stream quickly without hitting max_tokens.
    ...(model.includes('muse-ember') ? { reasoning: { effort: 'low' } } : {}),
    messages: [
      { role: 'system' as const, content: ctx.systemPrompt },
      ...ctx.messages,
    ],
  });

  let reply = 'No response generated.';
  try {
    const completion = await openai.chat.completions.create(
      buildParams(ctx.model, false) as Parameters<typeof openai.chat.completions.create>[0]
    );
    if ('choices' in completion) {
      reply = completion.choices[0]?.message?.content?.trim() ?? reply;
    }
  } catch (primaryErr) {
    if (fallbackModel === ctx.model) throw primaryErr;
    console.warn(
      `[copilot] Primary model ${ctx.model} failed, falling back to ${fallbackModel}:`,
      primaryErr instanceof Error ? primaryErr.message : primaryErr
    );
    const fallbackCompletion = await openai.chat.completions.create(
      buildParams(fallbackModel, false) as Parameters<typeof openai.chat.completions.create>[0]
    );
    if ('choices' in fallbackCompletion) {
      reply = fallbackCompletion.choices[0]?.message?.content?.trim() ?? reply;
    }
  }

  return {
    reply,
    citations: ctx.citations,
    intent: ctx.intent,
    generated_at: new Date().toISOString(),
  };
}

export async function createCopilotStream(req: CopilotRequest) {
  if (!isLlmConfigured()) {
    throw new Error('LLM_API_KEY is not configured');
  }

  const ctx = await prepareCopilotContext(req);
  const openai = getLlmClient();
  const fallbackModel = getLlmModel('copilot_fallback');

  const buildStreamParams = (model: string) => ({
    model,
    temperature: 0.25,
    max_tokens: 2048,
    stream: true as const,
    ...(model.includes('muse-ember') ? { reasoning: { effort: 'low' } } : {}),
    messages: [
      { role: 'system' as const, content: ctx.systemPrompt },
      ...ctx.messages,
    ],
  });

  let activeModel = ctx.model;
  let stream;
  try {
    stream = await openai.chat.completions.create(
      buildStreamParams(ctx.model) as Parameters<typeof openai.chat.completions.create>[0] & {
        stream: true;
      }
    );
  } catch (primaryErr) {
    if (fallbackModel === ctx.model) throw primaryErr;
    console.warn(
      `[copilot] Primary model ${ctx.model} rate-limited/unavailable, falling back to ${fallbackModel}:`,
      primaryErr instanceof Error ? primaryErr.message : primaryErr
    );
    activeModel = fallbackModel;
    stream = await openai.chat.completions.create(
      buildStreamParams(fallbackModel) as Parameters<typeof openai.chat.completions.create>[0] & {
        stream: true;
      }
    );
  }

  return {
    ctx: { ...ctx, model: activeModel },
    stream,
  };
}
