# Labeled dataset — definitions, leakage, and the path to 500 (v2, P1)

## Download (dataset-v1.0)

Versioned release: https://github.com/mohamad824/solana-token-dd-agent/releases/tag/dataset-v1.0

Assets: `manifest.json` (100 tokens with label, outcome class,
justification, checkable `labelSource`, recording date), `labels.csv`
(same labels, flat), `metrics.json` (confusion matrix + precision/recall/F1
at threshold 50, chronological splits, leakage statement), and
`dataset-schema.json` (the schema every entry must satisfy). The recorded
fixtures behind each label live in `fixtures/validation/` in this
repository; `npm run validate` recomputes every metric from them and
`npm run dataset:check` enforces the schema.

Headline metrics at n=100, threshold 50: precision 80.0%, recall 72.0%,
F1 75.8%, FPR 18.0%, accuracy 77.0% (TP 36 / FP 9 / TN 41 / FN 14).
Features were recorded after outcomes were known, so these are
descriptive fit on recorded aftermath data — not proven pre-rug
predictive accuracy (see Leakage below).

## How to cite

```bibtex
@misc{solana-token-dd-dataset-v1,
  title        = {Solana Token DD Agent: Labeled Validation Dataset v1.0
                  (100 tokens)},
  howpublished = {\url{https://github.com/mohamad824/solana-token-dd-agent/releases/tag/dataset-v1.0}},
  year         = {2026},
  note         = {Labels with per-token justification and checkable source;
                  metrics descriptive, features recorded after outcomes
                  were known}
}
```

Current state (verified 2026-12-13): **100 labeled tokens**
(32 successful, 20 rug/collapsed, 30 dead, 18 surviving-low-liquidity;
50 established / 50 rug/dead). Target: ≥500. Gap: **400**. The 50 tokens
added 2026-12-13 (+11 successful, +14 surviving-low-liquidity,
+7 rug/collapsed, +18 dead) each carry a GeckoTerminal `labelSource` with
mint identity verified against the token name/symbol/CoinGecko id at
capture; ambiguous candidates (e.g. SLERF, WOJAK, celebrity impersonation
tokens with no canonical mint, tokens whose mint could not be verified on
GeckoTerminal) were excluded rather than forced into a class. Expanding
50→100 with no scoring-formula changes moved precision 85.0%→80.0%,
recall 68.0%→72.0%, F1 75.6%→75.8%, FPR 12.0%→18.0%, accuracy
78.0%→77.0% (TP 36 / FP 9 / TN 41 / FN 14 at threshold 50): all 9 false
positives are surviving-low-liquidity, and 11 of 14 false negatives are
post-collapse rug/collapsed zombies. This document is the contract for
closing the remaining gap without poisoning the metrics. `npm run dataset:check`
enforces the schema (`fixtures/validation/dataset-schema.json`) and
reports class counts + gap; a token counts toward 500 only when every
required field is present and its label is verifiable from `labelSource`.

## Label definitions

Binary scoring label (confusion matrix) is derived from the four-class
outcome taxonomy:

| outcomeClass | Binary label | Definition |
|---|---|---|
| `successful` | established | Multi-month/year sustained trading, deep liquidity, identifiable project or durable memecoin market at recording time. |
| `surviving-low-liquidity` | established | Still trading with a functioning sell route at recording time, but thin liquidity / small market. The hardest negative class — 18 tokens since 2026-12-13; all 9 false positives at n=100 come from this class. |
| `rug/collapsed` | rug/dead | Documented insider extraction, scam, or >90% collapse from peak with abandonment. Label source must cite the documented event or objective price/liquidity facts. |
| `dead` | rug/dead | Objectively dead market at recording time: near-zero reserve/volume, no sell route, impersonation token disavowed, or launch liquidity collapsed to dust. |

Rules:
- Every label needs a `justification` (≥20 chars) and a `labelSource`
  a third party can check. "It looks sketchy" is not a label.
- Labels are assigned from outcome evidence, never from the agent's
  own risk score (that would be circular).
- Ambiguous tokens are excluded, not forced into a class.

## Leakage — what is controlled and what is not

Controlled:
- Chronological train/validation/test splits (`chronologicalSplit` in
  `src/core/stats.ts`, printed by `npm run validate`): rows sorted by
  pool-creation time, contiguous blocks, never shuffled. Undated rows
  are excluded from splits, not guessed.
- Threshold (50) and scoring weights were not tuned on the test split
  in v2; scoring formulas are unchanged from the 20-token baseline.

**Not controlled (known limitation, stated plainly):** feature values
for the current 100 tokens were recorded on 2026-12-11/12/13, *after* their
outcomes were known. A rug token's recorded liquidity/volume already
reflects the collapse, so the scorer partly "detects" the aftermath,
not the pre-rug state. Chronological splitting does not cure this
look-ahead. True point-in-time validation requires either:
1. Snapshots captured before outcomes are known (watch/discovery
   pipeline accumulating labeled-later tokens going forward), or
2. Archive RPC reconstruction of historical state (not available from
   the public RPCs this project uses; needs a paid archive endpoint).

Until one of those exists, precision/recall on this set are
**descriptive fit on recorded aftermath data — belum terbukti as
pre-rug predictive accuracy.**

## Survivorship bias

- The established class is selected from tokens that survived and are
  famous (BONK/WIF/JUP…), which are easier negatives than a random
  surviving token. The `surviving-low-liquidity` class (18 tokens since 2026-12-13)
  is the main correction and remains under-represented relative to the
  ≥100 target at n=500.
- The rug/dead class is selected from documented, notorious collapses,
  which may be easier positives than quiet slow-rugs.
- Capture pipeline must sample new launches prospectively (discovery
  feed) and label them later, instead of only picking known outcomes
  retrospectively. Prospective sampling is the only clean fix.

## Ingestion pipeline to 500

1. Candidate selection: prospective discovery captures + documented
   historical cases with checkable sources. Target mix at 500:
   ≥150 successful, ≥100 surviving-low-liquidity, ≥150 rug/collapsed,
   ≥100 dead (adjust only with documented reason).
2. Capture fixtures: `node scripts/capture-fixtures.mjs <address>
   fixtures/validation/<slug> <query>` (records market/RPC/Jupiter
   responses; nothing signed or sent).
3. Add manifest entry with all schema fields; `labelSource` must be
   independently verifiable.
4. `npm run dataset:check` must pass; `npm run validate` prints
   overall + per-split precision/recall/F1/FPR/confusion.
5. Never tune scoring weights on the test split. Tune on train,
   select on validation, report test once.

Realistic cost: capture is rate-limited by public RPC/GeckoTerminal;
the 20→50 expansion took one dedicated round (30 captures) and
50→100 another (50 captures, ~15 min at 3-way parallelism with
rate-limit backoff). 500 is a multi-session data
program, not a coding task — v2 ships the machinery and says so.
