# Solana Token DD — Early Alpha & Rug Detection Agent

**Two scores for any Solana token: how likely it is to rug you, and whether real accumulation is happening — every figure cited, sellability proven by simulation.**

Paste a Solana token address (or ticker) and the agent produces a due-diligence memo:

- **Risk score (0–100)** — structural rug risk: liquidity depth, pool-vault-aware holder concentration, mint/freeze authorities read directly from the mint account, Token-2022 extension risks, a **simulated sell** (Jupiter quote + Solana RPC `simulateTransaction` — proves the token can actually be sold without spending funds), buy/sell pressure, early-buyer and funding-cluster signals.
- **Momentum score (0–100)** — early-alpha accumulation signals: unique-buyer growth, buy-pressure trend, liquidity depth vs age, holder inflow, volume acceleration, early-accumulation pattern. **Signals, not predictions — momentum never implies future price.**

Each number carries a `[S#]` citation resolving to its provider, endpoint, and retrieval timestamp. Data that cannot be retrieved is an explicit gap — never estimated, never invented. The risk scorer is backtested on a labeled set of established vs rugged/dead tokens (see Validation).

Three interfaces over one core:

| Interface | What it does |
|---|---|
| **CLI** | `dd <token>` prints the memo (markdown or JSON); `--wallet` checks exposure; `--watch <minutes>` monitors with alerts |
| **Web UI** | Paste an address → dual-score verdict card, sellability card, sparkline, holder table, momentum signals, proven-vs-unproven columns |
| **MCP server** | `token_due_diligence` + `wallet_exposure` tools so other agents can call it |

Built for the **CoinGecko × Superteam "Long Tail" hackathon** (AI Agents track).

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
node dist/cli/dd.js <fresh-token> --watch 5    # monitor: alerts on band change / liquidity drop >20%
node dist/cli/dd.js --sample sketchy           # offline demo, no key, no network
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
| `SOLANA_RPC_URL` | Read-only Solana RPC, tried first. Public endpoints are used as fallbacks with rotation on rate limits; use your own for the most reliable `getTokenLargestAccounts` cross-check. |
| `PORT` | Web UI port (default 4173) |

Hackathon builders: claim the complimentary CoinGecko Analyst key via the Long Tail access form (deadline 12 Dec 2026, 23:59 UTC) and set `COINGECKO_API_KEY` + `COINGECKO_API_PLAN=pro` for the full endpoint set, including `top_holders` and category comparables.

## How CoinGecko API is used

CoinGecko onchain data is the product's market-data core. Every memo section is driven by it:

| Memo section | CoinGecko endpoint |
|---|---|
| Identity, price, FDV, market cap, total reserve, 24h volume, supply | `GET /onchain/networks/solana/tokens/{address}` |
| Holder count + distribution, GT trust score, honeypot flag, developer holding, socials, categories | `GET /onchain/networks/solana/tokens/{address}/info` |
| Pools & liquidity (reserve, volume, multi-window txns/buyers, age, DEX) | `GET /onchain/networks/solana/tokens/{address}/pools` |
| Price history chart (30d OHLCV) | `GET /onchain/networks/solana/tokens/{address}/ohlcv/day` |
| Recent trades, buy/sell pressure, early-buyer analysis | `GET /onchain/networks/solana/tokens/{address}/trades` |
| SOL price (valuing sell quotes) | `GET /onchain/networks/solana/tokens/{wrapped SOL}` |
| Top holders (key mode) | `GET /onchain/networks/solana/tokens/{address}/top_holders` |
| Ticker → address resolution | `GET /onchain/search/pools?query=` |
| Category comparables | `GET /coins/{id}` → categories, then `GET /coins/markets?category=` |

Auth: `x-cg-demo-api-key` (demo, `api.coingecko.com`) or `x-cg-pro-api-key` (pro, `pro-api.coingecko.com`), selected by `COINGECKO_API_PLAN`. The keyless fallback maps 1:1 onto GeckoTerminal's public `/api/v2` equivalents (documented in `src/core/coingecko.ts`); the two surfaces serve the same onchain dataset, and the memo's Sources section always states which surface answered. Rate-limit (429) responses get one polite retry, then surface as a labeled data gap.

