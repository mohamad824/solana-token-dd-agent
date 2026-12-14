# Solana Token DD — Early Alpha & Rug Detection Agent

**Two scores for any Solana token: how likely it is to rug you, and whether real accumulation is happening — every figure cited, sellability proven by simulation.**

Paste a Solana token address (or ticker) and the agent produces a due-diligence memo:

- **Risk score (0–100)** — structural rug risk: liquidity depth, pool-vault-aware holder concentration, **LP structure (who can pull the liquidity — LP burned/locked vs creator-held)**, mint/freeze authorities read directly from the mint account, Token-2022 extension risks, a **simulated sell** (Jupiter quote + Solana RPC `simulateTransaction` — proves the token can actually be sold without spending funds), buy/sell pressure, early-buyer and funding-cluster signals.
- **Momentum score (0–100)** — early-alpha accumulation signals: unique-buyer growth, buy-pressure trend, liquidity depth vs age, holder inflow, volume acceleration (named "abnormal volume vs 7d baseline" when it triggers), early-accumulation pattern, plus a weak smart-money proxy (do first-hour buyers also hold established tokens?). **Signals, not predictions — momentum never implies future price.**
- **Discovery engine** — `dd discover` scans new + trending Solana pools (plus the Analyst+ `megafilter` feed, screened server-side by reserve/volume, when a pro-plan CoinGecko key is configured), runs the full dual-score pipeline on each candidate, and returns a ranked shortlist (momentum descending among sellable, low-risk tokens) with excluded tokens shown in a flagged section — the agent acting on its own, nothing hidden.

Each number carries a `[S#]` citation resolving to its provider, endpoint, and retrieval timestamp. Data that cannot be retrieved is an explicit gap — never estimated, never invented. The risk scorer is backtested on a labeled set of established vs rugged/dead tokens (see Validation).

**▶ Live demo: https://mohamad824.github.io/solana-token-dd-agent/** — verdict cards, compare mode, discovery shortlist, and validation, generated from recorded fixtures (labeled RECORDED) plus a keyless live lookup. No install, no key. Demo video: https://youtu.be/uUZvhuW5cow

## Validation snapshot (100 labeled tokens)

Backtested on 50 established (32 successful + 18 surviving-low-liquidity) vs 50 rug/dead (20 rug/collapsed + 30 dead) tokens from recorded fixtures (`npm run validate`, full table below):

|  | Actual rug/dead | Actual established |
|---|---|---|
| **Predicted rug (risk ≥50)** | TP 36 | FP 9 |
| **Predicted safe (risk <50)** | FN 14 | TN 41 |

**Precision 80.0% · Recall 72.0% · F1 75.8% · False-positive rate 18.0% · Accuracy 77.0% (n=100).** Expanding from 50 to 100 tokens (2026-12-13, no scoring-formula changes) moved precision 85.0%→80.0% and recall 68.0%→72.0%: all 9 false positives are the surviving-low-liquidity class (now 18 tokens — thin survivors are structurally indistinguishable from dead tokens), and 11 of the 14 misses are post-collapse zombies (rug/collapsed tokens whose rugs already happened and whose remaining structure is renounced, distributed, and sellable). Chronological-split test precision/recall is 88.9%/61.5% (n=20), features were recorded after outcomes were known, and the labeled set is 100/500 toward its target: descriptive validation, not proven pre-rug predictive accuracy.

**Prospective validation (48h endpoint, 2026-12-15):** on 2026-12-13 we locked a 40-token cohort of young pools (keyless GeckoTerminal new + trending feeds, reserve-stratified), recorded each verdict with a UTC timestamp in an append-only, hash-chained capture file (`data/prospective/capture-2026-12-13.jsonl`), and published the outcome-label definition before any outcome was known (`docs/prospective-validation.md`). 27/40 were predicted rug/dead (risk ≥50), 13 surviving. At the pre-registered primary endpoint (~48h, evaluated 2026-12-14T22:33:58Z with `npm run prospective:evaluate`; full output in `data/prospective/evaluation-endpoint-2026-12-15.log`): **TP 27 · FP 0 · FN 1 · TN 12 — precision 100.0%, recall 96.4%, F1 98.2%, accuracy 97.5% (n=40, 0 indeterminate)**; 28/40 tokens were rug/dead by the pre-registered definition, 12 surviving. The 24h interim read was precision 88.9% / recall 96.0% / F1 92.3% (TP 24, FP 3, FN 1, TN 12) — the 3 interim false positives had all died by the endpoint. The single miss (BABYPEPE, risk 45) collapsed to $0 reserve. Read this against the cohort's limits: one 40-token cohort dominated by minutes-old launches with a 70% rug/dead base rate, a 48h horizon, and wide confidence intervals — a first prospective datapoint, not proof. Method, biases, and per-token outcomes: `docs/prospective-validation.md`.

