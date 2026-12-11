# Token Due-Diligence Memo — Solana Queen (SOLQUEEN)

- **Token:** `EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump` (Solana)
- **Generated:** 2026-12-11T13:01:11.077Z
- **Data mode:** SAMPLE fixtures (recorded responses — not live)
- **Verdict:** **EXTREME RISK** — risk score **81/100**, confidence high
- **Momentum:** **0/100 (DORMANT)** — accumulation signals only, not a price prediction
- **Combined read:** Avoid profile: weak demand signals and high structural risk. There is no accumulation story to offset the rug surface.

> Every figure below carries a [S#] citation. The Sources section at the end maps each citation to its provider, endpoint, and retrieval time. Figures that could not be retrieved are listed under Data gaps — they are never estimated. Momentum signals describe observed accumulation; they do not imply future price.

## Verdict

Red flags:
- 🚩 Extremely thin liquidity — total reserve $40.76 across 1 pool(s)
- 🚩 No Jupiter sell route — the main Solana aggregator cannot route a sale of this token into SOL

Risk score breakdown (points add up to the score; each line cites its evidence):

- **+30** Extremely thin liquidity — total reserve $40.76 across 1 pool(s)
- **+10** Top pool is under 24 hours old — created 2026-12-11T10:14:52Z
- **+8** 24h volume is >3× total liquidity — volume $1.2k vs reserve $40.76 — churn/wash pattern possible
- **+5** Below-average GT trust score — GT score 42.9/100
- **+3** Not GT-verified — token info is unverified
- **+15** No Jupiter sell route — the main Solana aggregator cannot route a sale of this token into SOL
- **+6** First-hour buyers dominate analyzed buy volume — 100.0% of buy volume came from wallets that first bought within the pool's first hour
- **+4** No website or socials listed — token info carries no public links

## Key figures

| Figure | Value | Source |
|---|---|---|
| Price | $0.000000046818 | [S1] |
| Market cap | n/a | [S1] |
| FDV | $93.64 | [S1] |
| Total liquidity (reserve) | $40.75 | [S1] |
| 24h volume | $1.2k | [S1] |
| Total supply | 2,000,000,000 | [S1] |
| Holders | n/a | [S2] |
| Top-10 holder share (API, all accounts) | n/a | [S2] |
| Top-10 investor-wallet share (excl. vaults) | 0.0% | [S103] |
| Vault share among largest accounts | 100.0% | [S103] |
| Sellability (simulated) | no-route | [S201] |
| Bonding-curve progress | 0.0% | [S119] |
| Momentum score | 0/100 (dormant) | see Momentum section |
| GT trust score | 42.9/100 | [S2] |

## Liquidity & pools

| Pool | DEX | Reserve | 24h volume | 24h Δ | Buys/Sells 24h | Created |
|---|---|---|---|---|---|---|
| SOLQUEEN / SOL | pump-fun | $40.76 | $1.2k | -97.1% | 68/66 | 2026-12-11 |

Pool data: [S3]. Pool addresses: `4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8`

## Holders & concentration

- Holder count: **n/a** [S2]
- Top 10: **n/a** · 11–20: n/a · 21–40: n/a · rest: n/a [S2]
- Distribution last updated: 2026-12-11T11:08:52Z [S2]

Largest token accounts, labeled by owner (Solana RPC [S103]): top-10 all accounts **100.0%** · top-10 investor wallets **0.0%** · labeled vaults **100.0%**. Concentration on a pool vault is normal market structure, not manipulation; concentration in investor wallets is the rug-relevant figure, and the risk score uses it.

| Account | Kind | Balance | % of supply | Owner |
|---|---|---|---|---|
| `ChsFd8SVnnRV5UxRne3GUoek6sMWKtKCwbWnzXUTYya2` | pool-vault | 1,077,393,800.98 | 53.87% | `4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8` |
| `Hd7BhMQWVCdbQEkamgVc918TJoxWikHhNgeZ9rEUxiB6` | program-vault | 922,606,199.02 | 46.13% | `BwWK17cbHxwWBKZkUYvzxLcNQ1YVyaFezduWbtm2de6s` |
| `5ydRU4APx18CXZrGEpzta6iDwhrr6YHEFjFpZY2w8CCg` | investor | 0 | 0.00% | `fH6L7ZNFeCDrJjPf39u2Qwp8CWac1b4h9hGYJR6jQAY` |

## LP structure — who can pull the liquidity?

**Pool `4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8`** (pump-fun, main pool — drives scoring) [S119]
- Bonding curve progress: **0.0%** · complete: no [S119]
- bonding curve at 0.0% of graduation (0.00 SOL raised on-curve); no LP token exists yet — liquidity cannot be pulled by an LP holder, but the curve can still be dumped into

_LP analysis covers the top pool(s) by reserve. Burned = LP held by burn addresses; locked = LP held by known locker-program PDAs (Jupiter Lock, Streamflow); other program-held LP is counted in the top-holder figure but not as locked._

## Sellability (simulated sale)

- **Status:** 🚩 NO SELL ROUTE via Jupiter [S201]
- Simulated sale size: ~213,592,428.03 tokens (≈$10.00 at the retrieved price; sized at ~$10 or half the simulated seller's balance, whichever is smaller) [S201]
- Jupiter returned no sell route for this token. That proves there is no functioning sell path through the main Solana aggregator right now; it does not by itself prove a honeypot (a direct pool swap might still work).
- Method: Jupiter quote → swap transaction built for the simulated seller → Solana RPC `simulateTransaction`. Nothing was signed or sent.

## Security & authorities

- Mint authority: ✅ renounced / none [S101]
- Freeze authority: ✅ renounced / none [S101]
- Token program: token-2022 [S101]
- Honeypot flag: unknown [S2]
- GT score details: pool 43 · transaction 0 · creation 0 · info 20 · holders 63 [S2]
- Developer address: `D6aQMpj2VWWikmxPyAyGFdX7xmrBrz4EfSVdJ5JimXpQ` (holds 0.00%) [S2]

## Price history (30d)

- Period: 2026-12-11 → 2026-12-11 (1 daily candles) [S4]
- High $0.000001983561 · Low $0.000000031844 · Last close $0.000000046818 · Change over period 0.0% [S4]

## Recent activity & buy/sell pressure

- Most recent trade: 2026-12-11T10:15:52Z (sell, $2.35) — tx `3NjxNfhWTLcAuayQPGEmmSRM76nfFS4oZVTdA72Bi33fieTRFtxBADWX7i7ZGKZSqtZgUG5q236auo2EbrsLNeq3` [S5]
- Analyzed window: last 50 indexed trades (2026-12-11T10:15:25Z → 2026-12-11T10:15:52Z) [S5]
- Buys 25 ($36.49) vs sells 25 ($78.66) — buy share **31.7%** of analyzed volume [S5]
- Unique buyers 9 vs unique sellers 10 [S5]
- Largest single sell: 22.8% of analyzed sell volume [S5]

## Early-buyer & funding-cluster signals

- First-hour buyers (9 wallets) account for **100.0%** of analyzed buy volume [S112]
- Funding clusters checked across 1 top investor wallet(s) [S112]
- No shared-funder cluster found among the checked wallets [S112]
- Earliest inbound funder resolved for 0/1 top investor wallets from their oldest signature in the first 1,000-signature page (at least one wallet has >1,000 signatures, so its true first funder may be older than the page reached). A shared funder is a coordination signal, not proof of common ownership.
- Early-buyer track record (weak smart-money proxy, confidence low) [S112]:
  - `Gygj9QQby4j2jryqyqBHvLP7ctv2SaANgh4sCb69BUpA` holds none of BONK/WIF/JUP
  - `FFTXiyyuDNsrHy75v3bg7c5uqcfuaX6vDWUACNdpAU6n` holds none of BONK/WIF/JUP
- Checked 2 first-hour buyer wallet(s) for holdings of established tokens (BONK/WIF/JUP) via Solana RPC. This is a weak smart-money proxy only — holding established tokens does not prove skill, and snipers/insiders often hold them too. Confidence: low.

## Momentum signals (early alpha)

Momentum score: **0/100 (DORMANT)**. Signals, not predictions — momentum describes observed accumulation and does not imply future price.

| Signal | Points | Evidence |
|---|---|---|
| Unique buyer growth | 0/20 | 0 unique buyers in the last hour vs a 24h average rate of 0.7/h (growth ×0.00) |
| Buy/sell pressure trend | 0/20 | buy share 31.7% of analyzed trade volume (9 unique buyers vs 10 sellers) |
| Liquidity depth vs age | 0/15 | $40.76 reserve accumulated over 0.1 day(s) since the oldest pool ($352.89/day; reserve history is not exposed, so depth-per-age is the proxy) |
| Holder inflow | 0/15 | holder inflow data unavailable |
| Volume acceleration | 0/15 | 1h volume $0.00 annualizes to ×0.00 the 24h volume $1.2k |
| Early-accumulation pattern | 0/15 | price-range data unavailable |

**Combined read (momentum 0 × risk 81):** Avoid profile: weak demand signals and high structural risk. There is no accumulation story to offset the rug surface.

## Category comparables

_No comparables available — see Data gaps._

## Proven facts vs unproven claims

**Proven** (each backed by a cited source above):
- Liquidity: $40.76 total reserve across 1 indexed pool(s) (pool sum; token-level reserve reports $40.75) [S1]
- Price: $0.000000046818 at retrieval time [S1]
- Mint authority: renounced (read from the mint account) [S101]
- Freeze authority: none (read from the mint account) [S101]
- Token program: token-2022 [S101]
- Holder concentration (pool-vault-aware): top 10 investor wallets hold 0.0% of supply; all-accounts top-10 is 100.0% and labeled vaults hold 100.0% among the largest accounts [S103]
- Sellability: Jupiter returned no sell route into SOL at check time [S201]
- Liquidity sits on a pump.fun bonding curve at 0.0% of graduation (complete: no) — no LP token exists to pull [S119]

**Unproven** (treat as marketing until independently verified):
- Future price, listings, liquidity additions, or burns — no onchain evidence can prove these
- Momentum signals describe observed accumulation only; they do not predict future price, and early buyers can be insiders rather than informed demand
- Whether a direct pool swap (bypassing Jupiter) would succeed — only the aggregator route was tested

## Data gaps

- **Category comparables:** Token has no CoinGecko coin listing, so no category peers exist to compare against
- **Funding tx for fH6L7ZNFeCDrJjPf39u2Qwp8CWac1b4h9hGYJR6jQAY:** Transaction version (1) is not supported by the requesting client. Please try the request again with the following configuration parameter: "maxSupportedTransactionVersion": 1
- **Early-buyer holdings for FHpcNSe6tb2n15bAdq4BkeYWGyZKFD7yLYrH92ng7wCT:** No sample fixture for rpcWalletMints:FHpcNSe6tb2n15bAdq4BkeYWGyZKFD7yLYrH92ng7wCT

## Sources

- **[S1]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump (recorded)` — retrieved 2026-12-11T13:01:11.057Z (sample fixture)
- **[S2]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump/info (recorded)` — retrieved 2026-12-11T13:01:11.057Z (sample fixture)
- **[S3]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump/pools?page=1 (recorded)` — retrieved 2026-12-11T13:01:11.057Z (sample fixture)
- **[S101]** Bundled sample fixture (recorded RPC response) — `getAccountInfo` — retrieved 2026-12-11T13:01:11.058Z (sample fixture)
- **[S4]** Bundled sample fixture (recorded API response) — `GET /networks/solana/pools/4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8/ohlcv/day?limit=30 (recorded)` — retrieved 2026-12-11T13:01:11.058Z (sample fixture)
- **[S5]** Bundled sample fixture (recorded API response) — `GET /networks/solana/pools/4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8/trades (recorded)` — retrieved 2026-12-11T13:01:11.058Z (sample fixture)
- **[S102]** Bundled sample fixture (recorded RPC response) — `getTokenLargestAccounts` — retrieved 2026-12-11T13:01:11.058Z (sample fixture)
- **[S6]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/So11111111111111111111111111111111111111112 (recorded)` — retrieved 2026-12-11T13:01:11.059Z (sample fixture)
- **[S103]** Bundled sample fixture (recorded RPC response) — `getMultipleAccounts` — retrieved 2026-12-11T13:01:11.059Z (sample fixture)
- **[S201]** Bundled sample fixture (recorded Jupiter response) — `GET /swap/v1/quote?inputMint=EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump&outputMint=SOL&amount=213592428034111&slippageBps=300` — retrieved 2026-12-11T13:01:11.064Z (sample fixture)
- **[S112]** Bundled sample fixture (recorded RPC response) — `getSignaturesForAddress` — retrieved 2026-12-11T13:01:11.075Z (sample fixture)
- **[S115]** Bundled sample fixture (recorded RPC response) — `getTokenAccountsByOwner` — retrieved 2026-12-11T13:01:11.076Z (sample fixture)
- **[S118]** Bundled sample fixture (recorded RPC response) — `getTokenAccountsByOwner` — retrieved 2026-12-11T13:01:11.076Z (sample fixture)
- **[S119]** Bundled sample fixture (recorded RPC response) — `getAccountInfo` — retrieved 2026-12-11T13:01:11.077Z (sample fixture)

---

Data by [CoinGecko](https://www.coingecko.com) · Solana RPC reads are public mainnet data. This memo is research tooling, not financial advice. Verify before you trade.