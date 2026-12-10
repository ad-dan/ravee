# Ravee — Master Plan

**Hackathon:** Long Tail: A CoinGecko API Hackathon on Solana (Superteam Earn)  
**Deadline:** December 15, 2026  
**Primary Track:** Consumer Apps (with Trading/Financial Markets + AI Agents sprinkled in)  
**Concept:** One-stop Real-World Assets (RWA) consumer platform exclusively for **Solana** — covering Tokenized Stocks, ETFs, Treasuries, and Commodities, powered by CoinGecko Pro API + GeckoTerminal Solana DEX data.

---

## Product & Design Principles

- **Theme:** **Dark theme only**, modern, sleek consumer fintech (think Linear / Robinhood Dark / Mercury Dark).
- **Explicit Anti-Patterns:**
  - **NOT** neobrutalist (no thick black borders, hard offset drop shadows, or harsh comic blocks).
  - **NO AI slop** (no purple/neon gradients, no glassmorphism blur soup, no sparkle badges everywhere, no bloated marketing hero fluff).
- **Visual System:**
  - Obsidian/charcoal canvas (`#0A0C0E`), elevated cards (`#121519`), interactive surfaces (`#181C22`), 1px hairline borders (`rgba(255,255,255,0.08)`).
  - High-contrast off-white typography (`#F4F6F8`), cool muted gray secondary text (`#8B949E`), strict `tabular-nums` monospace for all prices, yields, spreads, and liquidity figures.
  - One disciplined brand accent + restrained semantic green/red for market moves.
- **Data Grounding:** Every price, market cap, liquidity figure, spread, and AI brief must come strictly from live CoinGecko / on-chain data—never fabricated.

---

## Architecture & Stack

