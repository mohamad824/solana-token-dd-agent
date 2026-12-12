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
import { chronologicalSplit, computeConfusion, median, peakDrawdownPct, range } from "../dist/core/stats.js";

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
    outcomeClass: t.outcomeClass ?? null,
    // Chronological-split event time: oldest indexed pool creation.
    eventTime: (report.pools?.value ?? []).map((p) => p.createdAt).filter(Boolean).sort()[0] ?? null,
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
console.log(
  `\nPrecision ${fmt(cm.precision)} · Recall ${fmt(cm.recall)} · F1 ${fmt(cm.f1)} · False-positive rate ${fmt(cm.falsePositiveRate)} · Specificity ${fmt(cm.specificity)} · Accuracy ${fmt(cm.accuracy)} (n=${rows.length}).`,
);

// v2 (P1): chronological train/validation/test splits by pool-creation
// time. Ordering leakage is controlled; look-ahead in feature values
// recorded after outcomes were known is NOT — see docs/dataset.md.
const splits = chronologicalSplit(rows);
console.log(`\n### Chronological splits (by oldest pool creation; 60/20/20, never shuffled)`);
for (const [name, part] of [["train", splits.train], ["validation", splits.validation], ["test", splits.test]]) {
  if (!part.length) {
    console.log(`- ${name}: n=0`);
    continue;
  }
  const m = computeConfusion(part, 50);
  console.log(
    `- ${name}: n=${part.length} (${part.map((r) => r.slug).join(", ")}) · precision ${fmt(m.precision)} · recall ${fmt(m.recall)} · F1 ${fmt(m.f1)} · FPR ${fmt(m.falsePositiveRate)} · TP ${m.tp} FP ${m.fp} TN ${m.tn} FN ${m.fn}`,
  );
}
if (splits.undated.length) console.log(`- undated (excluded from splits): ${splits.undated.map((r) => r.slug).join(", ")}`);
console.log(
  "\n⚠️ Features were recorded after outcomes were known (2026-12-11); these metrics describe fit on recorded aftermath data and are belum terbukti as pre-rug predictive accuracy. See docs/dataset.md.",
);

const estMom = rows.filter((r) => r.label === "established").map((r) => r.momentumScore);
const rugMom = rows.filter((r) => r.label === "rug/dead").map((r) => r.momentumScore);
const er = range(estMom);
const rr = range(rugMom);
console.log(
  `\nMomentum separation (descriptive only — momentum is not claimed to predict rugs or returns): established median ${median(estMom)} (range ${er.min}–${er.max}) vs rug/dead median ${median(rugMom)} (range ${rr.min}–${rr.max}).`,
);
