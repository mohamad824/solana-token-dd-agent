# Token Due-Diligence Memo — Bonk (Bonk)

- **Token:** `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` (Solana)
- **Generated:** 2026-12-11T10:25:39.401Z
- **Data mode:** SAMPLE fixtures (recorded responses — not live)
- **Verdict:** **LOW RISK** — risk score **12/100**, confidence high

> Every figure below carries a [S#] citation. The Sources section at the end maps each citation to its provider, endpoint, and retrieval time. Figures that could not be retrieved are listed under Data gaps — they are never estimated.

## Verdict

No red flags triggered by the scoring rules. That is not a safety guarantee — read the full memo.

Risk score breakdown (points add up to the score; each line cites its evidence):

- **+12** Top 10 holders control >40% of supply — top-10 share 40.4%

## Key figures

| Figure | Value | Source |
|---|---|---|
| Price | $0.000001853894 | [S1] |
| Market cap | $163.13M | [S1] |
| FDV | $163.13M | [S1] |
| Total liquidity (reserve) | $1.30M | [S1] |
| 24h volume | $417.7k | [S1] |
| Total supply | 87,994,253,901,690.6 | [S1] |
| Holders | 1,015,527 | [S2] |
| Top-10 holder share | 40.4% | [S2] |
| GT trust score | 58.9/100 | [S2] |

## Liquidity & pools

| Pool | DEX | Reserve | 24h volume | 24h Δ | Buys/Sells 24h | Created |
|---|---|---|---|---|---|---|
| Bonk / USDC | meteora | $187.8k | $148.9k | -1.9% | 1034/1192 | 2026-05-01 |
| Bonk / SOL | orca | $180.0k | $167.5k | -1.0% | 3791/4206 | 2026-05-01 |
| Bonk / SOL | orca | $77.4k | $209.98 | -2.7% | 77/0 | 2023-07-05 |
| Bonk / USDC | zerofi | $56.8k | $25.8k | -1.7% | 706/615 | 2026-06-16 |
| Bonk / SOL | orca | $44.6k | $2.9k | -2.3% | 238/172 | 2023-07-05 |
| Bonk / SOL | meteora | $29.7k | $5.9k | -1.9% | 52/40 | 2024-03-19 |
| Bonk / USDC | orca | $29.6k | $859.98 | -1.1% | 165/219 | 2023-07-05 |
| Bonk / USDC | raydium | $18.8k | $1.1k | -0.5% | 229/290 | 2023-01-05 |

Pool data: [S3]. Pool addresses: `31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777`, `5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9`, `BqnpCdDLPV2pFdAaLnVidmn3G93RP2p5oRdGEY2sJGez`

## Holders & concentration

- Holder count: **1,015,527** [S2]
- Top 10: **40.4%** · 11–20: 9.8% · 21–40: 11.5% · rest: 38.4% [S2]
- Distribution last updated: 2026-12-11T10:10:40Z [S2]

## Security & authorities

- Mint authority: ✅ renounced / none [S101]
- Freeze authority: ✅ renounced / none [S101]
- Token program: spl-token [S101]
- Honeypot flag: unknown [S2]
- GT score details: pool 63 · transaction 64 · creation 100 · info 100 · holders 75 [S2]
- Developer address: `ERo5RiMfU5GcuWwmikUr6ZpcCGy79nmMrpmTak6DmDQG` (holds 0.00%) [S2]

## Price history (30d)

- Period: 2026-11-12 → 2026-12-11 (30 daily candles) [S4]
- High $0.00000275489 · Low $0.000001550176 · Last close $0.000001853894 · Change over period -31.5% [S4]

## Recent activity

- Last 50 indexed trades: 23 buys / 27 sells [S5]
- Most recent trade: 2026-12-11T10:19:01Z (sell, $0.01) — tx `kUprWGqobWnoBKMjwBSYLRVs6Nwxif3RXT5JAJYwP5KFuVdbGJDSdQEGfXRjJgewQiV9amTPWgR2Fgv4R7N2nqP` [S5]

## Category comparables

_No comparables available — see Data gaps._

## Proven facts vs unproven claims

**Proven** (each backed by a cited source above):
- Liquidity: $1.30M total reserve across 20 indexed pool(s) [S1]
- Price: $0.000001853894 at retrieval time [S1]
- Mint authority: renounced (read from the mint account) [S101]
- Freeze authority: none (read from the mint account) [S101]
- Token program: spl-token [S101]
- Holder concentration: top 10 hold 40.4% of supply [S2]

**Unproven** (treat as marketing until independently verified):
- Project description / narrative claims in token info — self-reported, not verified by this agent
- Team identity, roadmap, partnerships, and any promises made on the listed website/socials — link existence is proven, content is not
- Future price, listings, liquidity additions, or burns — no onchain evidence can prove these
- Sellability: honeypot status is 'unknown' — this agent did not execute a test sell

## Data gaps

- **Category comparables:** requires a CoinGecko API key (classic /coins endpoints)
- **Largest token accounts (RPC):** Too many requests for a specific RPC call

## Sources

- **[S1]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 (recorded)` — retrieved 2026-12-11T10:25:39.397Z (sample fixture)
- **[S2]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/info (recorded)` — retrieved 2026-12-11T10:25:39.398Z (sample fixture)
- **[S3]** Bundled sample fixture (recorded API response) — `GET /networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/pools?page=1 (recorded)` — retrieved 2026-12-11T10:25:39.398Z (sample fixture)
- **[S101]** Bundled sample fixture (recorded RPC response) — `getAccountInfo` — retrieved 2026-12-11T10:25:39.398Z (sample fixture)
- **[S4]** Bundled sample fixture (recorded API response) — `GET /networks/solana/pools/31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777/ohlcv/day?limit=30 (recorded)` — retrieved 2026-12-11T10:25:39.399Z (sample fixture)
- **[S5]** Bundled sample fixture (recorded API response) — `GET /networks/solana/pools/31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777/trades (recorded)` — retrieved 2026-12-11T10:25:39.399Z (sample fixture)

---

Data by [CoinGecko](https://www.coingecko.com) · Solana RPC reads are public mainnet data. This memo is research tooling, not financial advice. Verify before you trade.