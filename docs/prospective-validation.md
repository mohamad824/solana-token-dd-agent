# Prospective validation — cohort captured 2026-12-13

The retrospective validation (100 labeled tokens, `npm run validate`;
precision 80.0%, recall 72.0%, F1 75.8% at threshold 50) records features
**after** outcomes were known. This document pre-registers the prospective
counterpart: verdicts on a cohort of new/young tokens are locked in an
append-only, hash-chained capture file **before** anyone knows which tokens
survive, and the outcome definition below was fixed at capture time. Scoring
ran on 2026-12-14 (interim, ~24h after capture) and 2026-12-15 (primary
endpoint, ~48h), both WIB; results are at the end of this document.

This is validation bookkeeping, not a price prediction: the capture records
the agent's structural risk verdict, and evaluation labels whether a live,
sellable market still exists. Momentum is recorded for description only and
plays no part in scoring.

## Capture

- Script: `scripts/capture-prospective.mjs` (keyless only — no
  `COINGECKO_API_KEY` is read, even if present in the environment).
- Output: `data/prospective/capture-2026-12-13.jsonl` (append-only; the
  script refuses to overwrite an existing capture) plus
  `data/prospective/capture-2026-12-13.summary.json`.
- Data sources, labeled in every record: GeckoTerminal public API
  (keyless) for discovery + market data, Solana mainnet public RPC for
  mint/holder/LP/simulation reads, Jupiter quote API (keyless) for the
  sell-route check inside the DD pipeline. No wallet is touched; nothing is
  signed or sent.
- **Megafilter note:** the Analyst+ megafilter discovery feed requires a
  pro-plan CoinGecko key. The keyless discovery surface is therefore
  `new_pools` + `trending_pools`. This is a real limitation versus the
  keyed discovery path and is recorded in the capture header.

### Cohort selection (fixed before outcomes)

1. Feeds: `GET /networks/solana/new_pools` pages 1–4 and
   `GET /networks/solana/trending_pools` pages 1–5 (GeckoTerminal, keyless,
   paced ≥2.6s between calls with 429 backoff).
2. Eligible: discovery-pool age ≤ 72h at selection time, reserve ≥ $50,
   candidate mint is not WSOL/USDC/USDT. Deduplicated by mint, keeping the
   deepest-reserve pool.
3. Stratified by discovery-pool reserve into five buckets — <$1k, $1–5k,
   $5–25k, $25–100k, ≥$100k — up to 8 per bucket (target cohort 40), so the
   cohort is not a single liquidity class. Within a bucket, tokens are
   taken in `sha256(mint)` order: deterministic, no hand-picking. Unfilled
   bucket slots are backfilled from the remaining eligible pool in the same
   order, and backfilled records are flagged.
4. The full DD pipeline runs per token. Every selected token gets exactly
   one record — mint, symbol/name, capture timestamp (UTC), verdict
   (`predicted-rug/dead` = risk ≥ 50, else `predicted-surviving`), risk
   score/band/confidence, momentum score/band, sellability, liquidity /
   reserve, 24h volume, discovery-pool age and bucket, oldest-pool age,
   red flags, data gaps, and data sources. A token whose analysis throws
   is recorded as `analysis-failed` with the reason, never dropped.

### Hash chain

Each JSONL record carries `prevHash` and
`hash = sha256(prevHash + "\n" + JSON.stringify(record without hash))`;
the genesis `prevHash` is `sha256("prospective-capture genesis 2026-12-13")`.
Any edit, deletion, or reordering breaks the chain. Verify with:

```bash
node scripts/evaluate-prospective.mjs --verify-only
```

## Outcome definition (pre-registered)

Evaluation runs `scripts/evaluate-prospective.mjs`, which re-reads each
token's current state from the keyless GeckoTerminal API (total reserve =
max of token `total_reserve_in_usd` and the sum of first-page pool reserves;
24h volume from the token endpoint) and checks for a Jupiter sell route for
~$10 equivalent. Target windows: 2026-12-14 ~05:33 WIB ±6h (interim) and
2026-12-15 ~05:33 WIB ±6h (primary). A run outside its window is still
labeled, with hours-since-capture printed per token.

