import {
  assessGroupSpread,
  getCleanAssetDisplay,
  groupAssetsByUnderlying,
  type PulseSentiment,
  type PulseSeverity,
  type RwaAsset,
  type RwaCategory,
} from '@ravee/shared';
import { completeJson, isLlmConfigured } from '../llm.js';
import { supabase } from '../supabase.js';

export interface BriefRunResult {
  created: boolean;
  skipped_recent?: boolean;
  pulse_id?: string;
  title?: string;
  ran_at: string;
}

interface BriefLlmPayload {
  title?: string;
  summary?: string;
  body?: string;
  severity?: PulseSeverity;
  sentiment?: PulseSentiment;
  related_asset_ids?: string[];
}

function fmtUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

/**
 * Generates a concise 4-hour Solana RWA Market Brief grounded strictly in live
 * Supabase `ravee_assets`, multi-issuer spread telemetry, and recent news.
 */
export async function runMarketBrief(force = false): Promise<BriefRunResult> {
  const ranAt = new Date().toISOString();

  if (!force) {
    const elevenHoursAgo = new Date(Date.now() - 11 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await supabase
      .from('ravee_pulse_items')
      .select('id, created_at')
      .eq('kind', 'brief')
      .gte('created_at', elevenHoursAgo)
      .limit(1);

    if (recent && recent.length > 0) {
      return {
        created: false,
        skipped_recent: true,
        ran_at: ranAt,
      };
    }
  }

  const [{ data: assetRows, error: assetErr }, { data: recentNews }] = await Promise.all([
    supabase.from('ravee_assets').select('*'),
    supabase
      .from('ravee_pulse_items')
      .select('title, summary, metrics')
      .eq('kind', 'news')
      .order('created_at', { ascending: false })
      .limit(4),
  ]);

  if (assetErr) throw new Error(`Brief agent failed loading assets: ${assetErr.message}`);
  const assets = (assetRows ?? []) as RwaAsset[];
  if (assets.length === 0) {
    return { created: false, ran_at: ranAt };
  }

  const validIds = new Set(assets.map((a) => a.coingecko_id));
  const groups = groupAssetsByUnderlying(assets);

  // Compute compact aggregates
  let totalMarketCap = 0;
  let totalVolume24h = 0;
  let totalDexLiquidity = 0;
  const catStats: Record<RwaCategory, { count: number; mcap: number; sumChg: number; nChg: number }> = {
    stocks: { count: 0, mcap: 0, sumChg: 0, nChg: 0 },
    etfs: { count: 0, mcap: 0, sumChg: 0, nChg: 0 },
    treasuries: { count: 0, mcap: 0, sumChg: 0, nChg: 0 },
    commodities: { count: 0, mcap: 0, sumChg: 0, nChg: 0 },
  };

  for (const a of assets) {
    totalMarketCap += a.market_cap ?? 0;
    totalVolume24h += a.volume_24h ?? 0;
    totalDexLiquidity += a.dex_liquidity_usd ?? 0;
    const b = catStats[a.category];
    if (b) {
      b.count += 1;
      b.mcap += a.market_cap ?? 0;
      if (typeof a.price_change_24h === 'number' && Number.isFinite(a.price_change_24h)) {
        b.sumChg += a.price_change_24h;
        b.nChg += 1;
      }
    }
  }

  const liquidPrimaries = groups
    .map((g) => g.primary)
    .filter(
      (a) =>
        typeof a.price_change_24h === 'number' &&
        Number.isFinite(a.price_change_24h) &&
        (a.dex_liquidity_usd ?? 0) >= 15_000
    );

  const topGainers = [...liquidPrimaries]
    .sort((a, b) => (b.price_change_24h ?? 0) - (a.price_change_24h ?? 0))
    .slice(0, 4)
    .map((a) => ({
      coingecko_id: a.coingecko_id,
      symbol: a.symbol.toUpperCase(),
      name: getCleanAssetDisplay(a).displayName,
      price_usd: a.price_usd,
      change_24h_pct: Number((a.price_change_24h ?? 0).toFixed(2)),
      dex_liquidity_usd: a.dex_liquidity_usd,
    }));

  const topLosers = [...liquidPrimaries]
    .sort((a, b) => (a.price_change_24h ?? 0) - (b.price_change_24h ?? 0))
    .slice(0, 4)
    .map((a) => ({
      coingecko_id: a.coingecko_id,
      symbol: a.symbol.toUpperCase(),
      name: getCleanAssetDisplay(a).displayName,
      price_usd: a.price_usd,
      change_24h_pct: Number((a.price_change_24h ?? 0).toFixed(2)),
      dex_liquidity_usd: a.dex_liquidity_usd,
    }));

  const topSpreads = groups
    .map((g) => assessGroupSpread(g))
    .filter((s): s is NonNullable<typeof s> => s !== null && s.spread_pct >= 0.35)
    .sort((a, b) => b.spread_pct - a.spread_pct)
    .slice(0, 3)
    .map((s) => ({
      underlying: s.underlying_ticker,
      cheaper: `${s.cheaper.symbol.toUpperCase()} ($${s.cheaper.price_usd?.toFixed(2)})`,
      pricier: `${s.pricier.symbol.toUpperCase()} ($${s.pricier.price_usd?.toFixed(2)})`,
      spread_pct: s.spread_pct,
      actionable: s.actionable,
      coingecko_ids: [s.cheaper.coingecko_id, s.pricier.coingecko_id],
    }));

  const snapshot = {
    tracked_assets: assets.length,
    total_market_cap: fmtUsd(totalMarketCap),
    total_volume_24h: fmtUsd(totalVolume24h),
    total_dex_liquidity: fmtUsd(totalDexLiquidity),
    categories: Object.fromEntries(
      (Object.keys(catStats) as RwaCategory[]).map((k) => [
        k,
        {
          count: catStats[k].count,
          market_cap: fmtUsd(catStats[k].mcap),
          avg_24h_pct:
            catStats[k].nChg > 0
              ? Number((catStats[k].sumChg / catStats[k].nChg).toFixed(2))
              : 0,
        },
      ])
    ),
    top_gainers: topGainers,
    top_losers: topLosers,
    top_multi_issuer_spreads: topSpreads,
    recent_news: (recentNews ?? []).map((n) => ({ title: n.title, summary: n.summary })),
  };

  let title = `Solana RWA Desk Brief — ${fmtUsd(totalMarketCap)} MCap · ${fmtUsd(totalDexLiquidity)} DEX Depth`;
  let summary = `Tracking ${assets.length} Solana RWAs across stocks, ETFs, treasuries, and gold with ${fmtUsd(totalVolume24h)} in 24h volume.`;
  let body = [
    `Market snapshot: ${fmtUsd(totalMarketCap)} total market cap, ${fmtUsd(totalVolume24h)} 24h volume, and ${fmtUsd(totalDexLiquidity)} on-chain Solana DEX liquidity.`,
    topGainers[0]
      ? `• Leading gainer: ${topGainers[0].name} (${topGainers[0].symbol}) at ${topGainers[0].change_24h_pct >= 0 ? '+' : ''}${topGainers[0].change_24h_pct}%`
      : null,
    topLosers[0]
      ? `• Largest pullback: ${topLosers[0].name} (${topLosers[0].symbol}) at ${topLosers[0].change_24h_pct}%`
      : null,
    topSpreads[0]
      ? `• Widest issuer spread: ${topSpreads[0].underlying} at ${topSpreads[0].spread_pct.toFixed(2)}% (${topSpreads[0].cheaper} vs ${topSpreads[0].pricier})`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
  let severity: PulseSeverity = 'info';
  let sentiment: PulseSentiment = 'neutral';
  let relatedIds: string[] = [
    ...topGainers.slice(0, 2).map((g) => g.coingecko_id),
    ...topLosers.slice(0, 1).map((l) => l.coingecko_id),
  ];

  if (isLlmConfigured()) {
    try {
      const system = [
        'You are the Solana RWA Desk Analyst for Ravee.',
        'Write a crisp, calm, plain-English 4-hour market brief grounded STRICTLY in the provided JSON numbers.',
        'Never invent prices, yields, or facts not present in the snapshot. Zero hype, zero emojis.',
        'Return STRICT JSON only:',
        '{"title":"<= 80 chars sharp headline","summary":"1-2 crisp sentences (<= 220 chars)","body":"3-5 concise bullet points covering market tone, top movers, and notable Solana issuer spreads","severity":"info|notable","sentiment":"bullish|bearish|neutral","related_asset_ids":["coingecko_id_1","coingecko_id_2"]}',
      ].join('\n');

      const parsed = await completeJson<BriefLlmPayload>({
        role: 'brief',
        system,
        user: JSON.stringify(snapshot),
        temperature: 0.25,
        maxTokens: 700,
      });

      if (parsed?.title && parsed?.summary && parsed?.body) {
        title = parsed.title.trim().slice(0, 140);
        summary = parsed.summary.trim().slice(0, 320);
        body = parsed.body.trim();
        if (parsed.severity === 'notable' || parsed.severity === 'info') {
          severity = parsed.severity;
        }
        if (
          parsed.sentiment === 'bullish' ||
          parsed.sentiment === 'bearish' ||
          parsed.sentiment === 'neutral'
        ) {
          sentiment = parsed.sentiment;
        }
        if (Array.isArray(parsed.related_asset_ids)) {
          const filtered = parsed.related_asset_ids.filter((id) => validIds.has(id));
          if (filtered.length > 0) {
            relatedIds = filtered.slice(0, 5);
          }
        }
      }
    } catch (err) {
      console.warn('[brief] LLM brief generation failed, using deterministic fallback:', err instanceof Error ? err.message : err);
    }
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('ravee_pulse_items')
    .insert({
      kind: 'brief',
      severity,
      title,
      summary,
      body,
      related_asset_ids: relatedIds,
      metrics: {
        total_market_cap: totalMarketCap,
        total_volume_24h: totalVolume24h,
        total_dex_liquidity: totalDexLiquidity,
        tracked_assets: assets.length,
        sentiment,
        top_gainer: topGainers[0]?.symbol ?? null,
        top_loser: topLosers[0]?.symbol ?? null,
      },
    })
    .select('id')
    .single();

  if (insertErr) {
    throw new Error(`Brief agent failed inserting pulse item: ${insertErr.message}`);
  }

  console.log(`[brief] Published market brief: "${title}"`);

  return {
    created: true,
    pulse_id: inserted?.id,
    title,
    ran_at: ranAt,
  };
}
