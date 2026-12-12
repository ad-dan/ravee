# Ravee

Ravee is a web app for tracking and trading tokenized real-world assets on Solana, built for the Long Tail: CoinGecko API Hackathon on Solana.

Live demo: https://ravee-eta.vercel.app

It brings tokenized US stocks, ETFs, treasuries, and commodities into one place using live CoinGecko market data and Solana DEX liquidity from GeckoTerminal.

![Ravee home page](docs/screenshots/home.png)

## Features

### Markets and issuer comparison
Browse Solana RWA tokens by category, price, volume, and DEX liquidity, alongside live market news and top movers.

![Ravee markets overview](docs/screenshots/markets.png)

Each asset page includes price charts, technical indicators, on-chain pool depth, and related prediction markets. When multiple issuers tokenize the same underlying asset (like Backed, Backpack, and Ondo versions of NVDA or SPY), Ravee lists them side by side so you can compare prices and liquidity before trading.

![Ravee asset detail page](docs/screenshots/asset-detail.png)

### Swaps, recurring buys, and Blinks
Swap directly into Solana RWAs or schedule recurring buys (DCA) through Jupiter from any asset page. You can also share assets and baskets as Solana Blinks.

### Baskets and leverage
Browse curated RWA baskets or build your own weighted mix of tokens. The Leverage page shows Kamino Finance lending and borrowing markets for supported RWA collateral.

![Ravee baskets page](docs/screenshots/baskets.png)

### News, pulse, and alerts
Background agents monitor issuer price spreads, liquidity changes, and RWA news, posting short updates to the live feed. You can also create custom price alerts.

### Portfolio
Connect Phantom or Solflare to see your Solana RWA balances, USD values, category breakdown, watchlists, and active positions.

### Copilot
Press `⌘J` to open the Copilot drawer and ask about live prices, spreads, liquidity, or news. Answers pull from current market data and can include inline swap cards.

## How the CoinGecko API is used

All market data in Ravee comes from the CoinGecko Pro API. The agents server calls it on a schedule (every 5 minutes by default), stores the result in Supabase, and serves it to the web app.

- `/coins/markets` pulls prices, market caps, volume, 7-day sparklines, and 1h/24h/7d changes for CoinGecko's RWA categories: tokenized stocks, xStocks, Ondo assets, ETFs, treasuries, commodities, and gold.
- `/coins/list?include_platform=true` maps each coin to its Solana mint address. Ravee drops any asset without one, so every token in the app is one you can hold in a Solana wallet.
- `/onchain/networks/solana/tokens/multi/{addresses}` (GeckoTerminal) adds DEX liquidity, 24h DEX volume, and the top pool for each mint. Ravee uses this to rank issuers and warn about thin pools.
- `/coins/{id}/market_chart` powers the price charts and the technical indicators (RSI, moving averages, volatility) on each asset page.
- `/news` feeds the News page, the Pulse agents, and the context Copilot uses to answer questions.

## How Solana is used

Every asset in Ravee is an SPL token on Solana mainnet, and Ravee never holds user funds. The server builds transactions, and the user signs them in their own wallet.

- Wallets connect through Solana Wallet Adapter (Phantom, Solflare). Ravee reads balances with `getParsedTokenAccountsByOwner` across both the Token and Token-2022 programs, since many tokenized stocks use Token-2022.
- Swaps go through the Jupiter Swap API. Jupiter returns a serialized `VersionedTransaction`, the wallet signs it, and Ravee submits it. Basket buys bundle one swap per asset and ask the wallet to sign them all at once.
- Recurring buys use Jupiter's Recurring API, and prediction market orders use Jupiter's Prediction API. Both follow the same build, sign, and submit flow.
- The Leverage page reads Kamino Finance lending markets and the user's positions for RWA collateral.
- Assets and baskets can be shared as Solana Actions (Blinks), so someone can buy straight from a link on X or any Blink-aware wallet.

## Stack

Ravee is a `pnpm` monorepo:

- `apps/web`: Next.js, React, Tailwind CSS, TanStack Query, and Solana Wallet Adapter.
- `apps/agents`: Hono API server that syncs CoinGecko Pro and GeckoTerminal data, runs monitoring agents via OpenRouter and DeepSeek, and handles Jupiter, Kamino, and Copilot requests.
- `packages/shared`: Shared TypeScript types and asset helpers.

Supabase stores synced asset snapshots, pulse feed items, watchlists, and alerts.

## Run locally

Install dependencies:

```bash
pnpm install
```

Copy the example environment files and add your keys (CoinGecko Pro API, Supabase, OpenRouter, and an optional Jupiter API key):

```bash
cp apps/agents/.env.example apps/agents/.env
cp apps/web/.env.example apps/web/.env.local
```

Run the API server and web app in separate terminals:

```bash
pnpm dev:agents
pnpm dev:web
```

The web app runs at `http://localhost:3000` and connects to the API server at `http://localhost:4000`.