A token is labeled **rug/dead** at evaluation if **any** of these holds:

1. Not found on GeckoTerminal (404), or no indexed pools;
2. Total reserve < **$500**;
3. Reserve fell **≥ 90%** from its capture liquidity **and** reserve < **$5,000**;
4. 24h volume < **$100** and reserve < **$2,000**;
5. **No Jupiter sell route** for ~$10 equivalent, and (reserve < **$2,000**
   or 24h volume < **$500**).

Otherwise it is **surviving** — including dormant-but-liquid tokens, the
prospective analogue of the retrospective surviving-low-liquidity class.
Price movement alone never decides the label.

Edge rules, fixed in advance:

- If GeckoTerminal cannot be read after paced retries, the token is
  **indeterminate**: excluded from the confusion matrix, counted and named
  in the output. It is never guessed.
- A Jupiter network error is "route unknown", never "no route"; clause 5
  then does not fire.
- Capture records with `analysis-failed` have no verdict: excluded from
  the matrix, reported separately.
- The 14 Dec interim labels do not change the 15 Dec primary scoring; both
  are reported, the primary endpoint is 15 Dec.

## Scoring

Predicted rug/dead = capture risk score **≥ 50**, the same threshold as the
retrospective validation. `evaluate-prospective.mjs` prints the per-token
table and the confusion matrix with precision / recall / F1 /
false-positive rate / accuracy over scored tokens, and can write a JSON
result with `--out`. A `--dry-run` mode labels against current state for
pipeline testing; its output is explicitly marked not-a-result.

## Known biases and limitations

- **Feed bias:** `new_pools` is dominated by minutes-old pump.fun launches;
  `trending_pools` over-represents tokens already attracting volume. The
  cohort is "tokens visible to keyless discovery on 2026-12-13", not a
  random sample of all launches. Reserve stratification mitigates the
  liquidity-class skew but cannot remove feed bias.
- **Pool age ≠ token age:** eligibility uses the discovery pool's creation
  time. An older token with a fresh pool can enter; each record carries
  `oldestPoolAgeHours` so this can be audited and, if needed, reported as
  a subgroup — but no post-hoc exclusion is applied to the primary matrix.
- **Short horizon:** 24–48h survival is not long-term legitimacy. A token
  can survive 48h and rug on day 3; a slow starter can look dead at 48h.
  This measures short-horizon market death, the failure mode the risk
  score most directly claims to flag.
- **Base rate:** most minutes-old tokens die quickly, so the rug/dead base
  rate will likely be high; precision/recall must be read against that
  base rate, and n≈40 gives wide confidence intervals. One cohort is a
  first prospective datapoint, not proof.
- **Data gaps at capture:** very fresh tokens often lack holder/trade
  history; the risk score's confidence field and `dataGaps` are recorded
  per token so low-confidence verdicts can be identified.
- **Reserve definition:** GeckoTerminal reserve is pool-reported and can
  include the token side; clause thresholds were chosen with that in mind
  and are applied uniformly.

## Cohort as captured

Selection at 2026-12-12T22:36:16Z (2026-12-13 05:36 WIB); capture ran
2026-12-12T22:36:52Z–23:01:35Z. Feeds returned 180 pools / 164 unique
mints; 90 eligible (70 excluded as pool age > 72h, 4 as reserve < $50).
Cohort: **40 tokens, 40 analyzed, 0 analysis failures.** Final hash-chain
hash: `1d98b0c395ac4c68f28fd43fe06d1c399cd64d0ad5978801e0d1e1a5f7a9057e`
(42 records: header + 40 captures + footer; verified with `--verify-only`).

