# v2 Before/After Benchmark

All numbers below are from actual runs on 2026-12-12. Before = master
`b679ab4` (baseline captured before any v2 change). After = branch
`v2-upgrade`. Validation/backtest/dataset runs are offline on recorded
fixtures; the one live check (BONK stress) is labeled as such.

## Headline: no regression, scoring unchanged

| Check | Before (master b679ab4) | After (v2-upgrade) |
|---|---|---|
| `npm test` | 24/24 pass | **34/34 pass** (24 baseline + 10 v2) |
| `npm run build` | clean | clean |
| `npm run validate` strict bands | 15/20 | 15/20 (identical) |
| Precision @50 | 100.0% | 100.0% |
| Recall @50 | 70.0% | 70.0% |
| Accuracy | 85.0% (n=20) | 85.0% (n=20) |
| F1 @50 | not reported | **82.4%** |
| False-positive rate | not reported | **0.0%** |
| Specificity | not reported | **100.0%** |
| Confusion | TP 7 · FP 0 · TN 10 · FN 3 | TP 7 · FP 0 · TN 10 · FN 3 (identical) |

Risk/momentum scoring formulas were not touched; identical confusion
matrix is the proof.

## P1 — Chronological splits (new, and sobering)

Split by oldest pool-creation time, 60/20/20, never shuffled:

| Split | n | Precision | Recall | F1 | FPR | TP/FP/TN/FN |
|---|---|---|---|---|---|---|
| train | 12 | 100.0% | 100.0% | 100.0% | 0.0% | 2/0/10/0 |
| validation | 4 | 100.0% | 75.0% | 85.7% | n/a (no established) | 3/0/0/1 |
| test | 4 | 100.0% | **50.0%** | 66.7% | n/a (no established) | 2/0/0/2 |

Honest read: chronological splitting exposes class imbalance (all 10
established tokens have old pools, so they land in train) and test
recall is only 50% on n=4. Features were recorded after outcomes were
known, so even these numbers are descriptive fit — *belum terbukti* as
pre-rug predictive accuracy. See `docs/dataset.md`.

Dataset: **20/500 labeled (gap 480)** — successful 10, rug/collapsed 7,
dead 3, surviving-low-liquidity 0. `npm run dataset:check` PASS.
No labels were fabricated to close the gap.

## P4 — Momentum-proxy backtest (new; negative result, reported as-is)

`npm run backtest`, 17/20 tokens with ≥10 daily candles, OHLCV proxy
signal (not the momentum score), costs 25 bps fee + 50 bps slippage
per side, always-in baseline:

| Horizon | Signals | Mean net | Win rate | Mean MAE | Mean MFE | Baseline mean net |
|---|---|---|---|---|---|---|
| 1h | — | unavailable (daily candles; not interpolated) | | | | |
| 6h | — | unavailable (daily candles; not interpolated) | | | | |
| 24h | 63 | −3.44% | 33.3% | −7.92% | +4.21% | −2.39% |
| 7d | 51 | −7.20% | 31.4% | −15.99% | +8.65% | −7.96% |

The proxy signal does **not** beat the baseline at 24h and both are
negative in this window. No predictive claim. The evaluator itself is
proven point-in-time by unit tests (signal sees only history ≤ t).

## P3 — Liquidity stress (new; one live verification)

Live run 2026-12-12, BONK (`dd DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 --stress`):
route quoted at all four sizes; shortfall vs market 0.52% ($10),
0.52% ($100), 0.54% ($500), 0.58% ($1,000); output $9.95 / $99.48 /
$497.30 / $994.22. Simulated quotes only — not guaranteed execution.
Sample mode reports `not-recorded` for every size (single recorded
quote; reusing it would fabricate a curve).

## P2/P5/P6 — behavior verified by tests

- Wallet intel: classification requires evidence (no hardcoded
  exchange list), coordinated-burst detection, developer-linked
  wallets, caveat string travels with the data. `--deep-wallets`
  widens funding coverage top-5 → top-20 (live only; fixtures cover
  top-5, missing wallets surface as data gaps).
- Monitoring: structured alert events, configurable thresholds
  (defaults = pre-v2 behavior), dev-holding/holder-outflow/
  concentration/sell-pressure alerts, JSONL `--watch-log`.
- Reliability: completeness/freshness per section; missing critical
  section ⇒ verdict marked PROVISIONAL (unit-tested fail-safe).
  DEX decoder coverage unchanged by design (new decoders without
  recorded fixtures to verify offsets would risk wrong LP figures);
  archive-RPC reconstruction documented as unavailable on public RPCs.

## What is NOT done (explicit)

1. 500-token dataset: 20/500. Needs verifiable labels + fixture
   capture per token; multi-session data program (`docs/dataset.md`).
2. Point-in-time feature history for true momentum-score backtesting
   and pre-rug validation: needs prospective snapshots or archive RPC.
3. 1h/6h backtest horizons: needs hourly candle capture.
4. New DEX LP decoders (Meteora DAMM etc.): needs recorded pool
   fixtures to verify layouts before decoding.
5. Exchange wallet labels: needs a sourced label feed; none hardcoded.

## Recommendation

Submit Long Tail from master as planned (deadline 2026-12-16 06:59
WIB). Merge `v2-upgrade` **after** submission: the branch is
additive and regression-free by the numbers above, but merging before
submission changes the repo surface judges compare against the
submitted description for zero benefit. After merging, the highest-
value follow-ups are prospective dataset capture (P1) and hourly
candle capture (P4), in that order.
