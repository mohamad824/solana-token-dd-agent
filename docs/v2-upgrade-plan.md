# v2 Upgrade Plan — Accuracy & Early Alpha

Status: implemented on local branch `v2-upgrade` (not pushed, not merged).
Baseline (master `b679ab4`, verified 2026-12-12 before any change):
`npm test` 24/24 pass · `npm run build` clean · `npm run validate`
precision 100.0% · recall 70.0% · accuracy 85.0% (n=20, offline fixtures).

## Hard constraints (from the owner)

- Read-only forever: no private keys, no signing, no live trading.
- CLI / Web UI / MCP interfaces preserved; v2 is additive (new flags,
  new optional report fields, new memo sections). Existing risk/momentum
  scoring formulas are **not** changed in v2, so the Long Tail entry's
  validated numbers (20 tokens, 100/70/85) cannot silently drift.
- No fabricated historical data or test results. Anything not proven is
  labeled *belum terbukti* (unproven).
- Momentum is an accumulation signal, not a price prediction; no
  predictive claim without out-of-sample evidence.
- Shared funding is a coordination signal, never proof of common ownership.
- Simulated sellability ≠ guaranteed real execution.
- Every figure keeps its source citation / provenance.

## Prioritized plan and honest feasibility

Execution order was chosen by value/risk, not by priority number:
P3 → P6 → P1 (metrics/schema) → P2 → P4 → P5. Rationale: P3/P6 are
self-contained and testable offline; P1's 500-token dataset is a data
collection program, not a coding task, so v2 ships the measurement
machinery and schema honestly instead of inventing labels.

### P1 — Historical validation (≥500 labeled tokens)

Feasibility in one session: **the 500-token labeled set cannot be built
honestly in one session.** Each token needs a verifiable label source
(documented collapse, objectively dead market, sustained trading) plus
recorded fixtures; the current 20 took a dedicated capture round.
Fabricating or auto-labeling 480 more would poison every metric.

v2 ships:
- F1, false-positive rate, specificity added to `computeConfusion`.
- Chronological split helper (`chronologicalSplit`, train/validation/test
  by event time, never shuffled) + per-split metrics in `npm run validate`.
- Label definitions, outcome classes (`successful`, `rug/collapsed`,
  `dead`, `surviving-low-liquidity`), leakage & survivorship-bias
  documentation (`docs/dataset.md`), machine-readable schema
  (`fixtures/validation/dataset-schema.json`), and a dataset checker
  (`npm run dataset:check`) that reports class counts and the gap to 500.
- Existing 20 tokens annotated with `outcomeClass` derived from their
  already-recorded justifications (no new labels invented).

Known leakage that remains (documented, not hidden): features for the
current 20 were recorded on 2026-12-11, after outcomes were known.
That is *not* point-in-time data. The chronological split by pool
creation date reduces ordering leakage but does not cure look-ahead in
feature values. Closing this needs point-in-time snapshots captured
before outcomes are known (the watch/discovery pipeline can accumulate
these going forward) or archive RPC reconstruction.

Path to 500: batch capture via `scripts/capture-fixtures.mjs` with
per-token label source recorded in the manifest; target mix documented
in `docs/dataset.md`; checker enforces required fields before a token
counts toward the 500.

### P2 — Advanced wallet intelligence

- Funding-cluster coverage becomes configurable (`--deep-wallets`,
  MCP `deepWallets`): top-20 investor wallets instead of top-5.
  Default stays 5 to preserve validated behavior and RPC load;
  deep mode is explicit. Fixtures only cover top-5, so deep mode is
  live-only (missing fixture wallets surface as data gaps, not silence).
- New pure module `src/core/wallet-intel.ts`: temporal funding graph
  (funder → wallet edges with timestamps when known), wallet
  classification (`developer`, `program-or-pda`, `known-program-authority`,
  `exchange-labeled` only when a label source is supplied, otherwise
  `ordinary-or-unknown`), coordinated buy/sell burst detection from the
  trades feed (≥3 distinct wallets, same side, inside a time window),
  developer-linked wallet list. Every output carries the caveat that
  shared funding ≠ common ownership. No exchange address list is
  hardcoded from memory — exchange classification requires a sourced
  label input, otherwise the wallet stays `ordinary-or-unknown`.
