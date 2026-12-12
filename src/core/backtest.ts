/**
 * Forward-return backtest evaluator (v2, P4).
 *
 * Evaluates a point-in-time signal over an OHLCV series at fixed forward
 * horizons (1h/6h/24h/7d when candle interval supports them), net of
 * assumed entry/exit fees and slippage, with maximum adverse/favorable
 * excursion (MAE/MFE) inside each holding window, against an always-in
 * baseline over the same windows.
 *
 * Honesty rules enforced by construction:
 * - Signals are evaluated only on data available at signal time
 *   (the signal function receives candles up to and including t).
 * - A horizon shorter than the candle interval is reported
 *   "unavailable", never interpolated.
 * - This evaluates whatever signal is passed in. The shipped script
 *   uses an OHLCV proxy signal, NOT the momentum score (whose inputs
 *   have no point-in-time history in current fixtures). No predictive
 *   claim is made from in-sample proxy results.
 */
import type { OhlcvPoint } from "./types.js";

export interface HorizonSpec {
  label: string;
  seconds: number;
}

export const DEFAULT_HORIZONS: HorizonSpec[] = [
  { label: "1h", seconds: 3600 },
  { label: "6h", seconds: 6 * 3600 },
  { label: "24h", seconds: 24 * 3600 },
  { label: "7d", seconds: 7 * 24 * 3600 },
];

export interface HorizonResult {
  label: string;
  available: boolean;
  unavailableReason: string | null;
  signals: number;
  /** Mean net forward return of signal entries, percent. */
  meanNetReturnPct: number | null;
  medianNetReturnPct: number | null;
  winRatePct: number | null;
  /** Mean MAE (worst intra-window move vs entry), percent, ≤ 0. */
  meanMaePct: number | null;
  /** Mean MFE (best intra-window move vs entry), percent, ≥ 0. */
  meanMfePct: number | null;
  /** Always-in baseline mean net return over the same windows, percent. */
  baselineMeanNetReturnPct: number | null;
}

export interface BacktestOptions {
  horizons?: HorizonSpec[];
  /** Assumed fee per side, basis points. */
  feeBpsPerSide?: number;
  /** Assumed slippage per side, basis points. */
  slippageBpsPerSide?: number;
  /** Minimum candles of history before the first signal is evaluated. */
  warmupCandles?: number;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Candle interval in seconds (median gap), null when undeterminable. */
export function candleIntervalSeconds(points: OhlcvPoint[]): number | null {
  if (points.length < 2) return null;
  const gaps: number[] = [];
  for (let i = 1; i < points.length; i++) gaps.push(points[i].t - points[i - 1].t);
  return median(gaps.filter((g) => g > 0));
}

/**
 * Signal function: receives candles[0..i] (point-in-time only) and
 * returns true for an entry signal at candle i's close.
 */
export type SignalFn = (history: OhlcvPoint[]) => boolean;

export function backtestSignal(points: OhlcvPoint[], signal: SignalFn, opts: BacktestOptions = {}): HorizonResult[] {
  const horizons = opts.horizons ?? DEFAULT_HORIZONS;
  const costPerSide = ((opts.feeBpsPerSide ?? 25) + (opts.slippageBpsPerSide ?? 50)) / 10_000;
  const warmup = opts.warmupCandles ?? 7;
  const interval = candleIntervalSeconds(points);
  const sorted = [...points].sort((a, b) => a.t - b.t);

  return horizons.map((h) => {
    const base: HorizonResult = {
      label: h.label,
      available: false,
      unavailableReason: null,
      signals: 0,
      meanNetReturnPct: null,
      medianNetReturnPct: null,
      winRatePct: null,
      meanMaePct: null,
      meanMfePct: null,
      baselineMeanNetReturnPct: null,
    };
    if (interval === null) return { ...base, unavailableReason: "candle interval undeterminable (fewer than 2 candles)" };
    if (h.seconds < interval) {
      return { ...base, unavailableReason: `horizon ${h.label} is shorter than the ${interval}s candle interval — not interpolated` };
    }
    const steps = Math.round(h.seconds / interval);
    const netReturns: number[] = [];
    const maes: number[] = [];
    const mfes: number[] = [];
    const baselineReturns: number[] = [];
    for (let i = warmup; i + steps < sorted.length; i++) {
      const entry = sorted[i].close;
      const exit = sorted[i + steps].close;
      if (!(entry > 0) || !(exit > 0)) continue;
      const gross = exit / entry - 1;
      const net = (1 + gross) * (1 - costPerSide) * (1 - costPerSide) - 1;
      baselineReturns.push(net * 100);
      if (!signal(sorted.slice(0, i + 1))) continue;
      netReturns.push(net * 100);
      let mae = 0;
      let mfe = 0;
      for (let j = i + 1; j <= i + steps; j++) {
        mae = Math.min(mae, sorted[j].low / entry - 1);
        mfe = Math.max(mfe, sorted[j].high / entry - 1);
      }
      maes.push(mae * 100);
      mfes.push(mfe * 100);
    }
    return {
      label: h.label,
      available: true,
      unavailableReason: null,
      signals: netReturns.length,
      meanNetReturnPct: mean(netReturns),
      medianNetReturnPct: median(netReturns),
      winRatePct: netReturns.length ? (netReturns.filter((r) => r > 0).length / netReturns.length) * 100 : null,
      meanMaePct: mean(maes),
      meanMfePct: mean(mfes),
      baselineMeanNetReturnPct: mean(baselineReturns),
    };
  });
}

/**
 * OHLCV proxy signal used by scripts/backtest-momentum.mjs.
 * Point-in-time computable: latest volume ≥ 1.5× prior-7 average AND
 * price in the lower half of the trailing 30-candle range. This is a
 * stand-in for accumulation-style conditions; it is NOT the momentum
 * score and results must not be cited as momentum-score performance.
 */
export function ohlcvProxySignal(history: OhlcvPoint[]): boolean {
  if (history.length < 8) return false;
  const last = history[history.length - 1];
  const prior = history.slice(-8, -1);
  const avgVol = prior.reduce((s, p) => s + p.volumeUsd, 0) / prior.length;
  if (!(avgVol > 0) || last.volumeUsd < 1.5 * avgVol) return false;
  const window = history.slice(-30);
  const high = Math.max(...window.map((p) => p.high));
  const low = Math.min(...window.map((p) => p.low));
  if (!(high > low)) return false;
  return (last.close - low) / (high - low) <= 0.5;
}
