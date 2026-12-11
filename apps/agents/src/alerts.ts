import {
  assessGroupSpread,
  getCleanAssetDisplay,
  groupAssetsByUnderlying,
  type AlertKind,
  type AlertStatus,
  type AlertsSnapshotResponse,
  type CreateAlertRequest,
  type PulseSeverity,
  type RwaAlert,
  type RwaAlertEvent,
  type RwaAsset,
} from '@ravee/shared';
import { getAssetsSnapshot, resolveAssetFromSnapshot } from './store.js';
import { supabase } from './supabase.js';

export interface AlertEvaluationResult {
  checked_alerts: number;
  triggered: number;
  skipped_cooldown: number;
  ran_at: string;
}

const PCT_MOVE_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours
const SPREAD_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours
const NEWS_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per alert

function fmtPrice(value: number): string {
  if (value >= 100) return `$${value.toFixed(2)}`;
  if (value >= 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(4)}`;
}

function fmtSignedPct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

export async function listUserAlerts(ownerId: string): Promise<AlertsSnapshotResponse> {
  const [alertsRes, eventsRes] = await Promise.all([
    supabase
      .from('ravee_alerts')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('ravee_alert_events')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(60),
  ]);

  if (alertsRes.error) {
    throw new Error(`Failed to fetch alerts: ${alertsRes.error.message}`);
  }
  if (eventsRes.error) {
    throw new Error(`Failed to fetch alert events: ${eventsRes.error.message}`);
  }

  const alerts = (alertsRes.data ?? []) as RwaAlert[];
  const events = (eventsRes.data ?? []) as RwaAlertEvent[];
  const unread_count = events.reduce((acc, e) => acc + (e.read ? 0 : 1), 0);

  return { alerts, events, unread_count };
}

export async function createUserAlert(input: CreateAlertRequest): Promise<RwaAlert> {
  const snap = await getAssetsSnapshot();
  const asset = resolveAssetFromSnapshot(snap, input.coingecko_id);
  if (!asset) {
    throw new Error(`Asset "${input.coingecko_id}" not found.`);
  }

  const clean = getCleanAssetDisplay(asset);
  const kind: AlertKind = input.kind;
  let threshold: number | null = null;

  if (kind === 'news_impact') {
    threshold = null;
    // Deduplicate active news_impact alert per owner + asset
    const { data: existing } = await supabase
      .from('ravee_alerts')
      .select('*')
      .eq('owner_id', input.owner_id)
      .eq('coingecko_id', asset.coingecko_id)
      .eq('kind', 'news_impact')
      .maybeSingle();

    if (existing) {
      if ((existing as RwaAlert).status !== 'active') {
        const { data: reactivated, error: reactErr } = await supabase
          .from('ravee_alerts')
          .update({ status: 'active' })
          .eq('id', (existing as RwaAlert).id)
          .select('*')
          .single();
        if (reactErr) throw new Error(reactErr.message);
        return reactivated as RwaAlert;
      }
      return existing as RwaAlert;
    }
  } else {
    const raw = input.threshold;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
      throw new Error('Threshold must be a positive number.');
    }
    if (kind === 'pct_move' && raw > 500) {
      throw new Error('% move threshold must be 500% or less.');
    }
    if (kind === 'spread_gt' && raw > 100) {
      throw new Error('Spread threshold must be 100% or less.');
    }
    threshold = raw;
  }

  const { data, error } = await supabase
    .from('ravee_alerts')
    .insert({
      owner_id: input.owner_id,
      coingecko_id: asset.coingecko_id,
      symbol: clean.displaySymbol,
      asset_name: clean.displayName,
      underlying_ticker: asset.underlying_ticker,
      kind,
      threshold,
      status: 'active',
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to create alert.');
  }

  return data as RwaAlert;
}

export async function updateUserAlertStatus(
  alertId: string,
  ownerId: string,
  status: AlertStatus
): Promise<RwaAlert> {
  const { data, error } = await supabase
    .from('ravee_alerts')
    .update({ status })
    .eq('id', alertId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Alert not found.');
  }
  return data as RwaAlert;
}

export async function deleteUserAlert(alertId: string, ownerId: string): Promise<void> {
  const { error } = await supabase
    .from('ravee_alerts')
    .delete()
    .eq('id', alertId)
    .eq('owner_id', ownerId);

  if (error) {
    throw new Error(`Failed to delete alert: ${error.message}`);
  }
}

export async function markAlertEventsRead(
  ownerId: string,
  eventId?: string
): Promise<void> {
  let query = supabase
    .from('ravee_alert_events')
    .update({ read: true })
    .eq('owner_id', ownerId)
    .eq('read', false);

  if (eventId) {
    query = query.eq('id', eventId);
  }

  const { error } = await query;
  if (error) {
    throw new Error(`Failed to mark alerts read: ${error.message}`);
  }
}

export async function claimGuestAlerts(
  fromOwnerId: string,
  toOwnerId: string
): Promise<{ migrated_alerts: number; migrated_events: number }> {
  if (!fromOwnerId || !toOwnerId || fromOwnerId === toOwnerId) {
    return { migrated_alerts: 0, migrated_events: 0 };
  }

  const [{ data: movedAlerts, error: alertsErr }, { data: movedEvents, error: eventsErr }] =
    await Promise.all([
      supabase
        .from('ravee_alerts')
        .update({ owner_id: toOwnerId })
        .eq('owner_id', fromOwnerId)
        .select('id'),
      supabase
        .from('ravee_alert_events')
        .update({ owner_id: toOwnerId })
        .eq('owner_id', fromOwnerId)
        .select('id'),
    ]);

  if (alertsErr) {
    throw new Error(`Failed to claim guest alerts: ${alertsErr.message}`);
  }
  if (eventsErr) {
    throw new Error(`Failed to claim guest events: ${eventsErr.message}`);
  }

  return {
    migrated_alerts: movedAlerts?.length ?? 0,
    migrated_events: movedEvents?.length ?? 0,
  };
}

/**
 * Deterministic market alert evaluator ($0 LLM cost).
 * Evaluates active price_above, price_below, pct_move, and spread_gt alerts
 * against the latest CoinGecko + GeckoTerminal snapshot.
 */
export async function evaluateMarketAlerts(): Promise<AlertEvaluationResult> {
  const now = Date.now();
  const ranAt = new Date(now).toISOString();

  const [snap, { data: activeRows, error }] = await Promise.all([
    getAssetsSnapshot(),
    supabase
      .from('ravee_alerts')
      .select('*')
      .eq('status', 'active')
      .in('kind', ['price_above', 'price_below', 'pct_move', 'spread_gt'])
      .limit(500),
  ]);

  if (error) {
    throw new Error(`Alert evaluator query failed: ${error.message}`);
  }

  const alerts = (activeRows ?? []) as RwaAlert[];
  if (alerts.length === 0) {
    return { checked_alerts: 0, triggered: 0, skipped_cooldown: 0, ran_at: ranAt };
  }

  const assetById = new Map<string, RwaAsset>();
  for (const a of snap.assets) {
    assetById.set(a.coingecko_id, a);
  }

  // Pre-compute multi-issuer spread map by uppercase underlying_ticker
  const spreadByUnderlying = new Map<
    string,
    {
      spreadPct: number;
      minSymbol: string;
      minPrice: number;
      maxSymbol: string;
      maxPrice: number;
    }
  >();
  for (const group of groupAssetsByUnderlying(snap.assets)) {
    if (group.providers.length < 2) continue;
    const spread = assessGroupSpread(group);
    if (!spread) continue;
    if (spread.cheaper.price_usd == null || spread.pricier.price_usd == null) continue;
    spreadByUnderlying.set(spread.underlying_ticker.toUpperCase(), {
      spreadPct: spread.spread_pct,
      minSymbol: spread.cheaper.symbol.toUpperCase(),
      minPrice: spread.cheaper.price_usd,
      maxSymbol: spread.pricier.symbol.toUpperCase(),
      maxPrice: spread.pricier.price_usd,
    });
  }

  const eventsToInsert: Array<Omit<RwaAlertEvent, 'id' | 'created_at'>> = [];
  const alertUpdates: Array<{
    id: string;
    status: AlertStatus;
    trigger_count: number;
    last_triggered_at: string;
    last_trigger_summary: string;
    last_trigger_value: number;
  }> = [];

  let skippedCooldown = 0;

  for (const alert of alerts) {
    const asset = assetById.get(alert.coingecko_id);
    if (!asset) continue;
    const threshold = alert.threshold;
    if (typeof threshold !== 'number' || !Number.isFinite(threshold)) continue;

    const lastTriggeredMs = alert.last_triggered_at
      ? Date.parse(alert.last_triggered_at)
      : 0;

    if (alert.kind === 'price_above' || alert.kind === 'price_below') {
      const price = asset.price_usd;
      if (typeof price !== 'number' || !Number.isFinite(price)) continue;

      const hit =
        alert.kind === 'price_above' ? price >= threshold : price <= threshold;
      if (!hit) continue;

      const directionWord = alert.kind === 'price_above' ? 'above' : 'below';
      const title = `${alert.symbol} hit ${fmtPrice(price)}`;
      const summary = `${directionWord === 'above' ? 'Above' : 'Below'} your ${fmtPrice(threshold)} target (${fmtSignedPct(asset.price_change_24h ?? 0)} 24h).`;

      eventsToInsert.push({
        alert_id: alert.id,
        owner_id: alert.owner_id,
        coingecko_id: alert.coingecko_id,
        symbol: alert.symbol,
        asset_name: alert.asset_name,
        kind: alert.kind,
        severity: 'high',
        title,
        summary,
        metric_value: price,
        pulse_item_id: null,
        read: false,
      });

      alertUpdates.push({
        id: alert.id,
        status: 'triggered', // one-shot price targets disarm after firing
        trigger_count: alert.trigger_count + 1,
        last_triggered_at: ranAt,
        last_trigger_summary: title,
        last_trigger_value: price,
      });
      continue;
    }

    if (alert.kind === 'pct_move') {
      const pct24h = asset.price_change_24h;
      if (typeof pct24h !== 'number' || !Number.isFinite(pct24h)) continue;
      if (Math.abs(pct24h) < threshold) continue;

      if (lastTriggeredMs > 0 && now - lastTriggeredMs < PCT_MOVE_COOLDOWN_MS) {
        skippedCooldown++;
        continue;
      }

      const dir = pct24h >= 0 ? 'up' : 'down';
      const severity: PulseSeverity = Math.abs(pct24h) >= Math.max(threshold * 1.5, 6) ? 'high' : 'notable';
      const title = `${alert.symbol} ${dir} ${fmtSignedPct(pct24h)}`;
      const pricePart =
        typeof asset.price_usd === 'number' ? `Now ${fmtPrice(asset.price_usd)} · ` : '';
      const summary = `${pricePart}past your ±${threshold}% 24h alert.`;

      eventsToInsert.push({
        alert_id: alert.id,
        owner_id: alert.owner_id,
        coingecko_id: alert.coingecko_id,
        symbol: alert.symbol,
        asset_name: alert.asset_name,
        kind: alert.kind,
        severity,
        title,
        summary,
        metric_value: pct24h,
        pulse_item_id: null,
        read: false,
      });

      alertUpdates.push({
        id: alert.id,
        status: 'active', // stays armed with 4h cooldown
        trigger_count: alert.trigger_count + 1,
        last_triggered_at: ranAt,
        last_trigger_summary: title,
        last_trigger_value: pct24h,
      });
      continue;
    }

    if (alert.kind === 'spread_gt') {
      const underlying = (alert.underlying_ticker ?? asset.underlying_ticker ?? '').toUpperCase();
      if (!underlying) continue;
      const spread = spreadByUnderlying.get(underlying);
      if (!spread || spread.spreadPct < threshold) continue;

      if (lastTriggeredMs > 0 && now - lastTriggeredMs < SPREAD_COOLDOWN_MS) {
        skippedCooldown++;
        continue;
      }

      const severity: PulseSeverity = spread.spreadPct >= Math.max(threshold * 1.5, 1.5) ? 'high' : 'notable';
      const title = `${underlying} spread at ${spread.spreadPct.toFixed(2)}%`;
      const summary = `${spread.minSymbol} ${fmtPrice(spread.minPrice)} vs ${spread.maxSymbol} ${fmtPrice(spread.maxPrice)}.`;

      eventsToInsert.push({
        alert_id: alert.id,
        owner_id: alert.owner_id,
        coingecko_id: alert.coingecko_id,
        symbol: alert.symbol,
        asset_name: alert.asset_name,
        kind: alert.kind,
        severity,
        title,
        summary,
        metric_value: spread.spreadPct,
        pulse_item_id: null,
        read: false,
      });

      alertUpdates.push({
        id: alert.id,
        status: 'active', // stays armed with 2h cooldown
        trigger_count: alert.trigger_count + 1,
        last_triggered_at: ranAt,
        last_trigger_summary: title,
        last_trigger_value: spread.spreadPct,
      });
    }
  }

  if (eventsToInsert.length > 0) {
    const { error: insErr } = await supabase
      .from('ravee_alert_events')
      .insert(eventsToInsert);
    if (insErr) {
      throw new Error(`Failed inserting alert events: ${insErr.message}`);
    }

    await Promise.all(
      alertUpdates.map((u) =>
        supabase
          .from('ravee_alerts')
          .update({
            status: u.status,
            trigger_count: u.trigger_count,
            last_triggered_at: u.last_triggered_at,
            last_trigger_summary: u.last_trigger_summary,
            last_trigger_value: u.last_trigger_value,
          })
          .eq('id', u.id)
      )
    );
  }

  if (eventsToInsert.length > 0) {
    console.log(
      `[alerts] Evaluated ${alerts.length} active alerts → triggered ${eventsToInsert.length} (cooldown skipped ${skippedCooldown})`
    );
  }

  return {
    checked_alerts: alerts.length,
    triggered: eventsToInsert.length,
    skipped_cooldown: skippedCooldown,
    ran_at: ranAt,
  };
}

export interface InsertedNewsPulseItem {
  id: string;
  severity: PulseSeverity;
  title: string;
  summary: string;
  related_asset_ids: string[];
  metrics?: Record<string, unknown>;
}

/**
 * Fires user `news_impact` alerts when notable/high-impact news items are
 * inserted into `ravee_pulse_items` by News Triage.
 */
export async function evaluateNewsAlerts(
  pulseItems: InsertedNewsPulseItem[]
): Promise<number> {
  const impactful = pulseItems.filter(
    (item) => item.severity === 'high' || item.severity === 'notable'
  );
  if (impactful.length === 0) return 0;

  const { data: activeRows, error } = await supabase
    .from('ravee_alerts')
    .select('*')
    .eq('status', 'active')
    .eq('kind', 'news_impact')
    .limit(500);

  if (error || !activeRows || activeRows.length === 0) return 0;

  const alerts = activeRows as RwaAlert[];
  const now = Date.now();
  const ranAt = new Date(now).toISOString();

  const eventsToInsert: Array<Omit<RwaAlertEvent, 'id' | 'created_at'>> = [];
  const updatedAlertIds = new Map<string, { count: number; title: string }>();

  for (const alert of alerts) {
    const lastTriggeredMs = alert.last_triggered_at
      ? Date.parse(alert.last_triggered_at)
      : 0;
    if (lastTriggeredMs > 0 && now - lastTriggeredMs < NEWS_COOLDOWN_MS) {
      continue;
    }

    const alertUnderlying = alert.underlying_ticker?.toUpperCase() ?? null;

    const matched = impactful.find((item) => {
      if (item.related_asset_ids.includes(alert.coingecko_id)) return true;
      const tickers = Array.isArray(item.metrics?.underlying_tickers)
        ? (item.metrics?.underlying_tickers as string[]).map((t) => t.toUpperCase())
        : [];
      return alertUnderlying !== null && tickers.includes(alertUnderlying);
    });

    if (!matched) continue;

    eventsToInsert.push({
      alert_id: alert.id,
      owner_id: alert.owner_id,
      coingecko_id: alert.coingecko_id,
      symbol: alert.symbol,
      asset_name: alert.asset_name,
      kind: 'news_impact',
      severity: matched.severity,
      title: `${alert.symbol}: ${matched.title.slice(0, 120)}`,
      summary: matched.summary.slice(0, 260),
      metric_value: null,
      pulse_item_id: matched.id,
      read: false,
    });

    updatedAlertIds.set(alert.id, {
      count: alert.trigger_count + 1,
      title: matched.title.slice(0, 140),
    });
  }

  if (eventsToInsert.length === 0) return 0;

  const { error: insErr } = await supabase
    .from('ravee_alert_events')
    .insert(eventsToInsert);
  if (insErr) {
    console.warn('[alerts] Failed inserting news alert events:', insErr.message);
    return 0;
  }

  await Promise.all(
    Array.from(updatedAlertIds.entries()).map(([id, meta]) =>
      supabase
        .from('ravee_alerts')
        .update({
          trigger_count: meta.count,
          last_triggered_at: ranAt,
          last_trigger_summary: meta.title,
        })
        .eq('id', id)
    )
  );

  console.log(`[alerts] Fired ${eventsToInsert.length} breaking news alert(s)`);
  return eventsToInsert.length;
}