- Wallet-intel summary is computed from data already collected
  (no extra RPC in default mode) and rendered in the memo.

### P3 — Liquidity stress testing

- `src/core/stress.ts`: Jupiter sell quotes at $10 / $100 / $500 /
  $1,000 (configurable), reporting per size: route found or not,
  route labels (DEX hops), quoted price impact, implied price,
  shortfall vs market price, output SOL/USD, and a route-reliability
  read (route present at all sizes? single-hop vs multi-hop?).
- Opt-in (`--stress`, MCP `stressTest`) because it costs 4 extra
  Jupiter calls; sample fixtures contain a single recorded quote, so
  stress in sample mode reports the recorded quote size only and marks
  other sizes as not recorded rather than reusing one quote for all
  sizes (that would fabricate a curve).
- Disclaimer rendered with the table: quotes are simulations at
  retrieval time; real execution can differ (MEV, pool state change,
  slippage tolerance, partial fills).

### P4 — Momentum backtesting

Honest constraint: the momentum score's inputs (buyer windows, holder
inflow, trade pressure) are not available point-in-time for past
dates from current fixtures (daily OHLCV only). Backtesting the actual
momentum score historically today would require look-ahead data.

v2 ships `src/core/backtest.ts`: a forward-return evaluator over OHLCV
series at 1h/6h/24h/7d horizons (horizon availability depends on candle
interval), with entry/exit fee + slippage assumptions in bps,
maximum adverse/favorable excursion (MAE/MFE) per signal, and a
baseline comparison (always-in / buy-and-hold over the same windows).
`scripts/backtest-momentum.mjs` runs it on the 20 validation fixtures'
daily candles using an explicitly-named **OHLCV proxy signal**
(volume acceleration + range position — computable point-in-time),
*not* the momentum score. 1h/6h horizons report "unavailable: daily
candles only". Results are reported as-is; no predictive claim.

### P5 — Monitoring

- Snapshot extended (additive optional fields): developer holding %,
  holder count, top-10 investor share, sell-share of analyzed volume,
  unique sellers.
- `src/core/monitor.ts`: configurable alert thresholds (liquidity drop
  %, LP supply drop %, creator LP fall, holder-count drop %, sell-share
  spike) with defaults equal to current watch behavior; structured
  alert events `{at, kind, message, values}` instead of bare strings
  (string diff kept for compatibility).
- CLI: `--watch-log <file>` appends JSONL events (status + alerts) for
  historical event logs; `--alert-liquidity-drop <pct>` configures the
  main threshold. Read-only; log is a local file the user names.

### P6 — Reliability

- `src/core/quality.ts`: per-section completeness + freshness scoring
  from the report's own sources/gaps; overall completeness %;
  `provisional: true` when critical sections (pools, security,
  sellability) are missing — memo verdict line then says PROVISIONAL
  instead of presenting the score as settled. Score formulas unchanged.
- RPC fallback already exists (endpoint chain, sticky index, two
  rounds); v2 documents it and adds regression tests around quality /
  fail-safe paths. DEX decoder coverage unchanged in v2 (Raydium v4,
  CPMM, PumpSwap, pump.fun curve; CLMM/DLMM remain `no-fungible-lp`
  by design) — expanding decoders without recorded pool fixtures to
  verify offsets against would risk wrong LP figures, so it is
  deferred with the reason stated.
- Archive-data support: not available from public RPCs used here;
  documented as a limitation, not simulated.

## Regression risk to the Long Tail entry

- Scoring formulas untouched ⇒ `npm run validate` metrics must remain
  100/70/85; verified before/after in `docs/v2-benchmark.md`.
- New report fields are optional; memo sections are additive.
- Default CLI/MCP behavior unchanged (stress/deep-wallets/watch-log
  are opt-in flags).
- Recommendation: submit Long Tail from master as planned; merge
  `v2-upgrade` only after submission (or after Zul reviews), because
  any merge changes the repo judges may inspect against the submitted
  description. See benchmark doc for the exact before/after.