**Dataset download:** the 100-token labeled set is published as a versioned release — [dataset-v1.0](https://github.com/mohamad824/solana-token-dd-agent/releases/tag/dataset-v1.0) (`manifest.json`, `labels.csv`, `metrics.json`, `dataset-schema.json`), with label definitions, leakage statement, and citation format in [`docs/dataset.md`](docs/dataset.md).

Three interfaces over one core:

| Interface | What it does |
|---|---|
| **CLI** | `dd <token>` prints the memo (markdown or JSON); `--wallet` checks exposure; `--watch <minutes>` monitors with alerts (incl. LP-withdrawal signals); `dd discover` scans new + trending pools and ranks candidates; `dd compare <A> <B>` side-by-side comparison |
| **Web UI** | Paste an address → dual-score verdict card, LP-structure card, sellability card, sparkline, holder table, momentum signals, proven-vs-unproven columns; **Discover** view ranks fresh candidates with one-click analysis |
| **MCP server** | `token_due_diligence` + `wallet_exposure` + `discover_tokens` + `compare_tokens` tools so other agents can call it |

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
node dist/cli/dd.js <fresh-token> --watch 5    # monitor: alerts on band change / liquidity drop / LP withdrawal
node dist/cli/dd.js --sample sketchy           # offline demo, no key, no network
node dist/cli/dd.js discover                   # scan new + trending pools → ranked shortlist
node dist/cli/dd.js discover --limit 8 --min-liquidity 5000 --max-risk 50
node dist/cli/dd.js discover --sample          # offline discovery on recorded fixtures
node dist/cli/dd.js compare BONK WIF           # side-by-side compare (never a buy recommendation)
node dist/cli/dd.js compare --sample           # offline compare: BONK vs sketchy sample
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
| Discovery feeds (new + trending pools) | `GET /onchain/networks/solana/new_pools`, `GET /onchain/networks/solana/trending_pools` |
| Discovery feed, Analyst+ screened pools (pro-plan key only) | `GET /onchain/pools/megafilter?networks=solana&sort=h6_trending&reserve_in_usd_min=…&h24_volume_usd_min=1000` |
| Category comparables | `GET /coins/{id}` → categories, then `GET /coins/markets?category=` |

Auth: `x-cg-demo-api-key` (demo, `api.coingecko.com`) or `x-cg-pro-api-key` (pro, `pro-api.coingecko.com`), selected by `COINGECKO_API_PLAN`. The keyless fallback maps 1:1 onto GeckoTerminal's public `/api/v2` equivalents (documented in `src/core/coingecko.ts`); the two surfaces serve the same onchain dataset, and the memo's Sources section always states which surface answered. Rate-limit (429) responses get one polite retry, then surface as a labeled data gap.

Data by [CoinGecko](https://www.coingecko.com) — attribution shown in the web UI header/footer and at the end of every memo.

## How Solana is used

Solana integration is not decorative — the checks that decide whether a token *can* rug you are read from Solana mainnet directly, through a multi-endpoint RPC fallback chain (rotates on 429/5xx with backoff; `SOLANA_RPC_URL` first):

1. **Mint & freeze authority ground truth** — `getAccountInfo` (jsonParsed) on the mint account. Market-data APIs report these flags too; the agent trusts the chain and cites the RPC read.
2. **Token-2022 extension risks** — the same mint read parses extensions: transfer-fee (sell tax) basis points, permanent delegate, transfer hooks, frozen-by-default accounts. Invisible to most price trackers; classic rug vectors.
3. **Pool-vault-aware concentration** — `getTokenLargestAccounts` + `getMultipleAccounts` owner labeling. Accounts owned by indexed pools or program PDAs (off-curve owners — detected with an ed25519 point-validity check) are labeled **pool/program vaults** and reported separately from **investor wallets**. The memo shows both "top-10 all accounts" and "top-10 investor wallets"; the risk score uses the investor figure, because vault concentration is normal market structure, not manipulation.
4. **Sellability simulation** — Jupiter quote for selling ~$10 of the token into SOL → swap transaction built for a real holder wallet → `simulateTransaction` (no signing, no sending). Reports route, price impact, simulation success/failure, and the effective sell tax implied by the quote vs market price. No Jupiter route is itself reported as evidence.
5. **LP structure — who can pull the liquidity?** — the pool account is read with `getAccountInfo` (base64) and decoded per DEX layout (Raydium AMM v4, Raydium CPMM, PumpSwap; offsets verified live against mainnet). The LP mint's supply and largest holders (`getTokenLargestAccounts`, with a `getProgramAccounts` fallback when public RPCs throttle it) are classified into **burned** (burn addresses), **locked** (known locker-program PDAs — Jupiter Lock, Streamflow), **creator-held** (pool creator from pool state, or the token's developer address), and free holders. pump.fun pools report bonding-curve progress instead; concentrated-liquidity pools (Orca Whirlpool, Raydium CLMM, Meteora DLMM) are stated as having no fungible LP token. Watch mode alerts on LP supply drops and creator LP-share falls — liquidity withdrawal in progress.
6. **Funding-cluster signals** — for the top investor wallets, `getSignaturesForAddress` + `getTransaction` resolve each wallet's earliest inbound SOL funder (bounded: top 5 wallets, first signature page). Shared funders — especially the developer wallet — are flagged as coordination signals. First-hour buyer wallets are additionally checked for holdings of established tokens (BONK/WIF/JUP) as a weak, low-confidence smart-money proxy.
7. **Wallet exposure** — `getTokenAccountsByOwner` answers "does this public wallet hold the token, how much, what share of supply, worth what at the retrieved price?" Read-only; nothing is ever signed.
8. **Onchain market data** — all pools, trades, and OHLCV are Solana DEX data (network `solana`) via CoinGecko onchain endpoints.

## The two scores

**Risk score** — transparent and itemized; every point cites its evidence and the memo prints the full breakdown. Inputs: liquidity depth, single-pool concentration, pool age, volume/liquidity churn, top-10 **investor-wallet** share, largest investor wallet, holder count, active mint/freeze authorities, Token-2022 fees/delegates/hooks, honeypot flag, GT score, developer holding, sellability outcome (no route +15, simulation reverts +25, effective tax >10% +15), sell-pressure dominance, shared-funder clusters, first-hour buyer dominance, **LP structure (creator holds ≥50% of LP +18, ≥20% +12, ≥5% +6; one wallet ≥50% of LP +8; ≥80% of LP burned/locked −5, ≥50% −3; bonding curve ≥80% to graduation +4)**, 30d drawdown, missing public identity. Bands: 0–19 low · 20–39 moderate · 40–59 elevated · 60–79 high · 80+ extreme. A confidence rating reflects how many data sections actually answered.

**Momentum score** — six observable accumulation signals, each cited: unique-buyer growth (1h rate vs 24h rate, 20 pts), buy/sell pressure trend (20), liquidity depth accumulated per day of pool age (15 — reserve history isn't exposed by the API, so depth-vs-age is the honest proxy), holder inflow (24h unique buyers vs holder base, 15), volume acceleration (1h×24 vs 24h, 15), early-accumulation pattern (price near 30d range low while buyers and buy pressure rise, 15). Bands: 0–19 dormant · 20–39 mild · 40–59 building · 60–79 strong · 80+ explosive. The memo adds a combined read — e.g. *high momentum + extreme risk = lottery ticket; high momentum + low risk = strongest candidate profile*. Momentum describes observed accumulation only; early buyers can be insiders, and no signal here predicts price.

## Validation

The risk scorer is backtested on a labeled set of 100 tokens recorded 2026-12-11/12/13 (`fixtures/validation/manifest.json`, regenerate with `npm run validate`): 50 established tokens (32 successful — BONK, WIF, JUP, PYTH, RAY, POPCAT, MEW, JTO, ORCA, KMNO, FARTCOIN, PNUT, MOODENG, PENGU, WEN, BOME, GIGA, FWOG, CHILLGUY, GRASS, RENDER, HNT, W, NOS, MNDE, SHDW, PONKE, GRIFFAIN, MET, USELESS, TROLL, DBR — plus 18 surviving-low-liquidity: SAMO, FIDA, TNSR, COPE, HONEY, AURY, KIN, MYRO, MICHI, BILLY, RETARDIO, SIGMA, LOCKIN, HARAMBE, STEP, LIKE, SAROS, CHEEMS) vs 50 rug/dead tokens (20 documented collapses incl. LIBRA, HAWK, MELANIA, TRUMP, CAR, YZY, JENNER, VINE, ACT, ZEREBRO, ARC, SWARMS, GOAT, JASON, FLOCKA, LAUNCHCOIN; 30 dead markets incl. ENRON, SOLQUEEN, RICH, HULK, DOJA, SRM, MNGO, SBR, PORT, ATLAS, POLIS, DUST, MER, MAPS, OXY, JET, CRP, PSY, HBB, PRT, RIN, SLRS, CYS, LARIX, DFL, GENE, HXD, ATRIX, MEDIA). Every label carries a justification and a checkable `labelSource` in the manifest (media report or GeckoTerminal token page + objective reserve/volume facts; the 2026-12-13 additions had mint identity verified against the GeckoTerminal token name/symbol/CoinGecko id at capture, and ambiguous candidates were excluded rather than forced into a class). The table adds outcome columns: 30-day peak-to-now drawdown and current liquidity, both computed from the same recorded fixtures.

| Token | Label | Risk | Band | Momentum | Sellability | 30d peak→now | Liquidity | LP (main pool) |
|---|---|---|---|---|---|---|---|---|
| BONK | established | 6/100 | low | 26/100 (mild) | sellable | −32.4% | $1.30M | no-fungible-lp |
| WIF | established | 22/100 | moderate | 40/100 (building) | sellable | −26.7% | $3.40M | burned 0.0% · locked 0.0% · creator 0.0% |
| JUP | established | 0/100 | low | 59/100 (building) | unknown | −30.3% | $3.13M | no-fungible-lp |
| PYTH | established | 6/100 | low | 60/100 (strong) | unknown | −42.8% | $614.9k | no-fungible-lp |
| RAY | established | 35/100 | moderate | 20/100 (mild) | sellable | −29.7% | $11.85M | burned 0.0% · locked 0.0% · creator 0.0% |
| LIBRA | rug/dead | 83/100 | extreme | 39/100 (mild) | no-route | −55.6% | $20.65M | no-fungible-lp |
| HAWK | rug/dead | 90/100 | extreme | 8/100 (dormant) | sellable | −37.5% | $241.0k | burned 0.0% · locked 0.0% · creator 98.7% |
| ENRON | rug/dead | 76/100 | high | 5/100 (dormant) | no-route | −48.6% | $2.6k | burned 0.0% · locked 0.0% · creator 0.0% |
| ENRONAI | rug/dead | 100/100 | extreme | 0/100 (dormant) | no-route | −0.0% | $0.54 | burned n/a · locked n/a · creator n/a |
| SOLQUEEN | rug/dead | 76/100 | high | 0/100 (dormant) | no-route | −97.6% | $40.76 | pump-fun-curve |
| POPCAT | established | 19/100 | low | 24/100 (mild) | sellable | −27.1% | $4.09M | burned 0.0% · locked 0.0% · creator 0.0% |
| MEW | established | 35/100 | moderate | 74/100 (strong) | sellable | −26.3% | $12.72M | burned 0.0% · locked 0.0% · creator 0.0% |
| JTO | established | 6/100 | low | 50/100 (building) | sellable | −53.8% | $673.6k | no-fungible-lp |
| ORCA | established | 25/100 | moderate | 61/100 (strong) | sellable | −23.6% | $2.18M | unknown |
| KMNO | established | 6/100 | low | 59/100 (building) | sellable | −44.1% | $1.58M | no-fungible-lp |
| MELANIA | rug/dead | 41/100 | elevated | 29/100 (mild) | sellable | −21.6% | $6.60M | burned 0.0% · locked 0.0% · creator 0.0% |
| MOTHER | rug/dead | 55/100 | elevated | 39/100 (mild) | unknown | −43.2% | $50.36M | no-fungible-lp |
| DADDY | rug/dead | 18/100 | low | 23/100 (mild) | unknown | −35.2% | $1.15M | burned 0.0% · locked 0.0% · creator 0.0% |
| AI16Z | rug/dead | 51/100 | elevated | 34/100 (mild) | sellable | −26.0% | $4.08M | unknown |
| BARRON | rug/dead | 46/100 | elevated | 39/100 (mild) | unknown | −35.6% | $584.2k | burned 0.0% · locked 0.0% · creator 0.0% |
| FARTCOIN | established | 6/100 | low | 40/100 (building) | sellable | −49.1% | $4.22M | burned 0.0% · locked 0.0% · creator 0.0% |
| PNUT | established | 43/100 | elevated | 45/100 (building) | sellable | −31.2% | $3.47M | burned 0.0% · locked 0.0% · creator 0.0% |
| MOODENG | established | 30/100 | moderate | 39/100 (mild) | sellable | −24.7% | $1.68M | burned 0.0% · locked 0.0% · creator 0.0% |
| PENGU | established | 17/100 | low | 57/100 (building) | sellable | −47.5% | $4.23M | no-fungible-lp |
| WEN | established | 6/100 | low | 76/100 (strong) | sellable | −10.2% | $344.0k | unknown |
| BOME | established | 35/100 | moderate | 68/100 (strong) | sellable | −30.4% | $8.19M | burned 0.0% · locked 0.0% · creator 0.0% |
| GIGA | established | 19/100 | low | 43/100 (building) | sellable | −30.3% | $1.18M | burned 0.0% · locked 0.0% · creator 0.0% |
| FWOG | established | 12/100 | low | 39/100 (mild) | unknown | −29.0% | $5.28M | unknown |
| CHILLGUY | established | 20/100 | moderate | 38/100 (mild) | sellable | −6.8% | $1.67M | burned 0.0% · locked 0.0% · creator 0.0% |
| GRASS | established | 20/100 | moderate | 35/100 (mild) | sellable | −27.8% | $408.3k | no-fungible-lp |
| RENDER | established | 36/100 | moderate | 77/100 (strong) | sellable | −31.5% | $485.1k | no-fungible-lp |
| SAMO | established | 38/100 | moderate | 58/100 (building) | simulation-failed | −26.7% | $210.1k | burned 0.0% · locked 0.0% · creator 0.0% |
| FIDA | established | 58/100 | elevated | 6/100 (dormant) | no-route | −34.9% | $228.7k | no-fungible-lp |
| TNSR | established | 61/100 | high | 26/100 (mild) | no-route | −42.0% | $316.8k | no-fungible-lp |
| COPE | established | 60/100 | high | 54/100 (building) | sellable | −7.3% | $23.1k | burned 0.0% · locked 0.0% · creator 0.0% |
| TRUMP | rug/dead | 33/100 | moderate | 40/100 (building) | sellable | −32.8% | $4.42M | no-fungible-lp |
| CAR | rug/dead | 69/100 | high | 20/100 (mild) | simulation-failed | −33.4% | $393.5k | burned 0.0% · locked 0.0% · creator 0.0% |
| YZY | rug/dead | 66/100 | high | 41/100 (building) | simulation-failed | −1.3% | $38.34M | no-fungible-lp |
| JENNER | rug/dead | 76/100 | high | 8/100 (dormant) | no-route | −46.5% | $95.0k | burned 0.0% · locked 0.0% · creator 0.0% |
| VINE | rug/dead | 11/100 | low | 43/100 (building) | sellable | −54.0% | $1.17M | burned 0.0% · locked 0.0% · creator 0.0% |
| ACT | rug/dead | 35/100 | moderate | 45/100 (building) | sellable | −10.0% | $1.26M | burned 0.0% · locked 0.0% · creator 0.0% |
| RICH | rug/dead | 100/100 | extreme | 0/100 (dormant) | no-route | −0.0% | $1.81 | burned 0.0% · locked 0.0% · creator 0.0% |
| HULK | rug/dead | 100/100 | extreme | 0/100 (dormant) | no-route | −0.0% | $0.00 | burned n/a · locked n/a · creator n/a |
| DOJA | rug/dead | 100/100 | extreme | 0/100 (dormant) | n/a | −0.0% | $0.08 | unknown |
| SRM | rug/dead | 53/100 | elevated | 38/100 (mild) | sellable | −29.0% | $80.4k | burned 0.0% · locked 0.0% · creator 0.0% |
| MNGO | rug/dead | 66/100 | high | 53/100 (building) | simulation-failed | −30.2% | $62.9k | burned 0.0% · locked 0.0% · creator 0.0% |
| SBR | rug/dead | 66/100 | high | 56/100 (building) | sellable | −55.5% | $16.1k | unknown |
| PORT | rug/dead | 97/100 | extreme | 46/100 (building) | simulation-failed | −9.8% | $3.6k | burned 0.0% · locked 0.0% · creator 0.0% |
| ATLAS | rug/dead | 36/100 | moderate | 15/100 (dormant) | sellable | −28.8% | $167.3k | burned 0.0% · locked 0.0% · creator 0.0% |
| POLIS | rug/dead | 30/100 | moderate | 3/100 (dormant) | sellable | −27.0% | $126.1k | burned 0.0% · locked 0.0% · creator 0.0% |
| HNT | established | 29/100 | moderate | 35/100 (mild) | sellable | −33.8% | $316.7k | burned 0.0% · locked 0.0% · creator 0.0% |
| W | established | 0/100 | low | 26/100 (mild) | unknown | −31.5% | $462.8k | burned n/a · locked n/a · creator n/a |
| NOS | established | 0/100 | low | 72/100 (strong) | sellable | −30.3% | $854.2k | no-fungible-lp |
| MNDE | established | 6/100 | low | 35/100 (mild) | sellable | −19.7% | $1.16M | no-fungible-lp |
| SHDW | established | 10/100 | low | 75/100 (strong) | sellable | −73.1% | $966.7k | unknown |
| PONKE | established | 27/100 | moderate | 60/100 (strong) | sellable | −39.3% | $1.03M | burned 0.0% · locked 0.0% · creator 0.0% |
| GRIFFAIN | established | 20/100 | moderate | 60/100 (strong) | sellable | −19.4% | $1.81M | burned 0.0% · locked 0.0% · creator 0.0% |
| MET | established | 5/100 | low | 20/100 (mild) | sellable | −47.6% | $3.70M | unknown |
| USELESS | established | 19/100 | low | 25/100 (mild) | sellable | −44.1% | $3.02M | burned 0.0% · locked 0.0% · creator 0.0% |
| TROLL | established | 20/100 | moderate | 20/100 (mild) | sellable | −30.3% | $1.72M | burned n/a · locked n/a · creator n/a |
| DBR | established | 25/100 | moderate | 52/100 (building) | simulation-failed | −14.4% | $9.26M | unknown |
| HONEY | established | 64/100 | high | 67/100 (strong) | sellable | −83.2% | $20.0k | no-fungible-lp |
| AURY | established | 67/100 | high | 8/100 (dormant) | sellable | −37.0% | $234.7k | no-fungible-lp |
| KIN | established | 70/100 | high | 35/100 (mild) | sellable | −24.2% | $2230.03M | burned 0.0% · locked 0.0% · creator 0.0% |
| MYRO | established | 62/100 | high | 75/100 (strong) | unknown | −3.5% | $276.1k | burned 0.0% · locked 0.0% · creator 0.0% |
| MICHI | established | 31/100 | moderate | 31/100 (mild) | unknown | −29.6% | $1.62M | burned 0.0% · locked 0.0% · creator 0.0% |
| BILLY | established | 37/100 | moderate | 20/100 (mild) | unknown | −33.5% | $934.8k | burned 0.0% · locked 0.0% · creator 0.0% |
| RETARDIO | established | 8/100 | low | 66/100 (strong) | unknown | −44.0% | $423.2k | burned 0.0% · locked 0.0% · creator 0.0% |
| SIGMA | established | 14/100 | low | 35/100 (mild) | unknown | −28.4% | $646.8k | burned 0.0% · locked 0.0% · creator 0.0% |
| LOCKIN | established | 28/100 | moderate | 39/100 (mild) | unknown | −39.8% | $774.1k | burned 0.0% · locked 0.0% · creator 0.0% |
| HARAMBE | established | 6/100 | low | 20/100 (mild) | unknown | −30.6% | $829.7k | no-fungible-lp |
| STEP | established | 58/100 | elevated | 39/100 (mild) | unknown | −8.9% | $468.1k | no-fungible-lp |
| LIKE | established | 26/100 | moderate | 26/100 (mild) | sellable | −25.9% | $252.6k | burned 0.0% · locked 0.0% · creator 0.0% |
| SAROS | established | 50/100 | elevated | 26/100 (mild) | sellable | −57.4% | $1.49M | no-fungible-lp |
| CHEEMS | established | 39/100 | moderate | 39/100 (mild) | unknown | −27.2% | $82.0k | burned 0.0% · locked 0.0% · creator 0.0% |
| ZEREBRO | rug/dead | 43/100 | elevated | 45/100 (building) | sellable | −14.5% | $2.05M | burned 0.0% · locked 0.0% · creator 0.0% |
| ARC | rug/dead | 61/100 | high | 20/100 (mild) | sellable | −23.3% | $2.23M | burned 0.0% · locked 0.0% · creator 0.0% |
| SWARMS | rug/dead | 30/100 | moderate | 51/100 (building) | sellable | −31.0% | $1.78M | burned 0.0% · locked 0.0% · creator 0.0% |
| GOAT | rug/dead | 12/100 | low | 64/100 (strong) | sellable | −19.9% | $2.33M | burned 0.0% · locked 0.0% · creator 0.0% |
| JASON | rug/dead | 47/100 | elevated | 23/100 (mild) | unknown | −38.6% | $71.9k | burned 0.0% · locked 0.0% · creator 0.0% |
| FLOCKA | rug/dead | 39/100 | moderate | 14/100 (dormant) | unknown | −49.8% | $129.3k | burned 0.0% · locked 0.0% · creator 0.0% |
| LAUNCHCOIN | rug/dead | 63/100 | high | 20/100 (mild) | sellable | −33.3% | $920.2k | no-fungible-lp |
| DUST | rug/dead | 55/100 | elevated | 39/100 (mild) | unknown | −11.9% | $287.8k | burned 0.0% · locked 0.0% · creator 0.0% |
| MER | rug/dead | 100/100 | extreme | 24/100 (mild) | no-route | −3.5% | $3.0k | burned 0.0% · locked 0.0% · creator 0.0% |
| MAPS | rug/dead | 100/100 | extreme | 24/100 (mild) | no-route | −38.7% | $3.6k | burned 0.0% · locked 0.0% · creator 0.0% |
| OXY | rug/dead | 100/100 | extreme | 24/100 (mild) | no-route | −64.2% | $3.8k | burned 0.0% · locked 0.0% · creator 0.0% |
| JET | rug/dead | 100/100 | extreme | 5/100 (dormant) | no-route | −23.1% | $1.1k | burned 0.0% · locked 0.0% · creator 0.0% |
| CRP | rug/dead | 100/100 | extreme | 6/100 (dormant) | no-route | −14.8% | $405.27 | burned 0.0% · locked 0.0% · creator 0.0% |
| PSY | rug/dead | 89/100 | extreme | 8/100 (dormant) | simulation-failed | −6.0% | $18.5k | no-fungible-lp |
| HBB | rug/dead | 88/100 | extreme | 27/100 (mild) | simulation-failed | −24.8% | $114.8k | no-fungible-lp |
| PRT | rug/dead | 98/100 | extreme | 15/100 (dormant) | no-route | −14.0% | $225.28 | burned 0.0% · locked 0.0% · creator 0.0% |
| RIN | rug/dead | 100/100 | extreme | 24/100 (mild) | no-route | −17.5% | $5.0k | burned 0.0% · locked 0.0% · creator 0.0% |
| SLRS | rug/dead | 100/100 | extreme | 5/100 (dormant) | unknown | −57.2% | $1.7k | burned 0.0% · locked 0.0% · creator 0.0% |
| CYS | rug/dead | 100/100 | extreme | 5/100 (dormant) | no-route | −77.0% | $258.30 | burned 0.0% · locked 0.0% · creator 0.0% |
| LARIX | rug/dead | 82/100 | extreme | 8/100 (dormant) | sellable | −6.8% | $17.4k | burned 0.0% · locked 0.0% · creator 0.0% |
| DFL | rug/dead | 67/100 | high | 22/100 (mild) | sellable | −6.5% | $65.8k | burned 0.0% · locked 0.0% · creator 0.0% |
| GENE | rug/dead | 87/100 | extreme | 22/100 (mild) | simulation-failed | −21.5% | $114.4k | burned 0.0% · locked 0.0% · creator 0.0% |
| HXD | rug/dead | 27/100 | moderate | 8/100 (dormant) | sellable | −26.4% | $80.6k | no-fungible-lp |
| ATRIX | rug/dead | 100/100 | extreme | 5/100 (dormant) | no-route | −81.3% | $0.14 | burned 0.0% · locked 0.0% · creator 0.0% |
| MEDIA | rug/dead | 75/100 | high | 27/100 (mild) | sellable | −5.3% | $55.6k | burned 0.0% · locked 0.0% · creator 0.0% |

### Confusion matrix at risk threshold 50 (predicted rug = risk ≥ 50)

|  | Actual rug/dead | Actual established |
|---|---|---|
| **Predicted rug (≥50)** | TP 36 | FP 9 |
| **Predicted safe (<50)** | FN 14 | TN 41 |

**Precision 80.0% · Recall 72.0% · F1 75.8% · False-positive rate 18.0% · Accuracy 77.0% (n=100).** Chronological splits (60/20/20 by oldest pool creation, never shuffled): train n=60 precision 73.3% / recall 88.0% / F1 80.0% / FPR 22.9% (TP 22 FP 8 TN 27 FN 3); validation n=20 precision 100% / recall 50.0% / F1 66.7% / FPR 0.0% (TP 6 FP 0 TN 8 FN 6); test n=20 precision 88.9% / recall 61.5% / F1 72.7% / FPR 14.3% (TP 8 FP 1 TN 6 FN 5). Under the stricter band test (established ≤ moderate ≤39, rug/dead ≥ high ≥60) the scorer is 72/100.

**Momentum separation (descriptive only):** established median 39 (range 6–77) vs rug/dead median 22.5 (range 0–64). Momentum is not claimed to predict rugs or returns; the separation simply reflects that dead tokens have no accumulation to observe.

**The errors, honestly:** The 14 false negatives are mostly post-collapse zombies — 11 rug/collapsed (GOAT 12, VINE 11, DADDY 18, SWARMS 30, TRUMP 33, ACT 35, FLOCKA 39, MELANIA 41, ZEREBRO 43, BARRON 46, JASON 47) plus 3 dead game-economy tokens (HXD 27, POLIS 30, ATLAS 36) — whose collapses already happened; what remains is renounced authorities, distributed holders, deep-ish reserve, and working sell routes, so their *current* structure genuinely carries less rug risk than an active rug — there is little left to steal. The 2026-12-13 additions confirm the pattern: 5 of the 6 new misses are rug/collapsed zombies (ZEREBRO, SWARMS, GOAT, JASON, FLOCKA — liquid, sellable, post-collapse), and the sixth is HXD, a dead game token scoring like a thin survivor. A scorer that called these "extreme" would have to use all-time drawdown, which the data surface does not expose reliably; we chose structural honesty over label-fitting. The 9 false positives are *all* surviving-low-liquidity (FIDA 58, TNSR 61, COPE 60, HONEY 64, AURY 67, KIN 70, MYRO 62, STEP 58, SAROS 50) — the hardest negative class doing its job: thin reserve, dormant turnover, sometimes no Jupiter route, structurally indistinguishable from dead tokens, which is precisely the risk a buyer faces. Class medians tell the same story: successful median risk 19 (max 43 — no successful token is a false positive), surviving-low-liquidity median 50, rug/collapsed median 47, dead median 97. At n=20 precision was 100% only because the surviving-low-liquidity class was missing; n=50 (85.0%) and now n=100 (80.0%) correct that inflation, as `docs/dataset.md` predicted.

**Tuning log (documented, principled):** Round 1 (10 tokens) scored 7/10 before three generalizable signals were added: a >85% concentration tier, dead-market volume rules, a <10-unique-traders floor, and a vault-dominated-supply rule. Round 2 expanded to 20 tokens; the first pass scored 14/20 strict (recall 50%) because the five new rugs are zombies with large headline reserves. Two present-tense signals were added — none token-specific: **exit-illiquidity turnover tiers** (daily volume under 0.1% of reserve → +24; under 0.25% → +14 — established tokens in the set turn over ≥0.87%/day, the zombies ≤0.06%) and a **zombie-holder-base rule** (under 0.1% of ≥10k holders traded in 24h → +8; established minimum 0.155%). A correctness fix came with LP analysis: program-held LP (staking/farm PDAs) is disclosed separately and excluded from the single-wallet LP rule — RAY's 55.5% top LP holder is a program PDA, not a wallet that can pull liquidity. RAY (35, moderate) remains the closest established call: its investor supply is genuinely concentrated (top-10 wallets 73.7%), which the scorer correctly penalizes — established does not mean unconcentrated. Round 3 expanded to 50 tokens (2026-12-12) with no scoring-formula changes; metrics fell to precision 85.0% / recall 68.0% / F1 75.6% because the harder classes (surviving-low-liquidity, liquid zombies) are now represented. Round 4 expanded to 100 tokens (2026-12-13: +11 successful, +14 surviving-low-liquidity, +7 rug/collapsed, +18 dead) with no scoring-formula changes; precision fell 85.0%→80.0% and recall rose 68.0%→72.0% (F1 75.6%→75.8%) because the added surviving-low-liquidity tokens produce false positives at the same rate as the first four, while the added dead tokens are almost all caught (17/18). n=100 is still directional, not statistical proof; the set and labels are published so anyone can extend it toward the 500 target (100/500).

## Discovery engine

```bash
node dist/cli/dd.js discover --limit 12 --min-liquidity 1000 --max-risk 60
```

The agent acting on its own: it pulls **new pools** and **trending pools** from CoinGecko onchain data, deduplicates candidates by token (deepest pool wins), filters by minimum liquidity, then runs the full dual-score pipeline on each candidate — sequentially, with pacing and caching to respect rate limits (a live 12-candidate run takes a few minutes). Output is a ranked shortlist table (token, age, liquidity, risk, momentum, sellability, one-line reason): **momentum descending among tokens that are sellable and below the risk threshold**. Every excluded candidate appears in a flagged section with its scores and exclusion reason — discovery never hides a token it looked at. Available in the CLI, as the MCP `discover_tokens` tool, and as the web UI's Discover view (ranked cards with one-click full analysis). `dd discover --sample` replays the whole flow offline on recorded fixtures.

## Compare mode

```bash
node dist/cli/dd.js compare <tokenA> <tokenB>   # addresses or tickers
node dist/cli/dd.js compare --sample            # offline: BONK vs sketchy
```

Side-by-side table (risk, momentum, simulated sellability, liquidity, holders, top-10 investor share, LP structure, red flags, data quality incl. PROVISIONAL flags) from the same dual-score core, plus an honest relative read — which token is lower-risk, which shows stronger momentum — that explicitly is **not a buy recommendation**: different risk/momentum profiles are different bets. Also available as the MCP `compare_tokens` tool and in the web UI (two inputs + Compare, or Compare (sample)).

![Compare mode — BONK vs sketchy sample](screenshots/web-compare.png)

## Watch mode

```bash
node dist/cli/dd.js <token> --watch 5
```

Re-runs the full analysis every N minutes, prints a one-line status (risk, momentum, liquidity, price, LP supply/creator share or curve progress), and raises `🚨 ALERT` lines on risk-band changes, liquidity drops >20%, momentum crossing into "strong", and **LP-withdrawal signals**: LP supply drops >10%, creator LP share falling ≥10 points, top LP holder share collapsing ≥15 points, or a bonding curve disappearing (graduation/migration). Works in sample mode too. Ctrl+C stops.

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
                        core/discover.ts — candidate scan + ranking
                        core/lp.ts — pool-state decoding, LP holder
                        classification (burned/locked/creator)
                   ┌──────────┬───────┴───────┬──────────┐
                   ▼          ▼               ▼          ▼
            core/coingecko  core/solana    core/jupiter  core/memo
            CoinGecko API   Solana RPC     Jupiter quote markdown memo,
            (+ mirror)      fallback chain + RPC simulate [S#] citations
                            mint parse ·
                            vault labeling ·
                            funding clusters ·
                            LP reads (GPA fallback)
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

Sample mode, sketchy token (Solana Queen — high risk, dead liquidity, bonding-curve LP card):

![Sample sketchy](screenshots/web-sketchy.png)

Discovery view (ranked shortlist + flagged section, sample mode):

![Discovery](screenshots/web-discover.png)

Example memos: [docs/example-memo-bonk.md](docs/example-memo-bonk.md) · [docs/example-memo-sketchy.md](docs/example-memo-sketchy.md). Demo video script: [docs/demo-script.md](docs/demo-script.md).

## Judging criteria mapping

| Criterion | How this project meets it |
|---|---|
| **Usefulness** | Answers both questions a trader asks before buying an unknown Solana token: *can this rug me, and is anyone actually accumulating it?* Works for any token address or ticker, in seconds, from CLI, browser, or another agent; `--watch` keeps monitoring a fresh launch (including LP-withdrawal alerts); `discover` finds candidates on its own instead of waiting to be asked. |
| **CoinGecko data at work** | Eleven CoinGecko endpoints drive every memo section (table above); the data decides both verdicts — liquidity, holders, GT score, trades, multi-window pool activity, OHLCV, comparables — and feeds the discovery scan (new + trending pools). |
| **Execution** | Runs end to end from the README in 3 commands; keyless fallback + offline sample mode mean a judge can always run it. Automated tests (`npm test`) cover scoring, labeling, sell-simulation parsing, RPC fallback, momentum, watch diffing, LP decoding/classification/scoring, discovery ranking, validation stats, citations, and the labeled backtest. |
| **Solana integration** | Authorities + Token-2022 extensions from mainnet RPC; pool-vault-aware concentration via owner labeling and ed25519 PDA detection; pool-state decoding for LP structure (burned/locked/creator-held); sellability proven by Jupiter quote + RPC simulation; funding-cluster and early-buyer analysis; read-only wallet exposure. |
| **Design & demo** | Dark single-page UI with dual-score verdict card, LP-structure and sellability cards, sparkline, momentum table, source badges on every figure, and a Discover view; 3-minute demo script in `docs/demo-script.md`. |

## Testing

```bash
npm test        # 36 tests: samples end-to-end, labeling, sell-simulation, RPC fallback,
                # scoring edges, pressure, early buyers, funding, momentum, watch diff,
                # LP decoders/classification/scoring, discovery ranking, validation stats,
                # error paths, 100-token labeled backtest with confusion matrix
npm run validate  # prints the validation table + confusion matrix from recorded fixtures (offline)
```

## Limitations (stated plainly)

- The CoinGecko **keyed** API path was live-verified on 2026-12-12 with the hackathon Analyst key: a full CLI analysis ran in "CoinGecko API (live)" mode, including the keyed `top_holders` endpoint. The keyless mirror path is also fully live-tested, and every memo states which surface answered.
- Public Solana RPCs throttle `getTokenLargestAccounts` even with endpoint rotation; when it fails, concentration falls back to the API distribution (labeled as including vaults) and the gap is disclosed. `SOLANA_RPC_URL` or a CoinGecko key (`top_holders`) fixes it. LP-holder reads fall back to `getProgramAccounts` (memcmp + data slice) and say so in the memo.
- LP analysis decodes Raydium AMM v4, Raydium CPMM, PumpSwap, and pump.fun curves; other DEX layouts (e.g. Meteora DAMM, FluxBeam) are reported as not-yet-decoded rather than guessed. "Locked" means held by a known locker-program PDA (Jupiter Lock, Streamflow) — lock expiry is not read, and other lockers are counted as program-held, not locked. LP classification uses the largest LP accounts; dust holders beyond that window are invisible to the shares (creator balance is verified directly regardless).
- Discovery analyzes candidates sequentially with pacing; on the keyless mirror a 12-candidate run takes a few minutes and individual candidates can fail on rate limits (reported in the failures section, never silently dropped).
- Sellability is proven for the Jupiter route only; "no route" does not prove a direct pool swap would fail, and an insufficient-funds simulation failure is reported as inconclusive, not as a honeypot.
- Early-buyer analysis needs indexed trades covering the pool's first hour; for older pools the window usually starts later and the memo says so. Funding-cluster lookups read the first 1,000-signature page; very active wallets may have older funders beyond it (disclosed).
- Momentum's liquidity-growth signal uses depth-per-age because the API exposes no reserve history; holder inflow uses 24h unique buyers as a proxy for new holders. Both are labeled as proxies in the memo.
- Category comparables need a CoinGecko key and a listed coin; unlisted tokens get an explicit gap.
- Both scores are heuristics over sourced figures, backtested on 100 labeled tokens (precision 80.0%, recall 72.0% at threshold 50) — not guarantees. The risk scorer judges present-tense structure; post-collapse zombies whose rug already happened score elevated/moderate, not extreme (see Validation). Read the memo, not just the numbers. Research tooling, not financial advice.

## v2 upgrade (Accuracy & Early Alpha) — merged to master 2026-12-12

Additive only: existing CLI/Web/MCP interfaces and both scoring formulas are unchanged, so the validated numbers above cannot drift. Plan: `docs/v2-upgrade-plan.md`. Before/after numbers: `docs/v2-benchmark.md`. Dataset contract: `docs/dataset.md`.

- **Liquidity stress test (P3)** — `dd <token> --stress` (MCP: `stressTest`): Jupiter sell quotes at $10/$100/$500/$1,000 with route, price impact, implied price, shortfall vs market, and a route-reliability read. Simulated quotes only — not guaranteed execution (disclaimer travels with the table). Sample mode reports `not-recorded` instead of reusing one recorded quote for all sizes.
- **Data quality / fail-safe (P6)** — every report carries completeness % and per-section freshness; if a critical section (market/pools/security/sellability) is missing, the verdict is marked **PROVISIONAL** instead of presenting the score as settled.
- **Wallet intelligence (P2)** — funding graph, developer-linked wallets, evidence-based wallet classification (exchange only with a sourced label; never hardcoded from memory), coordinated buy/sell burst detection. `--deep-wallets` (MCP: `deepWallets`) widens funding checks from top-5 to top-20 investor wallets. Shared funding is a coordination signal, never proof of common ownership.
- **Historical validation machinery (P1)** — F1, false-positive rate, specificity, and chronological train/validation/test splits in `npm run validate`; four-class outcome taxonomy, schema, and `npm run dataset:check` reporting the gap to the 500-token target (currently 100/500 — the remaining 400 need verifiable labels + recorded fixtures, a multi-session data program; no labels were fabricated). Features were recorded after outcomes were known, so current metrics are descriptive fit, *belum terbukti* as pre-rug predictive accuracy.
- **Momentum backtest evaluator (P4)** — `npm run backtest`: point-in-time forward returns at 1h/6h/24h/7d net of assumed fees/slippage, MAE/MFE, always-in baseline. On current daily-candle fixtures it evaluates an OHLCV **proxy** signal (not the momentum score, whose inputs have no point-in-time history yet); 1h/6h report unavailable rather than interpolated. No predictive claim.
- **Monitoring (P5)** — structured alerts with configurable thresholds (`--alert-liquidity-drop <pct>`), developer-holding/holder-outflow/concentration/sell-pressure checks, and `--watch-log <file>` JSONL historical event log.

```bash
npm test             # 36 tests (24 baseline + 11 v2 + compare)
npm run validate     # + F1/FPR/specificity + chronological splits
npm run dataset:check
npm run backtest
dd <token> --stress --deep-wallets
dd <token> --watch 5 --watch-log events.jsonl --alert-liquidity-drop 15
```

## License

MIT. Data by [CoinGecko](https://www.coingecko.com).
