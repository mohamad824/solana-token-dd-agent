/**
 * Validation statistics for the labeled backtest set.
 * Pure functions — used by scripts/validate.mjs and unit tests.
 */

export interface ConfusionMatrix {
  threshold: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number | null;
  recall: number | null;
  accuracy: number | null;
  /** Harmonic mean of precision and recall (v2). */
  f1: number | null;
  /** FP / (FP + TN) — share of established tokens wrongly flagged (v2). */
  falsePositiveRate: number | null;
  /** TN / (TN + FP) (v2). */
  specificity: number | null;
}

/**
 * Confusion matrix for the risk scorer at a threshold: predicted "rug" =
 * risk score ≥ threshold; actual "rug" = labeled rug/dead.
 */
export function computeConfusion(
  rows: Array<{ label: "established" | "rug/dead"; riskScore: number }>,
  threshold = 50,
): ConfusionMatrix {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const r of rows) {
    const predictedRug = r.riskScore >= threshold;
    const actualRug = r.label === "rug/dead";
    if (predictedRug && actualRug) tp++;
    else if (predictedRug && !actualRug) fp++;
    else if (!predictedRug && !actualRug) tn++;
    else fn++;
  }
  const total = rows.length;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  return {
    threshold,
    tp,
    fp,
    tn,
    fn,
    precision,
    recall,
    accuracy: total > 0 ? (tp + tn) / total : null,
    f1: precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : null,
    falsePositiveRate: fp + tn > 0 ? fp / (fp + tn) : null,
    specificity: tn + fp > 0 ? tn / (tn + fp) : null,
  };
}

/**
 * Chronological train/validation/test split (v2, P1).
 *
 * Rows are sorted by event time ascending and cut into contiguous
 * blocks (default 60/20/20) — never shuffled, so no future row can leak
 * into an earlier split. Rows without a parseable event time are
 * returned in `undated` and excluded from splits rather than guessed.
 * Note: chronological ordering alone does not cure look-ahead in
 * feature values recorded after outcomes were known; see docs/dataset.md.
 */
export function chronologicalSplit<T extends { eventTime: string | null }>(
  rows: T[],
  fractions: { train: number; validation: number; test: number } = { train: 0.6, validation: 0.2, test: 0.2 },
): { train: T[]; validation: T[]; test: T[]; undated: T[] } {
  const dated = rows
    .map((r) => ({ r, ms: r.eventTime ? new Date(r.eventTime).getTime() : NaN }))
    .filter((x) => Number.isFinite(x.ms))
    .sort((a, b) => a.ms - b.ms)
    .map((x) => x.r);
  const undated = rows.filter((r) => !r.eventTime || !Number.isFinite(new Date(r.eventTime).getTime()));
  const n = dated.length;
  const nTrain = Math.floor(n * fractions.train);
  const nVal = Math.floor(n * fractions.validation);
  return {
    train: dated.slice(0, nTrain),
    validation: dated.slice(nTrain, nTrain + nVal),
    test: dated.slice(nTrain + nVal),
    undated,
  };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function range(values: number[]): { min: number; max: number } | null {
  if (values.length === 0) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** Peak-to-now drawdown (%) from a daily OHLCV series (30d window). */
export function peakDrawdownPct(points: Array<{ high: number; close: number }>): number | null {
  if (points.length === 0) return null;
  const high = Math.max(...points.map((p) => p.high));
  const last = points[points.length - 1].close;
  if (high <= 0) return null;
  return ((high - last) / high) * 100;
}
