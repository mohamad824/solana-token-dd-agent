/**
 * Liquidity stress testing (v2, P3).
 *
 * Asks Jupiter for sell quotes at several USD sizes ($10/$100/$500/$1,000
 * by default) and reports, per size: whether a route exists, the DEX
 * route, quoted price impact, implied sell price, and shortfall versus
 * the market price. This measures how exit depth degrades with size.
 *
 * A quote is a simulation at retrieval time. It is NOT a guarantee of
 * real execution: pool state moves, MEV exists, and a real transaction
 * can fill worse, partially, or not at all. The disclaimer travels with
 * the data (`note`) so no consumer can render the table without it.
 */
import type { JupiterClient, JupiterQuote } from "./jupiter.js";
import type { SourceRef } from "./types.js";

export const DEFAULT_STRESS_SIZES_USD = [10, 100, 500, 1000];

export interface StressRow {
  targetUsd: number;
  /** Actual token amount quoted (UI units), null when no quote. */
  sellAmountUi: number | null;
  status: "quoted" | "no-route" | "not-recorded" | "error";
  routeLabels: string[];
  /** Number of DEX hops in the route (0 when no route). */
  hops: number;
  priceImpactPct: number | null;
  impliedPriceUsd: number | null;
  /** Shortfall of implied price vs market price, percent. */
  shortfallPct: number | null;
  outAmountSol: number | null;
  outAmountUsd: number | null;
  error: string | null;
}

export interface LiquidityStressInfo {
  rows: StressRow[];
  marketPriceUsd: number | null;
  /** Largest size that still returned a route, USD (null = none). */
  maxRoutedUsd: number | null;
  /** Plain-language route-reliability read derived only from the rows. */
  routeReliability: string;
  note: string;
}

export const STRESS_DISCLAIMER =
  "Simulated quotes only: each row is a Jupiter quote at retrieval time, not a signed or sent transaction. " +
  "Real execution can differ — pool state changes between quote and execution, MEV/sandwiching can worsen fills, " +
  "and slippage tolerance can cause reverts. Simulated sellability is not guaranteed execution.";

/** Pure row computation from one quote (or its absence). Exported for tests. */
export function stressRowFromQuote(
  targetUsd: number,
  quote: JupiterQuote | null,
  decimals: number,
  marketPriceUsd: number | null,
  solPriceUsd: number | null,
): StressRow {
  if (!quote) {
    return {
      targetUsd,
      sellAmountUi: null,
      status: "no-route",
      routeLabels: [],
      hops: 0,
      priceImpactPct: null,
      impliedPriceUsd: null,
      shortfallPct: null,
      outAmountSol: null,
      outAmountUsd: null,
      error: null,
    };
  }
  const sellUi = Number(quote.inAmount) / 10 ** decimals;
  const outSol = Number(quote.outAmount) / 1e9;
  const implied = solPriceUsd !== null && sellUi > 0 ? (outSol * solPriceUsd) / sellUi : null;
  const impact = Number(quote.priceImpactPct);
  const labels = (quote.routePlan ?? []).map((r) => r.swapInfo.label);
  return {
    targetUsd,
    sellAmountUi: sellUi > 0 ? sellUi : null,
    status: "quoted",
    routeLabels: labels,
    hops: labels.length,
    priceImpactPct: Number.isFinite(impact) ? impact : null,
    impliedPriceUsd: implied,
    shortfallPct:
      implied !== null && marketPriceUsd !== null && marketPriceUsd > 0 ? (1 - implied / marketPriceUsd) * 100 : null,
    outAmountSol: outSol,
    outAmountUsd: solPriceUsd !== null ? outSol * solPriceUsd : null,
    error: null,
  };
}

