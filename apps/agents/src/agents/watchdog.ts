import {
  assessGroupSpread,
  getCleanAssetDisplay,
  getShortProviderName,
  groupAssetsByUnderlying,
  scoreGroupExecution,
  type PulseSeverity,
  type RwaAsset,
} from '@ravee/shared';
import { supabase } from '../supabase.js';
import { fetchRelatedPredictions } from '../predictions.js';

export interface WatchdogRunResult {
  checked_assets: number;
  spreads_inserted: number;
  alerts_inserted: number;
  skipped_cooldown: number;
  ran_at: string;
}

const COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_INSERTIONS_PER_RUN = 5;

const SEVERITY_RANK: Record<PulseSeverity, number> = {
  info: 1,
  notable: 2,
  high: 3,
};

function fmtUsd(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

function fmtPrice(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value >= 100) return `$${value.toFixed(2)}`;
  if (value >= 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(4)}`;
}

function fmtPct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

/**
 * 100% deterministic Spread & Mover Watchdog ($0 LLM cost).
 * Runs after every CoinGecko sync to detect actionable multi-issuer spreads
 * and notable 24h price moves across Solana RWAs.
 */
export async function runWatchdog(): Promise<WatchdogRunResult> {
  const ranAt = new Date().toISOString();
  const cooldownSince = new Date(Date.now() - COOLDOWN_MS).toISOString();

  const [{ data: assetRows, error: assetErr }, { data: recentRows, error: recentErr }] =
    await Promise.all([
      supabase.from('ravee_assets').select('*'),
      supabase
        .from('ravee_pulse_items')
        .select('severity, metrics, created_at')
        .in('kind', ['spread', 'alert'])
        .gte('created_at', cooldownSince),
    ]);

  if (assetErr) throw new Error(`Watchdog failed loading assets: ${assetErr.message}`);
  if (recentErr) throw new Error(`Watchdog failed loading recent pulse: ${recentErr.message}`);

  const assets = (assetRows ?? []) as RwaAsset[];
  const recentByKey = new Map<string, PulseSeverity>();

  for (const row of recentRows ?? []) {
    const metrics = (row.metrics ?? {}) as Record<string, unknown>;
    const key = typeof metrics.dedupe_key === 'string' ? metrics.dedupe_key : null;
    if (!key) continue;
    const sev = row.severity as PulseSeverity;
    const prev = recentByKey.get(key);
    if (!prev || SEVERITY_RANK[sev] > SEVERITY_RANK[prev]) {
      recentByKey.set(key, sev);
    }
  }

  const pendingInserts: Array<{
    kind: 'spread' | 'alert';
    severity: PulseSeverity;
    title: string;
    summary: string;
    body: string;
    related_asset_ids: string[];
    metrics: Record<string, unknown>;
  }> = [];

  let skippedCooldown = 0;

  const canEmit = (dedupeKey: string, severity: PulseSeverity): boolean => {
    const prev = recentByKey.get(dedupeKey);
    if (!prev) return true;
    // Allow escalation from notable -> high even during cooldown
    if (SEVERITY_RANK[severity] > SEVERITY_RANK[prev]) return true;
    skippedCooldown += 1;
    return false;
  };

  // 1. Multi-issuer spread scan using deterministic execution decision model
  const groups = groupAssetsByUnderlying(assets);
  const spreadCandidates = groups
    .map((group) => ({ group, spread: assessGroupSpread(group) }))
    .filter(
      (entry): entry is { group: (typeof groups)[number]; spread: NonNullable<ReturnType<typeof assessGroupSpread>> } =>
        entry.spread !== null && entry.spread.verdict !== 'normal'
    )
    .sort((a, b) => {
      // Actionable spreads first, then largest spread %
      if (a.spread.actionable !== b.spread.actionable) {
        return a.spread.actionable ? -1 : 1;
      }
      return b.spread.spread_pct - a.spread.spread_pct;
    });

  for (const { group, spread } of spreadCandidates) {
    // Only emit thin-liquidity warnings if spread is noticeably wide (>= 2.5%) and pool has >= $2.5K
    if (!spread.actionable && (spread.spread_pct < 2.5 || spread.min_liquidity_usd < 2_500)) {
      continue;
    }

    const severity: PulseSeverity = spread.actionable
      ? spread.spread_pct >= 1.5
        ? 'high'
        : 'notable'
      : 'info';

    const dedupeKey = `spread:${spread.category}:${spread.underlying_ticker}`;
    if (!canEmit(dedupeKey, severity)) continue;

    const scores = scoreGroupExecution(group.providers);
    const preferred = scores.find((s) => s.verdict === 'preferred') ?? scores[0];
    const clean = getCleanAssetDisplay(group.primary);
    const cheapProv = getShortProviderName(spread.cheaper.issuer);
    const highProv = getShortProviderName(spread.pricier.issuer);

    const title = spread.actionable
      ? `${clean.displaySymbol} gap: ${spread.cheaper.symbol.toUpperCase()} is ${spread.spread_pct.toFixed(2)}% cheaper than ${spread.pricier.symbol.toUpperCase()}`
      : `${clean.displaySymbol} thin gap: ${spread.spread_pct.toFixed(2)}% between ${cheapProv} & ${highProv}`;

    const summary = spread.actionable
      ? `${cheapProv} (${fmtPrice(spread.cheaper.price_usd)}) is ${spread.spread_pct.toFixed(2)}% cheaper than ${highProv} (${fmtPrice(spread.pricier.price_usd)}) with ${fmtUsd(spread.min_liquidity_usd)}+ DEX depth on both legs.`
      : `${spread.cheaper.symbol.toUpperCase()} (${fmtPrice(spread.cheaper.price_usd)}) vs ${spread.pricier.symbol.toUpperCase()} (${fmtPrice(spread.pricier.price_usd)}), but thinner leg has only ${fmtUsd(spread.min_liquidity_usd)} Solana DEX liquidity.`;

    const bodyLines = [
      `Solana multi-issuer price gap detected for ${clean.displayName} (${clean.displaySymbol}).`,
      `• Cheaper leg: ${spread.cheaper.symbol.toUpperCase()} (${cheapProv}) at ${fmtPrice(spread.cheaper.price_usd)} · DEX liquidity ${fmtUsd(spread.cheaper.dex_liquidity_usd)}`,
      `• Pricier leg: ${spread.pricier.symbol.toUpperCase()} (${highProv}) at ${fmtPrice(spread.pricier.price_usd)} · DEX liquidity ${fmtUsd(spread.pricier.dex_liquidity_usd)}`,
      `• Decision verdict: ${spread.actionable ? 'ACTIONABLE' : 'THIN LIQUIDITY'} (${spread.spread_pct.toFixed(2)}% gap).`,
    ];
    if (preferred) {
      bodyLines.push(
        `• Execution model top pick: ${preferred.symbol.toUpperCase()} (${preferred.issuer}) — score ${preferred.score}/100 (${preferred.reason}).`
      );
    }

    pendingInserts.push({
      kind: 'spread',
      severity,
      title,
      summary,
      body: bodyLines.join('\n'),
      related_asset_ids: [spread.cheaper.coingecko_id, spread.pricier.coingecko_id],
      metrics: {
        dedupe_key: dedupeKey,
        underlying_ticker: spread.underlying_ticker,
        spread_pct: spread.spread_pct,
        verdict: spread.verdict,
        actionable: spread.actionable,
        cheaper_symbol: spread.cheaper.symbol.toUpperCase(),
        cheaper_price: spread.cheaper.price_usd,
        pricier_symbol: spread.pricier.symbol.toUpperCase(),
        pricier_price: spread.pricier.price_usd,
        min_liquidity_usd: spread.min_liquidity_usd,
        preferred_symbol: preferred?.symbol.toUpperCase() ?? null,
        preferred_score: preferred?.score ?? null,
      },
    });
  }

  // 2. Notable 24h movers & treasury peg-shift alerts
  const moverCandidates = groups
    .map((g) => g.primary)
    .filter((a) => {
      if (typeof a.price_change_24h !== 'number' || !Number.isFinite(a.price_change_24h)) {
        return false;
      }
      if (a.category === 'treasuries') {
        return Math.abs(a.price_change_24h) >= 0.75 && (a.market_cap ?? 0) >= 1_000_000;
      }
      return Math.abs(a.price_change_24h) >= 5.0 && (a.dex_liquidity_usd ?? 0) >= 20_000;
    })
    .sort((a, b) => Math.abs(b.price_change_24h ?? 0) - Math.abs(a.price_change_24h ?? 0));

  for (const asset of moverCandidates) {
    const chg = asset.price_change_24h as number;
    const absChg = Math.abs(chg);
    const isTreasury = asset.category === 'treasuries';
    const severity: PulseSeverity = isTreasury
      ? absChg >= 1.5
        ? 'high'
        : 'notable'
      : absChg >= 10
        ? 'high'
        : 'notable';

    const dedupeKey = `mover:${asset.coingecko_id}:${chg >= 0 ? 'up' : 'down'}`;
    if (!canEmit(dedupeKey, severity)) continue;

    const clean = getCleanAssetDisplay(asset);
    const direction = chg >= 0 ? 'up' : 'down';
    const sentiment = chg >= 0 ? 'bullish' : 'bearish';

    const title = isTreasury
      ? `${clean.displaySymbol} NAV ${direction} ${absChg.toFixed(2)}%`
      : `${clean.displayName} (${clean.displaySymbol}) ${direction} ${absChg.toFixed(1)}%`;

    const summary = `${asset.symbol.toUpperCase()} via ${clean.providerShort} at ${fmtPrice(asset.price_usd)} · ${fmtUsd(asset.dex_liquidity_usd)} DEX depth · ${fmtUsd(asset.volume_24h)} 24h vol`;

    const body = [
      `${clean.displayName} (${asset.symbol.toUpperCase()} via ${asset.issuer}) recorded a ${fmtPct(chg)} 24h move on Solana.`,
      `• Current price: ${fmtPrice(asset.price_usd)}`,
      `• 24h volume: ${fmtUsd(asset.volume_24h)} · Solana DEX liquidity: ${fmtUsd(asset.dex_liquidity_usd)}`,
      asset.top_dex_name ? `• Primary Solana venue: ${asset.top_dex_name}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    pendingInserts.push({
      kind: 'alert',
      severity,
      title,
      summary,
      body,
      related_asset_ids: [asset.coingecko_id],
      metrics: {
        dedupe_key: dedupeKey,
        price_usd: asset.price_usd,
        price_change_24h: chg,
        dex_liquidity_usd: asset.dex_liquidity_usd,
        volume_24h: asset.volume_24h,
        sentiment,
        category: asset.category,
      },
    });
  }

  // 3. Prediction Odds vs. RWA Price Alerts (Jupiter Prediction Markets)
  const predictionWatchCandidates = groups
    .map((g) => g.primary)
    .filter(
      (a) =>
        typeof a.price_change_24h === 'number' &&
        Number.isFinite(a.price_change_24h) &&
        Math.abs(a.price_change_24h) >= 2.5 &&
        (a.dex_liquidity_usd ?? 0) >= 25_000
    )
    .sort((a, b) => Math.abs(b.price_change_24h ?? 0) - Math.abs(a.price_change_24h ?? 0))
    .slice(0, 4);

  for (const asset of predictionWatchCandidates) {
    try {
      const markets = await fetchRelatedPredictions(asset);
      const topMarket = markets.find(
        (m) => m.volume_usd >= 10_000 && (m.yes_pct >= 70 || m.yes_pct <= 30)
      );
      if (!topMarket) continue;

      const dedupeKey = `prediction:${asset.coingecko_id}:${topMarket.market_id}`;
      const severity: PulseSeverity =
        Math.abs(asset.price_change_24h ?? 0) >= 5 ? 'high' : 'notable';
      if (!canEmit(dedupeKey, severity)) continue;

      const clean = getCleanAssetDisplay(asset);
      const chg = asset.price_change_24h as number;
      const sideLabel = topMarket.yes_pct >= 50 ? `Yes ${topMarket.yes_pct}%` : `No ${topMarket.no_pct}%`;

      pendingInserts.push({
        kind: 'alert',
        severity,
        title: `${clean.displaySymbol} ${fmtPct(chg)} vs. ${sideLabel} prediction odds`,
        summary: `${topMarket.title} (${sideLabel}, ${fmtUsd(topMarket.volume_usd)} vol) as ${clean.displaySymbol} trades at ${fmtPrice(asset.price_usd)}`,
        body: [
          `Prediction-market watch for ${clean.displayName} (${asset.symbol.toUpperCase()} via ${clean.providerShort}):`,
          `• Token move: ${fmtPrice(asset.price_usd)} (${fmtPct(chg)} 24h) with ${fmtUsd(asset.dex_liquidity_usd)} Solana DEX depth`,
          `• Live market: "${topMarket.title}" pricing Yes ${topMarket.yes_pct}% / No ${topMarket.no_pct}% (${fmtUsd(topMarket.volume_usd)} volume on ${topMarket.venue})`,
          `• Market link: ${topMarket.url}`,
        ].join('\n'),
        related_asset_ids: [asset.coingecko_id],
        metrics: {
          dedupe_key: dedupeKey,
          signal_type: 'prediction_odds',
          price_usd: asset.price_usd,
          price_change_24h: chg,
          prediction_market_id: topMarket.market_id,
          prediction_title: topMarket.title,
          prediction_yes_pct: topMarket.yes_pct,
          prediction_volume_usd: topMarket.volume_usd,
          sentiment: chg >= 0 ? 'bullish' : 'bearish',
        },
      });
    } catch {
      // Non-fatal: skip if prediction lookup fails for this asset
    }
  }

  const toInsert = pendingInserts.slice(0, MAX_INSERTIONS_PER_RUN);
  let spreadsInserted = 0;
  let alertsInserted = 0;

  if (toInsert.length > 0) {
    const { error: insertErr } = await supabase.from('ravee_pulse_items').insert(toInsert);
    if (insertErr) {
      throw new Error(`Watchdog failed inserting pulse items: ${insertErr.message}`);
    }
    for (const item of toInsert) {
      if (item.kind === 'spread') spreadsInserted += 1;
      else alertsInserted += 1;
    }
  }

  console.log(
    `[watchdog] Checked ${assets.length} assets -> inserted ${spreadsInserted} spreads, ${alertsInserted} alerts (${skippedCooldown} in cooldown)`
  );

  return {
    checked_assets: assets.length,
    spreads_inserted: spreadsInserted,
    alerts_inserted: alertsInserted,
    skipped_cooldown: skippedCooldown,
    ran_at: ranAt,
  };
}
