# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary:** Solana DeFi users who want 24/7 access to tokenized US stocks, ETFs, treasuries, and gold in a single consumer web app, without jumping across separate trackers, DEXs, and lending protocols.
- **Secondary (evaluating audience):** Judges and early testers reviewing Ravee as a submission for the *Long Tail: CoinGecko API Hackathon on Solana* (Superteam Earn).

## Product Purpose

Ravee is a Solana-exclusive Real-World Assets (RWA) consumer platform that tracks, compares, and lets users act on tokenized US equities, ETFs, treasuries, and commodities in one place.

**Success means:** Proving the end-to-end Solana RWA consumer platform concept to hackathon judges and early testers with live CoinGecko and GeckoTerminal market data, clear multi-issuer visibility, and working on-chain workflows.

## Positioning

An all-in-one Solana RWA workflow in a single consumer app: discover Solana RWA tokens, compare competing issuers side by side, swap or schedule recurring buys (DCA) through Jupiter, explore or build weighted baskets, inspect Kamino Finance lending and borrowing markets, monitor live agent-generated Pulse updates and news, share Solana Blinks, and ask the Copilot (`⌘J`) questions backed by live data and inline swap cards.

## Operating Context

- **Environment:** Web application (`apps/web`) accessed on desktop and mobile browsers, backed by the `apps/agents` Hono API service and Supabase (database + Realtime).
- **Wallets & Execution:** Non-custodial Solana wallet connection via Phantom and Solflare against Solana Mainnet RPC, with execution routed through Jupiter (swaps and DCA) and Kamino Finance markets surfaced for RWA collateral.
- **Data Sources:** Live CoinGecko Pro API market data, charts, news, and insights paired with GeckoTerminal Solana DEX pool liquidity and volume.
- **Usage & Evaluation:** Used 24/7 for tracking and trading on-chain RWAs, and evaluated live via the deployed demo (`https://ravee-eta.vercel.app`).

## Capabilities and Constraints

- **Confirmed surfaces & workflows:**
  - Landing (`/`), Markets discovery (`/markets`), and Asset detail (`/asset/[id]`) with price charts, DEX pool liquidity, technical indicators, multi-issuer comparison, prediction markets, Jupiter swaps/DCA, and Solana Blinks (`/api/actions/...`).
  - Curated and custom weighted RWA Baskets (`/baskets`, `/baskets/[id]`).
  - Kamino Finance lending and borrowing markets for supported RWA collateral (`/leverage`).
  - Live agent-monitored Pulse feed (`/pulse`), News (`/news`), and custom price alerts.
  - Wallet-connected Portfolio (`/portfolio`) with SPL RWA balances, USD values, category allocation, and watchlists.
  - Slide-over Copilot drawer (`⌘J`) with live-data Q&A and inline swap cards.
- **Scope constraints:** Solana-exclusive RWA coverage (tokenized US stocks, ETFs, treasuries, commodities/gold).
- **Data constraint:** Every price, market cap, liquidity figure, issuer spread, and AI brief must come from live CoinGecko, GeckoTerminal, or on-chain Solana data — never fabricated.
- **Explicitly undecided:** Post-hackathon roadmap, monetization/fee model, formal regulatory/compliance copy requirements, and accessibility standard beyond baseline web accessibility.

## Brand Commitments

- **Product name:** Ravee (`Ravee · Solana Real-World Markets`).
- **Existing brand assets:** Custom mark in `apps/web/src/components/RaveeMark.tsx` and `apps/web/src/app/icon.svg`.
- **Live demo URL:** `https://ravee-eta.vercel.app`.

## Evidence on Hand

- **Live data & services:** CoinGecko Pro API + GeckoTerminal Solana DEX feeds, Supabase tables (`ravee_assets`, `ravee_pulse_items`, `ravee_watchlists`), Jupiter swap/DCA integration, Kamino Finance market data, and deployed demo at `https://ravee-eta.vercel.app`.
- **Project documentation:** Root `README.md` and `PLAN.md`.
- **Absences (do not fabricate):** No user testimonials, no press quotes, no customer case studies, and no invented user counts, AUM, volume milestones, or benchmark claims.

## Product Principles

1. **One-stop Solana RWA workflow:** Keep discovery, multi-issuer comparison, swaps/DCA, baskets, leverage, monitoring, and Copilot in one cohesive product instead of fragmenting the user across protocols.
2. **Live data only:** Ground every metric, spread, chart, alert, and Copilot response in real CoinGecko, GeckoTerminal, and Solana on-chain data.
3. **Consumer clarity for 24/7 markets:** Present tokenized stocks, ETFs, treasuries, and gold with straightforward terminology and scannable structure for Solana DeFi users.
4. **Transparent issuer comparison:** Show multiple Solana issuers of the same underlying asset side by side so users can weigh price differences and DEX liquidity before trading.
