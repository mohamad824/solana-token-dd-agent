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
  return {
    threshold,
    tp,
    fp,
    tn,
    fn,
    precision: tp + fp > 0 ? tp / (tp + fp) : null,
    recall: tp + fn > 0 ? tp / (tp + fn) : null,
    accuracy: total > 0 ? (tp + tn) / total : null,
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
