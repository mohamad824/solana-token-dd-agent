/**
 * Momentum-proxy backtest (v2, P4) over the 20 validation fixtures'
 * daily OHLCV candles. Fully offline.
 *
 *   npm run build && npm run backtest
 *
 * IMPORTANT: this evaluates an OHLCV proxy signal (volume acceleration +
 * range position, computable point-in-time), NOT the momentum score —
 * the score's inputs (buyer windows, holder inflow, trade pressure)
 * have no point-in-time history in current fixtures. Results must not
 * be cited as momentum-score performance, and no predictive claim is
 * made. 1h/6h horizons are unavailable on daily candles and are
 * reported as such, never interpolated.
 *
 * Costs: 25 bps fee + 50 bps slippage per side (assumptions, stated).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { backtestSignal, ohlcvProxySignal } from "../dist/core/backtest.js";
import { runDueDiligence } from "../dist/core/analyze.js";
import { providerFromEnv } from "../dist/core/coingecko.js";
import { loadFixturesFromDir, validationFixturesDir } from "../dist/core/fixtures.js";
import { JupiterClient } from "../dist/core/jupiter.js";
import { SolanaRpc } from "../dist/core/solana.js";

const dir = validationFixturesDir();
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

const fmt = (x) => (x === null || x === undefined ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(2)}%`);
const pooled = new Map(); // label -> {signals, weighted sums...} recomputed from per-token means is wrong; pool raw via re-running aggregated below

// Pool by concatenating per-token horizon stats weighted by signal count.
const agg = new Map();
let tokensWithCandles = 0;
for (const t of manifest.tokens) {
  const fx = loadFixturesFromDir(join(dir, t.dir));
  const report = await runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), t.address, {
    jupiter: new JupiterClient(fx.jupiter),
  });
  const candles = report.ohlcv?.value ?? [];
  if (candles.length < 10) continue;
  tokensWithCandles++;
  for (const r of backtestSignal(candles, ohlcvProxySignal)) {
    if (!agg.has(r.label)) agg.set(r.label, { available: r.available, reason: r.unavailableReason, signals: 0, net: 0, mae: 0, mfe: 0, wins: 0, baseline: 0, baselineN: 0 });
    const a = agg.get(r.label);
    if (!r.available) continue;
    a.signals += r.signals;
    if (r.meanNetReturnPct !== null) a.net += r.meanNetReturnPct * r.signals;
    if (r.meanMaePct !== null) a.mae += r.meanMaePct * r.signals;
    if (r.meanMfePct !== null) a.mfe += r.meanMfePct * r.signals;
    if (r.winRatePct !== null) a.wins += (r.winRatePct / 100) * r.signals;
    if (r.baselineMeanNetReturnPct !== null) {
      a.baseline += r.baselineMeanNetReturnPct;
      a.baselineN++;
    }
  }
}
void pooled;

console.log(`OHLCV proxy-signal backtest — ${tokensWithCandles} tokens with ≥10 daily candles (of ${manifest.tokens.length} labeled)`);
console.log("Signal: volume ≥1.5× prior-7d average AND price in lower half of trailing-30d range (point-in-time).");
console.log("Costs assumed: 25 bps fee + 50 bps slippage per side. Baseline: always-in over the same windows.\n");
console.log("| Horizon | Signals | Mean net return | Win rate | Mean MAE | Mean MFE | Baseline mean net |");
console.log("|---|---|---|---|---|---|---|");
for (const [label, a] of agg) {
  if (!a.available) {
    console.log(`| ${label} | — | unavailable: ${a.reason} | | | | |`);
    continue;
  }
  const div = (x) => (a.signals ? x / a.signals : null);
  console.log(
    `| ${label} | ${a.signals} | ${fmt(div(a.net))} | ${a.signals ? ((a.wins / a.signals) * 100).toFixed(1) + "%" : "n/a"} | ${fmt(div(a.mae))} | ${fmt(div(a.mfe))} | ${fmt(a.baselineN ? a.baseline / a.baselineN : null)} |`,
  );
}
console.log(
  "\nInterpretation limits: daily candles over a 30d window per token, in-sample, proxy signal (not the momentum score), " +
    "survivor-heavy token set. This is belum terbukti as predictive evidence; it only proves the evaluator runs point-in-time without look-ahead.",
);
