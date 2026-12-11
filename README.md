# Solana Token DD Agent

**Grounded due diligence for any Solana token — every figure cited, every claim separated into proven vs unproven.**

Paste a Solana token address (or ticker) and the agent produces a due-diligence memo: liquidity depth, holder concentration, mint/freeze authorities read directly from the mint account, Token-2022 extension risks, price history, recent trades, category comparables, and a transparent 0–100 risk score. Each number carries a `[S#]` citation that resolves to its provider, endpoint, and retrieval timestamp. Data that cannot be retrieved is reported as an explicit gap — never estimated, never invented.

Three interfaces over one core:

| Interface | What it does |
|---|---|
| **CLI** | `dd <token>` prints the memo (markdown or JSON), optionally checks a wallet's exposure |
| **Web UI** | Paste an address → verdict card, price sparkline, holder-concentration bar, pools table, proven-vs-unproven columns |
| **MCP server** | `token_due_diligence` + `wallet_exposure` tools so other agents can call it |

Built for the **CoinGecko × Superteam “Long Tail” hackathon** (AI Agents track).

![Web UI — live run on a minutes-old token](screenshots/web-live-fresh-token.png)

## Run it (3 commands)

```bash
npm install
npm run build
npm run web        # → http://localhost:4173
```

Then open the page and click **Sample: sketchy token** (offline, recorded data) or paste any Solana token address for a live run.

CLI:

```bash
node dist/cli/dd.js DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
node dist/cli/dd.js BONK --wallet <your-public-wallet> --out bonk-memo.md
node dist/cli/dd.js --sample sketchy          # offline demo, no key, no network
```

MCP server (stdio):

```bash
npm run mcp
# client config: { "mcpServers": { "solana-dd": { "command": "node", "args": ["dist/mcp/server.js"] } } }
```

### Configuration

Copy `.env.example` to `.env` (or export the variables):

| Variable | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko demo/pro API key. **With a key, all market data comes from the CoinGecko API.** Without one, the agent falls back to the keyless GeckoTerminal public API — CoinGecko's onchain data service, whose data powers the CoinGecko `/onchain` endpoints — and labels every figure with that provenance. |
| `COINGECKO_API_PLAN` | `demo` (default) or `pro` |
| `SOLANA_RPC_URL` | Read-only Solana RPC. Default public endpoint works; public endpoints throttle `getTokenLargestAccounts`, so use your own for full holder cross-checks. |
| `PORT` | Web UI port (default 4173) |

Hackathon builders: claim the complimentary CoinGecko Analyst key via the Long Tail access form (deadline 12 Dec 2026, 23:59 UTC) and set `COINGECKO_API_KEY` + `COINGECKO_API_PLAN=pro` for the full endpoint set, including `top_holders` and category comparables.

## How CoinGecko API is used

CoinGecko onchain data is the product's market-data core. Every memo section is driven by it:

| Memo section | CoinGecko endpoint |
|---|---|
| Identity, price, FDV, market cap, total reserve, 24h volume, supply | `GET /onchain/networks/solana/tokens/{address}` |
| Holder count + distribution, GT trust score, honeypot flag, developer holding, socials, categories | `GET /onchain/networks/solana/tokens/{address}/info` |
| Pools & liquidity (reserve, volume, txns, age, DEX) | `GET /onchain/networks/solana/tokens/{address}/pools` |
| Price history chart (30d OHLCV) | `GET /onchain/networks/solana/tokens/{address}/ohlcv/day` |
| Recent trades & activity | `GET /onchain/networks/solana/tokens/{address}/trades` |
| Top holders (key mode) | `GET /onchain/networks/solana/tokens/{address}/top_holders` |
| Ticker → address resolution | `GET /onchain/search/pools?query=` |
| Category comparables | `GET /coins/{id}` → categories, then `GET /coins/markets?category=` |

Auth: `x-cg-demo-api-key` (demo, `api.coingecko.com`) or `x-cg-pro-api-key` (pro, `pro-api.coingecko.com`), selected by `COINGECKO_API_PLAN`. The keyless fallback maps 1:1 onto GeckoTerminal's public `/api/v2` equivalents (documented in `src/core/coingecko.ts`); the two surfaces serve the same onchain dataset, and the memo's Sources section always states which surface answered. Rate-limit (429) responses get one polite retry, then surface as a labeled data gap.

