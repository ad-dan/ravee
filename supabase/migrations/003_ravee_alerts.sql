-- Ravee: Realtime in-app user alerts & trigger events (guest + wallet friendly)

create table if not exists public.ravee_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null check (length(owner_id) >= 8 and length(owner_id) <= 80),
  coingecko_id text not null references public.ravee_assets (coingecko_id) on delete cascade,
  symbol text not null,
  asset_name text not null,
  underlying_ticker text,
  kind text not null check (kind in ('price_above', 'price_below', 'pct_move', 'spread_gt', 'news_impact')),
  threshold double precision,
  status text not null default 'active' check (status in ('active', 'triggered', 'paused')),
  trigger_count integer not null default 0,
  last_triggered_at timestamptz,
  last_trigger_summary text,
  last_trigger_value double precision,
  created_at timestamptz not null default now()
);

create index if not exists idx_ravee_alerts_owner
  on public.ravee_alerts (owner_id, created_at desc);

create index if not exists idx_ravee_alerts_active_kind
  on public.ravee_alerts (kind, coingecko_id)
  where status = 'active';

create table if not exists public.ravee_alert_events (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid references public.ravee_alerts (id) on delete set null,
  owner_id text not null check (length(owner_id) >= 8 and length(owner_id) <= 80),
  coingecko_id text not null,
  symbol text not null,
  asset_name text not null,
  kind text not null check (kind in ('price_above', 'price_below', 'pct_move', 'spread_gt', 'news_impact')),
  severity text not null default 'notable' check (severity in ('info', 'notable', 'high')),
  title text not null,
  summary text not null,
  metric_value double precision,
  pulse_item_id uuid references public.ravee_pulse_items (id) on delete set null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_ravee_alert_events_owner
  on public.ravee_alert_events (owner_id, created_at desc);

create index if not exists idx_ravee_alert_events_unread
  on public.ravee_alert_events (owner_id, created_at desc)
  where read = false;

-- Row Level Security
alter table public.ravee_alerts enable row level security;
alter table public.ravee_alert_events enable row level security;

drop policy if exists "ravee_alerts_public_read" on public.ravee_alerts;
create policy "ravee_alerts_public_read" on public.ravee_alerts
  for select using (true);

drop policy if exists "ravee_alerts_public_insert" on public.ravee_alerts;
create policy "ravee_alerts_public_insert" on public.ravee_alerts
  for insert with check (length(owner_id) >= 8 and length(owner_id) <= 80);

drop policy if exists "ravee_alerts_public_update" on public.ravee_alerts;
create policy "ravee_alerts_public_update" on public.ravee_alerts
  for update using (length(owner_id) >= 8 and length(owner_id) <= 80);

drop policy if exists "ravee_alerts_public_delete" on public.ravee_alerts;
create policy "ravee_alerts_public_delete" on public.ravee_alerts
  for delete using (length(owner_id) >= 8 and length(owner_id) <= 80);

drop policy if exists "ravee_alert_events_public_read" on public.ravee_alert_events;
create policy "ravee_alert_events_public_read" on public.ravee_alert_events
  for select using (true);

drop policy if exists "ravee_alert_events_public_update" on public.ravee_alert_events;
create policy "ravee_alert_events_public_update" on public.ravee_alert_events
  for update using (length(owner_id) >= 8 and length(owner_id) <= 80);

-- Enable Realtime on ravee_alerts and ravee_alert_events
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ravee_alerts'
  ) then
    alter publication supabase_realtime add table public.ravee_alerts;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ravee_alert_events'
  ) then
    alter publication supabase_realtime add table public.ravee_alert_events;
  end if;
end $$;
