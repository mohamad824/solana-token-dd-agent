/**
 * Dataset checker (v2, P1): validates fixtures/validation/manifest.json
 * against the v2 schema rules and reports class counts + gap to the
 * 500-token target. Offline; reads only the manifest.
 *
 *   npm run dataset:check
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validationFixturesDir } from "../dist/core/fixtures.js";

const TARGET = 500;
const CLASSES = ["successful", "rug/collapsed", "dead", "surviving-low-liquidity"];
const CLASS_TO_LABEL = {
  successful: "established",
  "surviving-low-liquidity": "established",
  "rug/collapsed": "rug/dead",
  dead: "rug/dead",
};
const REQUIRED = ["slug", "address", "dir", "label", "outcomeClass", "justification", "labelSource", "recordedAt"];
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const dir = validationFixturesDir();
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const errors = [];
const counts = Object.fromEntries(CLASSES.map((c) => [c, 0]));
const seen = new Set();

for (const t of manifest.tokens ?? []) {
  for (const f of REQUIRED) {
    if (!t[f] || (typeof t[f] === "string" && t[f].trim() === "")) errors.push(`${t.slug ?? "?"}: missing required field ${f}`);
  }
  if (t.address && !ADDRESS_RE.test(t.address)) errors.push(`${t.slug}: address is not a Solana address`);
  if (t.slug && seen.has(t.slug)) errors.push(`${t.slug}: duplicate slug`);
  seen.add(t.slug);
  if (t.outcomeClass && !CLASSES.includes(t.outcomeClass)) errors.push(`${t.slug}: unknown outcomeClass ${t.outcomeClass}`);
  if (t.outcomeClass && CLASS_TO_LABEL[t.outcomeClass] && t.label !== CLASS_TO_LABEL[t.outcomeClass]) {
    errors.push(`${t.slug}: label ${t.label} inconsistent with outcomeClass ${t.outcomeClass}`);
  }
  if (t.justification && t.justification.length < 20) errors.push(`${t.slug}: justification too short to verify`);
  if (counts[t.outcomeClass] !== undefined) counts[t.outcomeClass]++;
}

const n = manifest.tokens?.length ?? 0;
console.log(`Labeled tokens: ${n} / ${TARGET} target (gap ${Math.max(0, TARGET - n)})`);
for (const c of CLASSES) console.log(`  ${c}: ${counts[c]}`);
if (counts["surviving-low-liquidity"] === 0) {
  console.log("  ⚠️ surviving-low-liquidity class is empty — precision on this set is optimistic (see docs/dataset.md)");
}
if (errors.length) {
  console.error(`\n${errors.length} schema error(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("Schema check: PASS (all entries carry verifiable-label fields)");
