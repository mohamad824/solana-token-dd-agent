/**
 * Backtests the risk + momentum scorers on the labeled validation set
 * (fixtures/validation/manifest.json) using recorded fixtures — fully offline.
 *
 *   npm run build && npm run validate
 *
 * Prints a markdown table suitable for the README.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runDueDiligence } from "../dist/core/analyze.js";
import { providerFromEnv } from "../dist/core/coingecko.js";
import { loadFixturesFromDir, validationFixturesDir } from "../dist/core/fixtures.js";
import { JupiterClient } from "../dist/core/jupiter.js";
import { SolanaRpc } from "../dist/core/solana.js";

const dir = validationFixturesDir();
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

console.log(`| Token | Label | Risk | Band | Momentum | Sellability | Correct? |`);
console.log(`|---|---|---|---|---|---|---|`);
let correct = 0;
for (const t of manifest.tokens) {
  const fx = loadFixturesFromDir(join(dir, t.dir));
  const report = await runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), t.address, {
    jupiter: new JupiterClient(fx.jupiter),
  });
  const ok = t.label === "established" ? report.risk.score <= 39 : report.risk.score >= 60;
  if (ok) correct++;
  console.log(
    `| ${t.slug.toUpperCase()} | ${t.label} | ${report.risk.score}/100 | ${report.risk.band} | ${report.momentum.score}/100 (${report.momentum.band}) | ${report.sellability?.value.status ?? "n/a"} | ${ok ? "✅" : "❌"} |`,
  );
}
console.log(`\n${correct}/${manifest.tokens.length} correctly classified (established ≤ moderate (≤39), rug/dead ≥ high (≥60)).`);