- Reserve buckets taken: <$1k 8, $1–5k 16 (8 backfilled — only 3 eligible
  tokens existed at ≥$25k), $5–25k 8, $25–100k 5, ≥$100k 3. Feed mix:
  28 new, 12 trending. Discovery-pool age: median ~0.03h, max 71.3h — the
  cohort is dominated by minutes-old launches, as the feed-bias note
  predicted; the older, deeper tokens come from trending.
- Verdicts at threshold 50: **27 predicted-rug/dead, 13 predicted-surviving.**
  Risk bands: extreme 13, high 10, elevated 12, moderate 4, low 1
  (risk median 68, range 18–100; momentum median 47, range 0–68).
  Sellability at capture: no-route 20, unknown 10, sellable 9,
  simulation-failed 1. Risk confidence: high 38, medium 2.
- Data anomalies recorded as-is, no post-hoc exclusion: two tokens
  (GMAX, GET) have an indexed pool ~2 years old despite a fresh discovery
  pool; GET's top-pool reserve reads $104M against a $1,281 token total
  reserve (inconsistent provider data — evaluation uses the same
  max(pool-sum, total) reserve definition as capture, so the comparison is
  like-for-like); Fly and AUGER show near-zero DD liquidity minutes after
  selection at $5–25k / $25–100k discovery reserve. GeckoTerminal returned
  29 HTTP 429s during capture despite ≥2.6s pacing; all were absorbed by
  backoff (270 calls total).

## Results

### Interim — ~24h (evaluated 2026-12-13T22:33:24Z)

TP 24 · FP 3 · FN 1 · TN 12 — **precision 88.9%, recall 96.0%, F1 92.3%,
false-positive rate 20.0%, accuracy 90.0%** (scored n=40, indeterminate 0,
no-verdict 0; 25 rug/dead, 15 surviving). Full output:
`data/prospective/evaluation-interim-2026-12-14.json` / `.log`.

### Primary endpoint — ~48h (evaluated 2026-12-14T22:33:58Z)

Run exactly as pre-registered: `npm run prospective:evaluate`, hash chain
verified OK (42 records, final hash
`1d98b0c395ac4c68f28fd43fe06d1c399cd64d0ad5978801e0d1e1a5f7a9057e`).
Full per-token output: `data/prospective/evaluation-endpoint-2026-12-15.log`.

|  | Actual rug/dead | Actual surviving |
|---|---|---|
| **Predicted rug (≥50)** | TP 27 | FP 0 |
| **Predicted surviving (<50)** | FN 1 | TN 12 |

**Precision 100.0% · Recall 96.4% · F1 98.2% · False-positive rate 0.0% ·
Accuracy 97.5%** (scored n=40, indeterminate 0, no-verdict 0). Outcome base
rate: 28/40 rug/dead (70%), 12/40 surviving.

- Every token predicted rug/dead (27/27) was rug/dead at 48h, including the
  3 interim false positives (two CLAUDIA pools, risk 56 each, and KRA,
  risk 51), which still had a sell route and >$1k reserve at 24h but read $0 24h
  volume and <$2k reserve at 48h.
- The single miss is BABYPEPE (capture risk 45, predicted surviving): reserve
  fell to $0 by the endpoint. No other predicted-surviving token died.
- All 28 rug/dead tokens read $0 24h volume at the endpoint (the 24h window
  no longer covers launch day); labels also fired on reserve and sell-route
  clauses as pre-registered, with no post-hoc changes. GET's inconsistent
  $104M pool reserve (noted at capture) labeled rug/dead via the
  no-sell-route + zero-volume clause, applied as written.
- Interpretation limits stand as pre-registered above: one cohort, n=40,
  minutes-old-launch feed bias, 70% base rate, 48h horizon. These numbers
  say the structural risk score separated 48h market death from survival in
  this cohort; they are not a guarantee for the next cohort, and the
  retrospective 100-token metrics (precision 80.0%, recall 72.0%, F1 75.8%)
  remain the harder, surviving-low-liquidity-inclusive read.
