# Superteam Earn — Long Tail submission package (paste-ready)

Listing: https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/
Track: AI Agents
Submit before: 2026-12-16 06:59 WIB (2026-12-15 23:59 UTC)

---

## Project title
Solana Token DD Agent — Early Alpha & Rug Detection

## One-liner / tagline
An AI agent that tells you whether a Solana token can rug you — with every figure sourced, sellability proven by simulation, and early-accumulation signals scored separately from risk.

## Links
- Demo video (2:47): https://youtu.be/uUZvhuW5cow
- GitHub repo (public): https://github.com/mohamad824/solana-token-dd-agent
- Live demo: run locally from the README (`npm install && npm run build && npm run web` → http://localhost:4173); offline sample mode works with no keys (`node dist/cli/dd.js --sample sketchy`)

## Description (paste into the submission form)

Every day, thousands of new Solana tokens launch — and a large share rug within hours. Traders decide in minutes, usually from a price chart and a gut feeling. The Solana Token DD Agent answers the three questions that actually matter before buying an unknown token: can this rug me, how thin is the exit, and who holds the supply?

The agent combines CoinGecko onchain data with direct Solana RPC verification and produces a fully sourced due-diligence memo. Every figure carries a citation (provider, endpoint, retrieval time), and the verdict separates proven facts from unproven claims — with data gaps stated openly instead of guessed.

Three engines over one core:
1. Token Discovery — scans new and trending pools, dual-scores the candidates, and ranks a shortlist by momentum among tokens that are low-risk and proven sellable. High-risk tokens are shown in a flagged section, never hidden.
2. Rug Detection — mint/freeze authorities and Token-2022 extension risks (transfer fees, permanent delegate, transfer hooks) read from the mint account; pool-vault-aware holder concentration (LP vaults and custodians separated from investor wallets); LP structure analysis (burned / locked / creator-held share, bonding-curve progress); sniper and funding-cluster signals; buy/sell pressure; and a Jupiter sellability simulation that proves a token can actually be sold — quote plus simulated transaction, nothing signed or sent.
3. Early Alpha Signals — a momentum score built only from observable accumulation signals (unique-buyer growth, buy/sell pressure trend, liquidity growth, holder inflow, abnormal volume vs 7-day baseline), presented beside the risk score with combined reads such as "high momentum + extreme risk = lottery ticket." Signals, not predictions.

Interfaces: CLI, web UI (dual-score verdict card, price sparkline, holder-concentration bar, source badges, CoinGecko attribution), and an MCP server (`token_due_diligence`, `wallet_exposure`, `discover_tokens`) so other AI agents can call it as a tool. A `--watch` mode re-runs analysis on an interval and alerts on risk-band changes, liquidity drops, and LP withdrawals.

Validated on 100 labeled tokens (32 successful, 18 surviving-low-liquidity, 20 rug/collapsed, 30 dead) with a published confusion matrix: 80.0% precision, 72.0% recall, 75.8% F1 at the risk threshold of 50. Every false positive is a surviving-low-liquidity token — structurally indistinguishable from a dead one — and no successful token is flagged. The dataset is released as dataset-v1.0 (manifest, labels, metrics, schema) for independent reproduction: https://github.com/mohamad824/solana-token-dd-agent/releases/tag/dataset-v1.0 Retrospective leakage is stated openly: historical features were recorded after outcomes were known, so these metrics are descriptive, not yet proven pre-rug predictive accuracy. That is exactly what the prospective cohort tests.

Prospective validation: on 13 Dec 2026 the agent's verdicts on 40 young tokens were locked into a hash-chained, append-only capture before outcomes were known, with label definitions fixed in advance. At the 48-hour endpoint (15 Dec) the confusion matrix was TP 27 / FP 0 / FN 1 / TN 12 — precision 100.0%, recall 96.4%, F1 98.2% (24-hour interim: precision 88.9%, recall 96.0%, F1 92.3%). One cohort, 70% rug/dead base rate, minutes-old-launch feed bias — a first prospective datapoint, not proof; method and biases are documented in docs/prospective-validation.md. 36 automated tests pass; sample mode runs fully offline on recorded fixtures.

## How CoinGecko API is used
CoinGecko onchain data is the agent's market-data core: token identity and market figures, pools and liquidity, 30-day OHLCV, recent trades (buy/sell pressure, sniper windows, volume baselines), holder distribution, and new/trending pool discovery. With an API key set (`COINGECKO_API_KEY`, demo/pro auto-selected) the agent calls the CoinGecko API `/onchain/...` endpoints, including `top_holders` and classic-API category comparables. Without a key it falls back to the keyless GeckoTerminal public mirror of the same CoinGecko onchain dataset, and every figure is labeled with the source that served it. CoinGecko attribution appears in the web UI header/footer, the demo video, and this submission.

## How Solana is used
Solana RPC is the verification layer: the agent parses the mint account directly (mint/freeze authorities, Token-2022 extensions), reads largest token accounts and classifies them (pool vault vs investor wallet vs custodian), decodes pool state per DEX for LP structure (Raydium AMM v4/CPMM, PumpSwap, pump.fun bonding curves), checks wallet exposure read-only via `getTokenAccountsByOwner`, traces funding sources of top wallets from transaction history, and proves sellability with `simulateTransaction` on a Jupiter-built swap transaction. The agent never signs or sends transactions.

## Built during the hackathon
Built from scratch during the Long Tail hackathon window (started 2026-12-11). Registered for CoinGecko Analyst API access via the hackathon form on 2026-12-11. All code is in the public repo; no real API keys are committed (`.env.example` provided).

## Screenshots (in repo)
- screenshots/web-discover.png — Discovery Engine ranked shortlist
- screenshots/web-live-fresh-token.png — live run on a minutes-old token (EXTREME risk)
- screenshots/web-bonk.png — BONK contrast (LOW risk, sellable)
- screenshots/web-sketchy.png — sample-mode sketchy token

## Known limitations (stated in README)
- The keyed CoinGecko API path was live-verified on 2026-12-12 with the hackathon Analyst key (full analysis in "CoinGecko API (live)" mode, including `top_holders`).
- Public Solana RPCs throttle `getTokenLargestAccounts`; the agent rotates endpoints and falls back to API distribution data, disclosing the gap in the memo.
- The 100-token retrospective backtest is directional, not a statistical guarantee (features recorded after outcomes); the scorer is present-tense structural. The 40-token prospective cohort is a single 48h read with a 70% rug/dead base rate.
- Momentum is an accumulation signal, not a price prediction.
