# Token Due-Diligence Memo — Solana Queen (SOLQUEEN)

- **Token:** `EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump` (Solana)
- **Generated:** 2026-12-11T10:25:39.278Z
- **Data mode:** SAMPLE fixtures (recorded responses — not live)
- **Verdict:** **HIGH RISK** — risk score **65/100**, confidence high

> Every figure below carries a [S#] citation. The Sources section at the end maps each citation to its provider, endpoint, and retrieval time. Figures that could not be retrieved are listed under Data gaps — they are never estimated.

## Verdict

Red flags:
- 🚩 Extremely thin liquidity — total reserve $40.75 across 1 pool(s)
- 🚩 Top pool (by reserve) is under 1 hour old — created 2026-12-11T10:14:52Z

Risk score breakdown (points add up to the score; each line cites its evidence):

- **+30** Extremely thin liquidity — total reserve $40.75 across 1 pool(s)
- **+15** Top pool (by reserve) is under 1 hour old — created 2026-12-11T10:14:52Z
- **+8** 24h volume is >3× total liquidity — volume $1.2k vs reserve $40.75 — churn/wash pattern possible
- **+5** Below-average GT trust score — GT score 42.9/100
- **+3** Not GT-verified — token info is unverified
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
| Top-10 holder share | n/a | [S2] |
| GT trust score | 42.9/100 | [S2] |

## Liquidity & pools

| Pool | DEX | Reserve | 24h volume | 24h Δ | Buys/Sells 24h | Created |
|---|---|---|---|---|---|---|
| SOLQUEEN / SOL | pump-fun | $40.70 | $1.2k | -97.1% | 68/66 | 2026-12-11 |

Pool data: [S3]. Pool addresses: `4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8`

## Holders & concentration

- Holder count: **n/a** [S2]
- Top 10: **n/a** · 11–20: n/a · 21–40: n/a · rest: n/a [S2]
- Distribution last updated: 2026-12-11T10:18:54Z [S2]

## Security & authorities

- Mint authority: ✅ renounced / none [S101]
- Freeze authority: ✅ renounced / none [S101]
- Token program: token-2022 [S101]
- Honeypot flag: unknown [S2]
- GT score details: pool 43 · transaction 0 · creation 0 · info 20 · holders 63 [S2]
- Developer address: `D6aQMpj2VWWikmxPyAyGFdX7xmrBrz4EfSVdJ5JimXpQ` (holds 0.11%) [S2]

## Price history (30d)

- Period: 2026-12-11 → 2026-12-11 (1 daily candles) [S4]
- High $0.000001983561 · Low $0.000000031844 · Last close $0.000000046818 · Change over period 0.0% [S4]

## Recent activity

- Last 50 indexed trades: 25 buys / 25 sells [S5]
- Most recent trade: 2026-12-11T10:15:52Z (sell, $2.35) — tx `3NjxNfhWTLcAuayQPGEmmSRM76nfFS4oZVTdA72Bi33fieTRFtxBADWX7i7ZGKZSqtZgUG5q236auo2EbrsLNeq3` [S5]

## Category comparables

_No comparables available — see Data gaps._

## Wallet exposure

Wallet `6BEu7qAhvkjgh33YQ5Z74kbaUYgjr4bwF5yHjvmXmp7S` holds **none** of this token [S103]. Read-only check; nothing was signed.

## Proven facts vs unproven claims

**Proven** (each backed by a cited source above):
- Liquidity: $40.75 total reserve across 1 indexed pool(s) [S1]
- Price: $0.000000046818 at retrieval time [S1]
- Mint authority: renounced (read from the mint account) [S101]
- Freeze authority: none (read from the mint account) [S101]
- Token program: token-2022 [S101]
- Wallet 6BEu7qAhvkjgh33YQ5Z74kbaUYgjr4bwF5yHjvmXmp7S holds none of this token [S103]

**Unproven** (treat as marketing until independently verified):
- Future price, listings, liquidity additions, or burns — no onchain evidence can prove these
- Sellability: honeypot status is 'unknown' — this agent did not execute a test sell

## Data gaps

- **Largest token accounts (RPC):** Too many requests for a specific RPC call
- **Category comparables:** Token has no CoinGecko coin listing, so no category peers exist to compare against

## Sources

- **[S1]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump (recorded)` — retrieved 2026-12-11T10:25:39.276Z (sample fixture)
- **[S2]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump/info (recorded)` — retrieved 2026-12-11T10:25:39.276Z (sample fixture)
- **[S3]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump/pools?page=1 (recorded)` — retrieved 2026-12-11T10:25:39.276Z (sample fixture)
- **[S101]** Bundled sample fixture (recorded RPC response) — `getAccountInfo` — retrieved 2026-12-11T10:25:39.277Z (sample fixture)
- **[S4]** Bundled sample fixture (recorded API response) — `GET /networks/solana/pools/4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8/ohlcv/day?limit=30 (recorded)` — retrieved 2026-12-11T10:25:39.277Z (sample fixture)
- **[S5]** Bundled sample fixture (recorded API response) — `GET /networks/solana/pools/4dYPTsc7rtSdePddh9RJqxQYyXQxnk2vFm1JYHNvftp8/trades (recorded)` — retrieved 2026-12-11T10:25:39.277Z (sample fixture)
- **[S103]** Bundled sample fixture (recorded RPC response) — `getTokenAccountsByOwner` — retrieved 2026-12-11T10:25:39.277Z (sample fixture)

---

Data by [CoinGecko](https://www.coingecko.com) · Solana RPC reads are public mainnet data. This memo is research tooling, not financial advice. Verify before you trade.