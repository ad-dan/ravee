import type { PulseSentiment, PulseSeverity, RwaAsset } from '@ravee/shared';
import { fetchAllNewsCandidates, type RawNewsArticle } from '../news-sources.js';
import { getAssetsSnapshot, invalidatePulseCache } from '../store.js';
import { supabase } from '../supabase.js';
import { evaluateNewsAlerts, type InsertedNewsPulseItem } from '../alerts.js';

export interface NewsTriageResult {
  fetched: number;
  unseen: number;
  kept: number;
  used_llm: boolean;
  ran_at: string;
}

const MAX_INSERT_PER_RUN = 6;

const TICKER_RULES: Array<{ ticker: string; pattern: RegExp; highImpact?: boolean }> = [
  { ticker: 'XAU', pattern: /\b(gold|bullion|xau|paxg|xaut|xaut0|precious metals)\b/i },
  {
    ticker: 'UST',
    pattern: /\b(treasury|treasuries|t-bill|fed\b|federal reserve|fomc|cpi|inflation|rate cut|rate hike|powell|yield curve|usdy|buidl|ousg)\b/i,
    highImpact: true,
  },
  { ticker: 'SPY', pattern: /\b(s&p\s*500|sp500|\bspy\b|wall street|u\.s\. stocks)\b/i },
  { ticker: 'QQQ', pattern: /\b(nasdaq|\bqqq\b|tech stocks)\b/i },
  { ticker: 'NVDA', pattern: /\b(nvidia|\bnvda\b)\b/i },
  { ticker: 'AAPL', pattern: /\b(apple|\baapl\b)\b/i },
  { ticker: 'TSLA', pattern: /\b(tesla|\btsla\b)\b/i },
  { ticker: 'MSFT', pattern: /\b(microsoft|\bmsft\b)\b/i },
  { ticker: 'AMZN', pattern: /\b(amazon|\bamzn\b)\b/i },
  { ticker: 'GOOGL', pattern: /\b(alphabet|google|\bgoogl?\b)\b/i },
  { ticker: 'META', pattern: /\b(meta platforms|\bmeta\b)\b/i },
  { ticker: 'COIN', pattern: /\b(coinbase|\bcoin\b)\b/i },
  { ticker: 'MSTR', pattern: /\b(microstrategy|strategy inc|\bmstr\b)\b/i },
];

const RWA_ECOSYSTEM_REGEX =
  /\b(solana\s+rwa|tokenized\s+(stock|stocks|etf|etfs|treasur|gold|equit|asset)|real[- ]world asset|\brwa\b|ondo\s+finance|backed\s+finance|xstocks|remora\s+markets|blackrock\s+buidl|paxos\s+gold|tether\s+gold)\b/i;

const BULLISH_REGEX =
  /\b(surge|rally|soar|record high|beats|beat estimates|rate cut|inflows|launch|expands|breakout|jumps|climbs|gains)\b/i;
const BEARISH_REGEX =
  /\b(plunge|slump|tumble|selloff|sell-off|misses|rate hike|outflows|crash|drops|falls|slips|recession|tariff|warning)\b/i;
const HIGH_IMPACT_REGEX =
  /\b(fomc|federal reserve|cpi|earnings|record high|crash|tariff|sec approves|blackrock|rate cut|rate hike)\b/i;

function buildTickerAssetMap(assets: RwaAsset[]): Map<string, RwaAsset[]> {
  const map = new Map<string, RwaAsset[]>();
  const sorted = [...assets].sort(
    (a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0)
  );

  for (const a of sorted) {
    const keys = new Set<string>();
    if (a.underlying_ticker) keys.add(a.underlying_ticker.toUpperCase());
    keys.add(a.symbol.toUpperCase());
    for (const key of keys) {
      const list = map.get(key) ?? [];
      list.push(a);
      map.set(key, list);
    }
  }
  return map;
}

function scoreAndClassifyArticle(article: RawNewsArticle): {
  keep: boolean;
  score: number;
  tickers: string[];
  severity: PulseSeverity;
  sentiment: PulseSentiment;
} {
  const hay = `${article.title} ${article.description}`;
  const lower = hay.toLowerCase();

  // Drop metaphorical "digital gold" Bitcoin pieces unless real tokenized gold is mentioned
  const isDigitalGoldNoise =
    lower.includes('digital gold') &&
    !lower.includes('paxg') &&
    !lower.includes('xaut') &&
    !lower.includes('bullion');

  const matchedTickers: string[] = [];
  let score = 0;

  if (RWA_ECOSYSTEM_REGEX.test(hay)) {
    score += 60;
  }

  for (const rule of TICKER_RULES) {
    if (rule.ticker === 'XAU' && isDigitalGoldNoise) continue;
    if (rule.pattern.test(hay)) {
      matchedTickers.push(rule.ticker);
      score += rule.highImpact ? 40 : 30;
    }
  }

  if (score === 0) {
    return { keep: false, score: 0, tickers: [], severity: 'info', sentiment: 'neutral' };
  }

  const bullish = BULLISH_REGEX.test(hay);
  const bearish = BEARISH_REGEX.test(hay);
  const sentiment: PulseSentiment =
    bullish && !bearish ? 'bullish' : bearish && !bullish ? 'bearish' : 'neutral';

  const severity: PulseSeverity = HIGH_IMPACT_REGEX.test(hay)
    ? 'high'
    : score >= 60
      ? 'notable'
      : 'info';

  return {
    keep: true,
    score,
    tickers: matchedTickers,
    severity,
    sentiment,
  };
}