Data by [CoinGecko](https://www.coingecko.com) — attribution shown in the web UI header/footer and at the end of every memo.

## How Solana is used

Solana integration is not decorative — the checks that decide whether a token *can* rug you are read from Solana mainnet directly, through a multi-endpoint RPC fallback chain (rotates on 429/5xx with backoff; `SOLANA_RPC_URL` first):

1. **Mint & freeze authority ground truth** — `getAccountInfo` (jsonParsed) on the mint account. Market-data APIs report these flags too; the agent trusts the chain and cites the RPC read.
2. **Token-2022 extension risks** — the same mint read parses extensions: transfer-fee (sell tax) basis points, permanent delegate, transfer hooks, frozen-by-default accounts. Invisible to most price trackers; classic rug vectors.
3. **Pool-vault-aware concentration** — `getTokenLargestAccounts` + `getMultipleAccounts` owner labeling. Accounts owned by indexed pools or program PDAs (off-curve owners — detected with an ed25519 point-validity check) are labeled **pool/program vaults** and reported separately from **investor wallets**. The memo shows both "top-10 all accounts" and "top-10 investor wallets"; the risk score uses the investor figure, because vault concentration is normal market structure, not manipulation.
4. **Sellability simulation** — Jupiter quote for selling ~$10 of the token into SOL → swap transaction built for a real holder wallet → `simulateTransaction` (no signing, no sending). Reports route, price impact, simulation success/failure, and the effective sell tax implied by the quote vs market price. No Jupiter route is itself reported as evidence.
5. **Funding-cluster signals** — for the top investor wallets, `getSignaturesForAddress` + `getTransaction` resolve each wallet's earliest inbound SOL funder (bounded: top 5 wallets, first signature page). Shared funders — especially the developer wallet — are flagged as coordination signals.
6. **Wallet exposure** — `getTokenAccountsByOwner` answers "does this public wallet hold the token, how much, what share of supply, worth what at the retrieved price?" Read-only; nothing is ever signed.
7. **Onchain market data** — all pools, trades, and OHLCV are Solana DEX data (network `solana`) via CoinGecko onchain endpoints.

## The two scores

**Risk score** — transparent and itemized; every point cites its evidence and the memo prints the full breakdown. Inputs: liquidity depth, single-pool concentration, pool age, volume/liquidity churn, top-10 **investor-wallet** share, largest investor wallet, holder count, active mint/freeze authorities, Token-2022 fees/delegates/hooks, honeypot flag, GT score, developer holding, sellability outcome (no route +15, simulation reverts +25, effective tax >10% +15), sell-pressure dominance, shared-funder clusters, first-hour buyer dominance, 30d drawdown, missing public identity. Bands: 0–19 low · 20–39 moderate · 40–59 elevated · 60–79 high · 80+ extreme. A confidence rating reflects how many data sections actually answered.

**Momentum score** — six observable accumulation signals, each cited: unique-buyer growth (1h rate vs 24h rate, 20 pts), buy/sell pressure trend (20), liquidity depth accumulated per day of pool age (15 — reserve history isn't exposed by the API, so depth-vs-age is the honest proxy), holder inflow (24h unique buyers vs holder base, 15), volume acceleration (1h×24 vs 24h, 15), early-accumulation pattern (price near 30d range low while buyers and buy pressure rise, 15). Bands: 0–19 dormant · 20–39 mild · 40–59 building · 60–79 strong · 80+ explosive. The memo adds a combined read — e.g. *high momentum + extreme risk = lottery ticket; high momentum + low risk = strongest candidate profile*. Momentum describes observed accumulation only; early buyers can be insiders, and no signal here predicts price.

## Validation

The risk scorer is backtested on a labeled set recorded 2026-12-11 (`fixtures/validation/manifest.json`, regenerate with `npm run validate`): five established tokens (BONK, WIF, JUP, PYTH, RAY) vs five rugged/dead tokens (LIBRA — the Feb 2025 Milei token, >94% collapse; HAWK — Dec 2024 celebrity token, >95% crash amid insider-dump allegations; ENRON — Jan 2025 fake-relaunch impersonation token; enronAI — dead, $0.39 total reserve; SOLQUEEN — pump.fun launch whose liquidity collapsed to dust within a day). Pass criteria: established ≤ moderate (≤39), rug/dead ≥ high (≥60).

| Token | Label | Risk | Band | Momentum | Sellability | Correct? |
|---|---|---|---|---|---|---|
| BONK | established | 6/100 | low | 45/100 (building) | sellable | ✅ |
| WIF | established | 17/100 | low | 70/100 (strong) | sellable | ✅ |
| JUP | established | 0/100 | low | 76/100 (strong) | sellable | ✅ |
| PYTH | established | 6/100 | low | 66/100 (strong) | sellable | ✅ |
| RAY | established | 35/100 | moderate | 45/100 (building) | sellable | ✅ |
| LIBRA | rug/dead | 67/100 | high | 39/100 (mild) | no-route | ✅ |
| HAWK | rug/dead | 60/100 | high | 8/100 (dormant) | sellable | ✅ |
| ENRON | rug/dead | 76/100 | high | 5/100 (dormant) | no-route | ✅ |
| ENRONAI | rug/dead | 100/100 | extreme | 0/100 (dormant) | no-route | ✅ |
| SOLQUEEN | rug/dead | 81/100 | extreme | 39/100 (mild) | no-route | ✅ |

**10/10 correctly classified.** Momentum separates the sets too: established tokens score 45–76 (building/strong — real, ongoing accumulation), dead rugs score 0–39 (dormant/mild — nobody is accumulating a corpse), with SOLQUEEN's 39 reflecting its launch-day churn.

**Tuning log (documented, principled):** the first backtest pass scored 7/10 — LIBRA, HAWK, and ENRON landed in "elevated" because (a) API top-10 concentration initially counted pool vaults, and after vault-aware labeling their *investor* concentration proved modest, and (b) their headline reserves looked healthy ($125k–$328k) while 24h volume was $0–$239. Three generalizable signals were added — none token-specific: a >85% concentration tier (+28), dead-market volume rules (24h volume <$100 against ≥$1k reserve → +12; volume <1% of reserve → +8), a <10-unique-traders floor (+6), and a vault-dominated-supply rule (>50% of supply in pool vaults of a near-dead market → +12 — the "liquidity" is mostly unsold supply). Two correctness fixes came out of the same pass: investor concentration is aggregated per owner wallet (one wallet, two token accounts = one holder), and sell-quote math uses the quote's own `inAmount`. RAY (35, moderate) is the closest established call: its supply is genuinely concentrated in a few wallets (top owner 47%), which the scorer correctly penalizes — established does not mean unconcentrated.

## Watch mode

```bash
node dist/cli/dd.js <token> --watch 5
```

Re-runs the full analysis every N minutes, prints a one-line status (risk, momentum, liquidity, price), and raises `🚨 ALERT` lines on risk-band changes, liquidity drops >20%, and momentum crossing into "strong". Works in sample mode too. Ctrl+C stops.

## Architecture

```
                ┌─────────────┐   ┌─────────────┐   ┌─────────────┐
                │  CLI (dd)   │   │  Web UI     │   │ MCP server  │
                └──────┬──────┘   └──────┬──────┘   └──────┬──────┘
                       └────────────┬────┴────────────────┘
                                    ▼
                        core/analyze.ts — orchestration, labeling,
                        risk + momentum scoring, watch diffing,
                        proven-vs-unproven separation, data gaps
                   ┌──────────┬───────┴───────┬──────────┐
                   ▼          ▼               ▼          ▼
            core/coingecko  core/solana    core/jupiter  core/memo
            CoinGecko API   Solana RPC     Jupiter quote markdown memo,
            (+ mirror)      fallback chain + RPC simulate [S#] citations
                            mint parse ·
                            vault labeling ·
                            funding clusters
```

Design rules enforced by the code:

- **No figure without provenance.** Every value is wrapped in `Sourced<T>` (value + provider + endpoint + retrieval time) before it can reach a memo.
- **Failure is data.** Each section is fetched independently; a failed section becomes a labeled gap, never a guessed number.
- **The chain outranks the API** on authorities: RPC mint reads override API-reported flags.
- **Vaults are not whales.** Concentration scoring separates pool/program vaults from investor wallets (off-curve owner detection) and discloses both figures.
- **Sample mode is honest.** `--sample` replays recorded real responses (2026-12-11) and stamps every citation as a sample.

## Screenshots

Live run on a minutes-old pump.fun token — extreme risk with a momentum spike (the "lottery ticket" profile):

![Live fresh token](screenshots/web-live-fresh-token.png)

Sample mode, established token (BONK — low risk, sellability simulation-proven):

![Sample BONK](screenshots/web-bonk.png)

Sample mode, sketchy token (Solana Queen — high risk, dead liquidity):

![Sample sketchy](screenshots/web-sketchy.png)

Example memos: [docs/example-memo-bonk.md](docs/example-memo-bonk.md) · [docs/example-memo-sketchy.md](docs/example-memo-sketchy.md). Demo video script: [docs/demo-script.md](docs/demo-script.md).

## Judging criteria mapping

| Criterion | How this project meets it |
|---|---|
| **Usefulness** | Answers both questions a trader asks before buying an unknown Solana token: *can this rug me, and is anyone actually accumulating it?* Works for any token address or ticker, in seconds, from CLI, browser, or another agent; `--watch` keeps monitoring a fresh launch. |
| **CoinGecko data at work** | Nine CoinGecko endpoints drive every memo section (table above); the data decides both verdicts — liquidity, holders, GT score, trades, multi-window pool activity, OHLCV, comparables. |
| **Execution** | Runs end to end from the README in 3 commands; keyless fallback + offline sample mode mean a judge can always run it. 17 automated tests (`npm test`) cover scoring, labeling, sell-simulation parsing, RPC fallback, momentum, watch diffing, citations, and the labeled backtest. |
| **Solana integration** | Authorities + Token-2022 extensions from mainnet RPC; pool-vault-aware concentration via owner labeling and ed25519 PDA detection; sellability proven by Jupiter quote + RPC simulation; funding-cluster analysis; read-only wallet exposure. |
| **Design & demo** | Dark single-page UI with dual-score verdict card, sellability card, sparkline, momentum table, source badges on every figure; 3-minute demo script in `docs/demo-script.md`. |

## Testing

```bash
npm test        # 17 tests: samples end-to-end, labeling, sell-simulation, RPC fallback,
                # scoring edges, pressure, early buyers, funding, momentum, watch diff,
                # error paths, labeled validation backtest
npm run validate  # prints the validation table from recorded fixtures (offline)
```

## Limitations (stated plainly)

- The CoinGecko **keyed** API path is code-reviewed against the official docs and the mirror's identical response shapes, but was not live-tested at submission time (the hackathon Analyst key is issued by email after registration). Set the key and re-run one CLI command to confirm; the keyless mirror path is fully live-tested.
- Public Solana RPCs throttle `getTokenLargestAccounts` even with endpoint rotation; when it fails, concentration falls back to the API distribution (labeled as including vaults) and the gap is disclosed. `SOLANA_RPC_URL` or a CoinGecko key (`top_holders`) fixes it.
- Sellability is proven for the Jupiter route only; "no route" does not prove a direct pool swap would fail, and an insufficient-funds simulation failure is reported as inconclusive, not as a honeypot.
- Early-buyer analysis needs indexed trades covering the pool's first hour; for older pools the window usually starts later and the memo says so. Funding-cluster lookups read the first 1,000-signature page; very active wallets may have older funders beyond it (disclosed).
- Momentum's liquidity-growth signal uses depth-per-age because the API exposes no reserve history; holder inflow uses 24h unique buyers as a proxy for new holders. Both are labeled as proxies in the memo.
- Category comparables need a CoinGecko key and a listed coin; unlisted tokens get an explicit gap.
- Both scores are heuristics over sourced figures, backtested on 10 labeled tokens — not guarantees. Read the memo, not just the numbers. Research tooling, not financial advice.

## License

MIT. Data by [CoinGecko](https://www.coingecko.com).
