/**
 * Backtests the risk + momentum scorers on the labeled validation set
 * (fixtures/validation/manifest.json) using recorded fixtures — fully offline.
 *
 *   npm run build && npm run validate
 *
 * Prints a markdown table (with outcome columns), a confusion matrix at
 * risk threshold 50, and momentum separation stats — suitable for the README.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runDueDiligence } from "../dist/core/analyze.js";
import { providerFromEnv } from "../dist/core/coingecko.js";
import { loadFixturesFromDir, validationFixturesDir } from "../dist/core/fixtures.js";
import { JupiterClient } from "../dist/core/jupiter.js";
import { SolanaRpc } from "../dist/core/solana.js";
import { computeConfusion, median, peakDrawdownPct, range } from "../dist/core/stats.js";

const dir = validationFixturesDir();
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

const usd = (n) =>
  n === null || n === undefined ? "n/a" : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${n.toFixed(2)}`;
const pct = (n) => (n === null || n === undefined ? "n/a" : `${n.toFixed(1)}%`);

const rows = [];
for (const t of manifest.tokens) {
  const fx = loadFixturesFromDir(join(dir, t.dir));
  const report = await runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), t.address, {
    jupiter: new JupiterClient(fx.jupiter),
  });
  const poolSum = report.pools?.value.length ? report.pools.value.reduce((s, p) => s + (p.reserveUsd ?? 0), 0) : null;
  const liquidity =
    poolSum !== null && report.market?.value.totalReserveUsd != null
      ? Math.max(poolSum, report.market.value.totalReserveUsd)
      : (poolSum ?? report.market?.value.totalReserveUsd ?? null);
  rows.push({
    slug: t.slug,
    label: t.label,
    riskScore: report.risk.score,
    band: report.risk.band,
    momentumScore: report.momentum.score,
    momentumBand: report.momentum.band,
    sellability: report.sellability?.value.status ?? "n/a",
    drawdown30d: peakDrawdownPct(report.ohlcv?.value ?? []),
    liquidity,
    lp: report.lp?.value.main
      ? report.lp.value.main.lpMint
        ? `burned ${pct(report.lp.value.main.burnedPct)} · locked ${pct(report.lp.value.main.lockedPct)} · creator ${pct(report.lp.value.main.creatorLpPct)}`
        : report.lp.value.main.kind
      : "n/a",
    correct: t.label === "established" ? report.risk.score <= 39 : report.risk.score >= 60,
  });
}

console.log(`| Token | Label | Risk | Band | Momentum | Sellability | 30d peak→now | Liquidity | LP (main pool) | Correct? |`);
console.log(`|---|---|---|---|---|---|---|---|---|---|`);
for (const r of rows) {
  console.log(
    `| ${r.slug.toUpperCase()} | ${r.label} | ${r.riskScore}/100 | ${r.band} | ${r.momentumScore}/100 (${r.momentumBand}) | ${r.sellability} | ${r.drawdown30d === null ? "n/a" : `−${r.drawdown30d.toFixed(1)}%`} | ${usd(r.liquidity)} | ${r.lp} | ${r.correct ? "✅" : "❌"} |`,
  );
}
const correct = rows.filter((r) => r.correct).length;
console.log(`\n${correct}/${rows.length} correctly classified under the strict bands (established ≤ moderate (≤39), rug/dead ≥ high (≥60)).`);

const cm = computeConfusion(rows, 50);
console.log(`\n### Confusion matrix at risk threshold ${cm.threshold} (predicted rug = risk ≥ ${cm.threshold})`);
console.log(`\n|  | Actual rug/dead | Actual established |`);
console.log(`|---|---|---|`);
console.log(`| **Predicted rug (≥${cm.threshold})** | TP ${cm.tp} | FP ${cm.fp} |`);
console.log(`| **Predicted safe (<${cm.threshold})** | FN ${cm.fn} | TN ${cm.tn} |`);
const fmt = (x) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
console.log(`\nPrecision ${fmt(cm.precision)} · Recall ${fmt(cm.recall)} · Accuracy ${fmt(cm.accuracy)} (n=${rows.length}).`);

const estMom = rows.filter((r) => r.label === "established").map((r) => r.momentumScore);
const rugMom = rows.filter((r) => r.label === "rug/dead").map((r) => r.momentumScore);
const er = range(estMom);
const rr = range(rugMom);
console.log(
  `\nMomentum separation (descriptive only — momentum is not claimed to predict rugs or returns): established median ${median(estMom)} (range ${er.min}–${er.max}) vs rug/dead median ${median(rugMom)} (range ${rr.min}–${rr.max}).`,
);