/**
 * 100% deterministic ($0 LLM) News Ingestion & Triage Worker.
 * Polls CoinGecko Pro /news + TradFi/Macro RSS feeds, filters for Solana RWA
 * ecosystem news and real underlying asset catalysts, maps related Solana tokens,
 * and inserts deduplicated items into `ravee_pulse_items`.
 */
export async function runNewsTriage(): Promise<NewsTriageResult> {
  const ranAt = new Date().toISOString();
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [candidates, { data: existingRows }, snap] = await Promise.all([
    fetchAllNewsCandidates(),
    supabase
      .from('ravee_pulse_items')
      .select('metrics')
      .eq('kind', 'news')
      .gte('created_at', sevenDaysAgo),
    getAssetsSnapshot(),
  ]);

  const seenUrls = new Set<string>();
  for (const row of existingRows ?? []) {
    const metrics = (row.metrics ?? {}) as Record<string, unknown>;
    if (typeof metrics.url === 'string') {
      seenUrls.add(metrics.url.toLowerCase());
    }
  }

  const unseen = candidates.filter((c) => !seenUrls.has(c.url.toLowerCase()));
  if (unseen.length === 0) {
    return {
      fetched: candidates.length,
      unseen: 0,
      kept: 0,
      used_llm: false,
      ran_at: ranAt,
    };
  }

  const assets = [...snap.assets]
    .sort((a, b) => (b.dex_liquidity_usd ?? 0) - (a.dex_liquidity_usd ?? 0))
    .slice(0, 200);
  const tickerMap = buildTickerAssetMap(assets);

  const ranked = unseen
    .map((article) => ({ article, cls: scoreAndClassifyArticle(article) }))
    .filter((entry) => entry.cls.keep)
    .sort((a, b) => b.cls.score - a.cls.score)
    .slice(0, MAX_INSERT_PER_RUN);

  const inserts = ranked.map(({ article, cls }) => {
    const relatedIds = new Set<string>();
    for (const ticker of cls.tickers) {
      if (ticker === 'UST') {
        for (const a of assets.filter((x) => x.category === 'treasuries').slice(0, 2)) {
          relatedIds.add(a.coingecko_id);
        }
      } else {
        for (const a of (tickerMap.get(ticker) ?? []).slice(0, 2)) {
          relatedIds.add(a.coingecko_id);
        }
      }
      if (relatedIds.size >= 4) break;
    }

    const summary = (article.description || article.title).slice(0, 320);
    const body = [summary, `Source: ${article.source}`].join('\n\n');

    return {
      kind: 'news' as const,
      severity: cls.severity,
      title: article.title.slice(0, 180),
      summary,
      body,
      related_asset_ids: Array.from(relatedIds).slice(0, 4),
      metrics: {
        url: article.url,
        source: article.source,
        origin: article.origin,
        sentiment: cls.sentiment,
        published_at: article.published_at,
        thumb_url: article.thumb_url,
        underlying_tickers: cls.tickers,
      },
    };
  });

  if (inserts.length > 0) {
    const { data: insertedRows, error: insertErr } = await supabase
      .from('ravee_pulse_items')
      .insert(inserts)
      .select('id, severity, title, summary, related_asset_ids, metrics');
    if (insertErr) {
      throw new Error(`News triage failed inserting items: ${insertErr.message}`);
    }
    invalidatePulseCache();
    if (insertedRows && insertedRows.length > 0) {
      try {
        await evaluateNewsAlerts(insertedRows as InsertedNewsPulseItem[]);
      } catch (alertErr) {
        console.warn(
          '[news-triage] News alert evaluation failed:',
          alertErr instanceof Error ? alertErr.message : alertErr
        );
      }
    }
  }

  console.log(
    `[news-triage] Fetched ${candidates.length}, unseen ${unseen.length}, kept ${inserts.length} (deterministic $0)`
  );

  return {
    fetched: candidates.length,
    unseen: unseen.length,
    kept: inserts.length,
    used_llm: false,
    ran_at: ranAt,
  };
}