- **Monorepo:** `pnpm` workspace (`apps/web`, `apps/agents`, `packages/shared`) mirroring `/Users/ad/Desktop/AGENTIC MARKETS`.
- **Frontend (`apps/web` → Vercel):** Next.js 16 (App Router), React 19, Tailwind CSS v4, `@tanstack/react-query`, `@supabase/supabase-js`, Solana Wallet Adapter (Phantom, Solflare), public Solana Mainnet RPC (`https://api.mainnet-beta.solana.com`).
- **Agents & API (`apps/agents` → Railway):** TypeScript + Hono (`@hono/node-server`), `tsx`, `zod`, `@supabase/supabase-js`, `openai` SDK pointed at **OpenRouter + DeepSeek** (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`).
- **Database & Realtime (Supabase):**
  - Reusing existing free-tier Supabase project (`vcboaiihribmdyazuxdx`, shared with `AGENTIC MARKETS`).
  - **Strict isolation:** All Ravee tables are prefixed with `ravee_` (`ravee_assets`, `ravee_pulse_items`, `ravee_watchlists`) so existing tables are untouched.
- **API Keys & Secrets (kept in gitignored `.env` / `.env.local` only):**
  - `COINGECKO_API_KEY` — CoinGecko Pro API (`https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`). Verified working with 150+ live Solana RWAs.
  - `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — reusable from `/Users/ad/Desktop/AGENTIC MARKETS`.
  - `SOLANA_RPC_URL` / `NEXT_PUBLIC_SOLANA_RPC_URL` — Public Solana Mainnet RPC (`https://api.mainnet-beta.solana.com`).

---

## Already Completed (Pre-Phase 1 Setup)

- [x] Verified CoinGecko Pro API key & live Solana RWA category coverage (`xstocks-ecosystem`, `ondo-tokenized-assets`, `remora-markets-tokenized-rstocks`, `tokenized-stock`, `tokenized-exchange-traded-funds-etfs`, `tokenized-treasuries`, `tokenized-commodities`, `tokenized-gold`).
- [x] Scaffolded root monorepo (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`).
- [x] Created `packages/shared` (`@ravee/shared`) with shared types (`RwaAsset`, `RwaPulseItem`, `RwaWatchlistItem`, `CopilotResponse`, `RwaMarketOverview`) and `inferIssuerAndUnderlying()`.
- [x] Applied Supabase migration `supabase/migrations/001_ravee_init.sql` creating `ravee_assets`, `ravee_pulse_items` (with Realtime enabled), `ravee_watchlists`, indexes, and RLS policies.

---

## Execution Phases

### Phase 1 — CoinGecko Data Pipeline (`apps/agents` core)
**Goal:** Build the `apps/agents` TypeScript + Hono service, wire up live CoinGecko Pro + GeckoTerminal Solana DEX ingestion, populate `ravee_assets` in Supabase, and expose clean read/chart APIs.

- Scaffold `apps/agents` (`package.json`, `tsconfig.json`, `.env.example`, local `.env`).
- Implement `coingecko.ts` client (`https://pro-api.coingecko.com/api/v3`):
  - Fetch `/coins/list?include_platform=true` (cached) to map CoinGecko IDs → Solana SPL mint addresses (`platforms.solana`).
  - Fetch `/coins/markets` across Solana RWA categories (`xstocks-ecosystem`, `ondo-tokenized-assets`, `remora-markets-tokenized-rstocks`, `tokenized-stock`, `tokenized-exchange-traded-funds-etfs`, `tokenized-treasuries`, `tokenized-commodities`, `tokenized-gold`) with `sparkline=true&price_change_percentage=1h,24h,7d`.
  - Filter strictly to assets with a valid Solana mint, deduplicate, assign primary category (`stocks | etfs | treasuries | commodities`), and infer `issuer` + `underlying_ticker`.
  - Batch-enrich Solana mints via CoinGecko Onchain (GeckoTerminal) `/onchain/networks/solana/tokens/multi/{addresses}` to pull live `dex_liquidity_usd`, `dex_volume_24h`, `top_pool_address`, and `top_dex_name`.
  - Upsert all enriched records into `public.ravee_assets` in Supabase.
- Expose Hono HTTP endpoints:
  - `GET /health`
  - `GET /api/overview` (aggregated totals + per-category breakdown)
  - `GET /api/assets` (filter by category, search, sort)
  - `GET /api/assets/:id` (asset details + multi-issuer peers sharing `underlying_ticker`)
  - `GET /api/assets/:id/chart?days=7` (live CoinGecko `/coins/{id}/market_chart` or OHLC, cached in memory)
  - `POST /api/sync` (manual trigger for sync + scheduled interval loop)
- **Verification:** Run `pnpm install`, `pnpm typecheck`, run initial sync, and verify live Solana RWA rows in `ravee_assets` and working HTTP endpoints.

---

### Phase 2 — Basic Dark-Theme Consumer Web App (`apps/web`)
**Goal:** Build the core dark-theme Next.js consumer app backed by live Supabase + `apps/agents` data.

- Scaffold `apps/web` (Next.js 16, React 19, Tailwind v4, TanStack Query, Supabase client, Solana Wallet Adapter).
- Establish the modern dark fintech design system (layout shell, top nav: `Discover`, `Pulse`, `Portfolio`, Connect Wallet button).
- **Discover (`/`):**
  - Clean market overview bar (Total Solana RWA Market Cap, 24h Volume, On-Chain DEX Liquidity, Tracked Assets).
  - Category tabs (`All`, `Stocks`, `ETFs`, `Treasuries`, `Commodities`), search input, and sortable asset table with inline 7d SVG sparklines, issuer tags, and DEX liquidity.
- **Asset Detail (`/asset/[id]`):**
  - Interactive price chart (`24H`, `7D`, `30D`, `90D`).
  - Market & Solana on-chain metrics (Market Cap, 24h Vol, DEX Liquidity, Top Pool, Mint address copy/Solscan link).
  - **Multi-Issuer Comparison** card showing sibling Solana tokens tracking the same underlying asset (e.g., `SPYX` vs `SPYON` vs `IVVON`, `PAXG` vs `XAUT0`) with price delta & liquidity comparison.
  - Watchlist toggle (stored in `ravee_watchlists` when wallet connected).
- **Portfolio (`/portfolio`):**
  - Connect Phantom / Solflare via Solana Wallet Adapter + public Solana Mainnet RPC.
  - Fetch SPL token accounts, match against `ravee_assets` by `solana_mint`, and render RWA holdings, USD values, and category allocation breakdown.
- **Verification:** `pnpm --filter @ravee/web build` succeeds cleanly and all pages render live Solana RWA data.

---

### Phase 3 — Railway Monitoring Agents, Pulse & Ravee Copilot
**Goal:** Bring the autonomous OpenRouter/DeepSeek agents and interactive Copilot online.

- **Monitoring Agents (`apps/agents` scheduled workers using OpenRouter + DeepSeek):**
  - *RWA Market Brief & News Agent:* Pulls CoinGecko's Analyst+ `/news` and `/insights` endpoints alongside live `ravee_assets` market data to generate periodic plain-English market digests and *"Why did it move?"* briefs → inserts into `ravee_pulse_items` (`kind = 'brief' | 'news'`).
  - *Spread & Liquidity Watchdog:* Detects multi-issuer price spreads (e.g. `SPYX` vs `SPYON` > threshold) and notable 24h movers/liquidity shifts → inserts into `ravee_pulse_items` (`kind = 'spread' | 'alert'`).
- **Pulse Page (`/pulse`):**
  - Live feed of briefs and alerts powered by **Supabase Realtime** on `ravee_pulse_items`, with category/severity filters and links to affected assets.
- **Ravee Copilot (`POST /api/copilot` + Slide-Over Drawer):**
  - Grounded Q&A over live Solana RWA data (fetches relevant `ravee_assets` + multi-issuer peers as context for DeepSeek, returns structured answer + asset citations).
  - Triggerable from the top nav (`⌘K`) or directly from any asset/pulse item.

---

### Phase 4 — Deployment & End-to-End Verification
**Goal:** Ship live production URLs and verify everything end-to-end.

- Deploy `apps/agents` to **Railway** (set env vars, verify healthcheck & scheduled sync/agent loops).
- Deploy `apps/web` to **Vercel** (set env vars pointing to Railway & Supabase).
- Run end-to-end checks on production: live CoinGecko data, charts, multi-issuer views, wallet portfolio read, Realtime Pulse, and Copilot responses.

---

### Phase 5 — Later (Deferred for Now)
- **Real Solana Swaps:** Integrate Jupiter Swap API (`JUPITER_API_KEY`) directly into the Asset Detail trade panel and Copilot swap cards for one-click real execution.
- **Solana Prediction Markets:** Integrate Jupiter Prediction API (`api.jup.ag/prediction/v1`) and/or Kalshi-on-Solana (DFlow) to link relevant live prediction markets to each RWA asset (e.g., FOMC/CPI on Treasuries, earnings/targets on Stocks, Gold targets on `XAUT`) + add odds-vs-price alerts to the Monitoring Agents.