export function summarizeStress(rows: StressRow[], marketPriceUsd: number | null): LiquidityStressInfo {
  const quoted = rows.filter((r) => r.status === "quoted");
  const maxRoutedUsd = quoted.length ? Math.max(...quoted.map((r) => r.targetUsd)) : null;
  let routeReliability: string;
  if (rows.length === 0) {
    routeReliability = "No stress sizes were tested.";
  } else if (quoted.length === 0) {
    routeReliability = "No sell route at any tested size — exit through Jupiter is not currently possible at these sizes.";
  } else if (quoted.length === rows.length) {
    const worst = quoted[quoted.length - 1];
    routeReliability =
      `Route present at every tested size up to $${maxRoutedUsd}. ` +
      (worst.shortfallPct !== null
        ? `At the largest size the quoted shortfall vs market price is ${worst.shortfallPct.toFixed(2)}% (price impact ${worst.priceImpactPct?.toFixed(3) ?? "n/a"}%).`
        : "Shortfall could not be computed (missing market or SOL price).");
  } else {
    const failed = rows.filter((r) => r.status !== "quoted").map((r) => `$${r.targetUsd} (${r.status})`);
    routeReliability = `Route present up to $${maxRoutedUsd}; no usable quote at ${failed.join(", ")}. Exit depth is size-limited.`;
  }
  return { rows, marketPriceUsd, maxRoutedUsd, routeReliability, note: STRESS_DISCLAIMER };
}

export interface StressInputs {
  tokenAddress: string;
  decimals: number;
  marketPriceUsd: number;
  solPriceUsd: number | null;
  sizesUsd?: number[];
}

/**
 * Run the stress test through a Jupiter client. Per-size failures become
 * rows (status "error"), never exceptions, so one bad size cannot hide
 * the others. Throws only when inputs make sizing impossible.
 */
export async function runLiquidityStress(
  jupiter: JupiterClient,
  inputs: StressInputs,
  collectSource: (s: SourceRef) => void,
): Promise<LiquidityStressInfo> {
  const { tokenAddress, decimals, marketPriceUsd, solPriceUsd } = inputs;
  if (!(marketPriceUsd > 0) || decimals === null || decimals === undefined) {
    throw new Error("Cannot size stress sells (missing market price or decimals)");
  }
  const sizes = inputs.sizesUsd ?? DEFAULT_STRESS_SIZES_USD;
  if (jupiter.isSample) {
    // Fixtures hold one recorded quote; reusing it for every size would
    // fabricate a stress curve. Report honestly instead.
    const rows: StressRow[] = sizes.map((targetUsd) => ({
      targetUsd,
      sellAmountUi: null,
      status: "not-recorded" as const,
      routeLabels: [],
      hops: 0,
      priceImpactPct: null,
      impliedPriceUsd: null,
      shortfallPct: null,
      outAmountSol: null,
      outAmountUsd: null,
      error: "sample mode: only one recorded Jupiter quote exists; per-size stress quotes were not recorded",
    }));
    const info = summarizeStress(rows, marketPriceUsd);
    info.routeReliability = "Not tested in sample mode (recorded fixtures contain a single quote, not per-size stress quotes). Run live with --stress.";
    return info;
  }
  const rows: StressRow[] = [];
  for (const targetUsd of sizes) {
    const sellUi = targetUsd / marketPriceUsd;
    const amountRaw = BigInt(Math.max(1, Math.floor(sellUi * 10 ** decimals))).toString();
    try {
      const res = await jupiter.quoteSell(tokenAddress, amountRaw);
      collectSource(res.source);
      rows.push(stressRowFromQuote(targetUsd, res.value, decimals, marketPriceUsd, solPriceUsd));
    } catch (err) {
      rows.push({
        targetUsd,
        sellAmountUi: sellUi,
        status: "error",
        routeLabels: [],
        hops: 0,
        priceImpactPct: null,
        impliedPriceUsd: null,
        shortfallPct: null,
        outAmountSol: null,
        outAmountUsd: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return summarizeStress(rows, marketPriceUsd);
}
