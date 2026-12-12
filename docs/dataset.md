# Labeled dataset — definitions, leakage, and the path to 500 (v2, P1)

Current state (verified 2026-12-12): **50 labeled tokens**
(21 successful, 13 rug/collapsed, 12 dead, 4 surviving-low-liquidity).
Target: ≥500. Gap: **450**. The 30 tokens added 2026-12-12 each carry a
media-report or GeckoTerminal `labelSource`; adding the surviving-low-
liquidity class dropped precision from 100% (n=20) to 85.0% (n=50) —
the inflation this document predicted, now measured. This document is the contract for closing
that gap without poisoning the metrics. `npm run dataset:check`
enforces the schema (`fixtures/validation/dataset-schema.json`) and
reports class counts + gap; a token counts toward 500 only when every
required field is present and its label is verifiable from `labelSource`.

## Label definitions

Binary scoring label (confusion matrix) is derived from the four-class
outcome taxonomy:

| outcomeClass | Binary label | Definition |
|---|---|---|
| `successful` | established | Multi-month/year sustained trading, deep liquidity, identifiable project or durable memecoin market at recording time. |
| `surviving-low-liquidity` | established | Still trading with a functioning sell route at recording time, but thin liquidity / small market. The hardest negative class — currently **missing** from the set, which inflates precision. |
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
for the current 50 tokens were recorded on 2026-12-11/12, *after* their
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
  surviving token. The `surviving-low-liquidity` class (4 tokens since 2026-12-12)
  is the main correction and remains under-represented.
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
the 20→50 expansion took one dedicated round (30 captures). 500 is a multi-session data
program, not a coding task — v2 ships the machinery and says so.
