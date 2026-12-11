-- Ravee: Custom RWA Baskets table (isolated with ravee_ prefix)

create table if not exists public.ravee_baskets (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  name text not null,
  description text not null default '',
  legs jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ravee_baskets_wallet_len check (length(wallet_address) >= 32 and length(wallet_address) <= 64),
  constraint ravee_baskets_name_len check (length(trim(name)) >= 1 and length(name) <= 64)
);

create index if not exists idx_ravee_baskets_wallet on public.ravee_baskets (wallet_address, created_at desc);
create index if not exists idx_ravee_baskets_created_at on public.ravee_baskets (created_at desc);

alter table public.ravee_baskets enable row level security;

drop policy if exists "ravee_baskets_public_read" on public.ravee_baskets;
create policy "ravee_baskets_public_read" on public.ravee_baskets
  for select using (true);

drop policy if exists "ravee_baskets_public_insert" on public.ravee_baskets;
create policy "ravee_baskets_public_insert" on public.ravee_baskets
  for insert with check (length(wallet_address) >= 32 and length(wallet_address) <= 64);

drop policy if exists "ravee_baskets_public_delete" on public.ravee_baskets;
create policy "ravee_baskets_public_delete" on public.ravee_baskets
  for delete using (length(wallet_address) >= 32 and length(wallet_address) <= 64);