Data by [CoinGecko](https://www.coingecko.com) — attribution shown in the web UI header/footer and at the end of every memo.

## How Solana is used

Solana integration is not decorative — the checks that decide whether a token *can* rug you are read from Solana mainnet directly:

1. **Mint & freeze authority ground truth** — `getAccountInfo` (jsonParsed) on the mint account. Market-data APIs report these flags too; the agent trusts the chain and cites the RPC read.
2. **Token-2022 extension risks** — the same mint read parses extensions: transfer-fee (sell tax) basis points, permanent delegate, transfer hooks, frozen-by-default accounts. These are invisible to most price trackers and are classic rug vectors.
3. **Holder cross-check** — `getTokenLargestAccounts` lists the largest token accounts and their share of supply, cross-checking the API's holder distribution.
4. **Wallet exposure** — `getTokenAccountsByOwner` answers “does this public wallet hold the token, how much, what share of supply, worth what at the retrieved price?” Read-only; nothing is ever signed.
5. **Onchain market data** — all pools, trades, and OHLCV are Solana DEX data (network `solana`) via CoinGecko onchain endpoints.

## The risk score

Transparent and itemized — every point cites its evidence, and the memo prints the full breakdown. Inputs include: total liquidity depth, single-pool concentration, pool age, volume/liquidity churn, top-10 holder share, largest-account share, holder count, active mint/freeze authorities, Token-2022 fees/delegates/hooks, honeypot flag, GT score, developer holding, 30d drawdown, and missing public identity. Bands: 0–19 low · 20–39 moderate · 40–59 elevated · 60–79 high · 80+ extreme. A confidence rating (high/medium/low) reflects how many data sections actually answered.

## Architecture

```
                ┌─────────────┐   ┌─────────────┐   ┌─────────────┐
                │  CLI (dd)   │   │  Web UI     │   │ MCP server  │
                └──────┬──────┘   └──────┬──────┘   └──────┬──────┘
                       └────────────┬────┴────────────────┘
                                    ▼
                        core/analyze.ts  — orchestration, risk scoring,
                        proven-vs-unproven separation, data-gap handling
                          ┌─────────┴─────────┐
                          ▼                   ▼
                 core/coingecko.ts     core/solana.ts
                 CoinGecko API         Solana RPC (read-only)
                 (+ keyless mirror)    mint parse · largest accounts
                                       wallet exposure
                          │
                          ▼
                 core/memo.ts — markdown memo, [S#] citations
```

Design rules enforced by the code:

- **No figure without provenance.** Every value is wrapped in `Sourced<T>` (value + provider + endpoint + retrieval time) before it can reach a memo.
- **Failure is data.** Each section is fetched independently; a failed section becomes a labeled gap, never a guessed number.
- **The chain outranks the API** on authorities: RPC mint reads override API-reported flags.
- **Sample mode is honest.** `--sample` replays recorded real responses (2026-12-11) and stamps every citation as a sample.

## Screenshots

Live run on a minutes-old pump.fun token — EXTREME RISK 87/100 (top-10 holders 100% of supply, $0.02 token-level reserve, pool created minutes earlier):

![Live fresh token](screenshots/web-live-fresh-token.png)

Sample mode, established token (BONK — LOW RISK 12/100, 1,015,527 holders, authorities renounced):

![Sample BONK](screenshots/web-bonk.png)

Sample mode, sketchy token (Solana Queen — HIGH RISK 65/100, $40.75 liquidity, −97.1% in 24h):

![Sample sketchy](screenshots/web-sketchy.png)

A full example memo: [docs/example-memo-sketchy.md](docs/example-memo-sketchy.md). Demo video script: [docs/demo-script.md](docs/demo-script.md).

## Judging criteria mapping

| Criterion | How this project meets it |
|---|---|
| **Usefulness** | Answers the exact question a trader asks before buying an unknown Solana token: *can this rug me, how thin is the exit, who holds the supply?* Works for any token address or ticker, in seconds, from CLI, browser, or another agent. |
| **CoinGecko data at work** | Eight CoinGecko endpoints drive every memo section (table above); the data decides the verdict — liquidity, holders, GT score, trades, OHLCV, comparables. |
| **Execution** | Runs end to end from the README in 3 commands; keyless fallback + offline sample mode mean a judge can always run it. 5 automated tests (`npm test`) cover scoring, citations, memo rendering, and Token-2022 parsing. |
| **Solana integration** | Mint/freeze authorities and Token-2022 extensions read from Solana mainnet RPC; largest-account cross-check; read-only wallet exposure; all market data is Solana DEX onchain data. |
| **Design & demo** | Dark single-page UI with verdict card, sparkline, holder bar, source badges on every figure; 3-minute demo script in `docs/demo-script.md`. |

## Testing

```bash
npm test   # 5 tests: sample end-to-end, risk bands, citation resolution, memo, Token-2022 parsing
```

## Limitations (stated plainly)

- Honeypot status is reported as the API flags it (`unknown` stays unknown) — the agent does not execute a test sell.
- Public Solana RPCs throttle `getTokenLargestAccounts`; set `SOLANA_RPC_URL` to your own endpoint for that cross-check, or use a CoinGecko key (top_holders fallback).
- Category comparables need a CoinGecko key and a listed coin; unlisted tokens get an explicit gap.
- The risk score is a heuristic over sourced figures, not a guarantee. Read the memo, not just the number.

## License

MIT. Data by [CoinGecko](https://www.coingecko.com). Research tooling, not financial advice.
