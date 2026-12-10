-- Ravee: Solana RWA tables (isolated with ravee_ prefix)

create table if not exists public.ravee_assets (
  coingecko_id text primary key,
  symbol text not null,
  name text not null,
  solana_mint text not null,
  category text not null check (category in ('stocks', 'etfs', 'treasuries', 'commodities')),
  issuer text not null default 'Solana RWA',
  underlying_ticker text,
  image_url text,
  price_usd double precision,
  price_change_1h double precision,
  price_change_24h double precision,
  price_change_7d double precision,
  market_cap double precision,
  volume_24h double precision,
  circulating_supply double precision,
  dex_liquidity_usd double precision,
  dex_volume_24h double precision,
  top_pool_address text,
  top_dex_name text,
  sparkline_7d jsonb not null default '[]'::jsonb,
  categories text[] not null default '{}'::text[],
  last_synced_at timestamptz not null default now()
);

create index if not exists idx_ravee_assets_category on public.ravee_assets (category);
create index if not exists idx_ravee_assets_underlying on public.ravee_assets (underlying_ticker);
create index if not exists idx_ravee_assets_market_cap on public.ravee_assets (market_cap desc nulls last);
create index if not exists idx_ravee_assets_solana_mint on public.ravee_assets (solana_mint);

create table if not exists public.ravee_pulse_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('brief', 'alert', 'spread', 'news')),
  severity text not null default 'info' check (severity in ('info', 'notable', 'high')),
  title text not null,
  summary text not null,
  body text not null,
  related_asset_ids text[] not null default '{}'::text[],
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_ravee_pulse_created_at on public.ravee_pulse_items (created_at desc);
create index if not exists idx_ravee_pulse_kind on public.ravee_pulse_items (kind);

create table if not exists public.ravee_watchlists (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  coingecko_id text not null references public.ravee_assets (coingecko_id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (wallet_address, coingecko_id)
);

create index if not exists idx_ravee_watchlists_wallet on public.ravee_watchlists (wallet_address);

-- Row Level Security
alter table public.ravee_assets enable row level security;
alter table public.ravee_pulse_items enable row level security;
alter table public.ravee_watchlists enable row level security;

drop policy if exists "ravee_assets_public_read" on public.ravee_assets;
create policy "ravee_assets_public_read" on public.ravee_assets
  for select using (true);

drop policy if exists "ravee_pulse_public_read" on public.ravee_pulse_items;
create policy "ravee_pulse_public_read" on public.ravee_pulse_items
  for select using (true);

drop policy if exists "ravee_watchlists_public_read" on public.ravee_watchlists;
create policy "ravee_watchlists_public_read" on public.ravee_watchlists
  for select using (true);

drop policy if exists "ravee_watchlists_public_insert" on public.ravee_watchlists;
create policy "ravee_watchlists_public_insert" on public.ravee_watchlists
  for insert with check (length(wallet_address) >= 32 and length(wallet_address) <= 64);

drop policy if exists "ravee_watchlists_public_delete" on public.ravee_watchlists;
create policy "ravee_watchlists_public_delete" on public.ravee_watchlists
  for delete using (length(wallet_address) >= 32 and length(wallet_address) <= 64);

-- Enable Realtime on ravee_pulse_items
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ravee_pulse_items'
  ) then
    alter publication supabase_realtime add table public.ravee_pulse_items;
  end if;
end $$;
