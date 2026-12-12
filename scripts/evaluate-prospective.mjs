#!/usr/bin/env node
/**
 * Prospective validation evaluation — scores the locked capture verdicts
 * against the pre-registered outcome definition in
 * docs/prospective-validation.md. Run on 2026-12-14 (interim, ~24h) and
 * 2026-12-15 (primary, ~48h) WIB.
 *
 *   node scripts/evaluate-prospective.mjs [--capture data/prospective/capture-2026-12-13.jsonl]
 *   node scripts/evaluate-prospective.mjs --dry-run   # label against CURRENT state; NOT a result
 *   node scripts/evaluate-prospective.mjs --verify-only
 *   node scripts/evaluate-prospective.mjs --out data/prospective/evaluation-2026-12-15.json
 *
 * Keyless only: GeckoTerminal public API (paced, 429 backoff) for reserve /
 * volume, Jupiter quote API for the sell-route check. No wallet, no signing,
 * no price prediction — this labels whether a live, sellable market still
 * exists at evaluation time.
 *
 * Pre-registered label (docs/prospective-validation.md, fixed before
 * outcomes were known). A token is rug/dead at evaluation if ANY holds:
 *   1. not found on GeckoTerminal (404) or no indexed pools;
 *   2. total reserve < $500;
 *   3. reserve fell >= 90% from capture AND reserve < $5,000;
 *   4. 24h volume < $100 AND reserve < $2,000;
 *   5. no Jupiter sell route for ~$10 equivalent AND
 *      (reserve < $2,000 OR 24h volume < $500).
 * Otherwise surviving. If GeckoTerminal cannot be read after retries the
 * token is indeterminate: excluded from the confusion matrix and reported.
 * A Jupiter network error is "route unknown", never "no route".
 * Predicted rug/dead = capture riskScore >= 50 (same threshold as the
 * retrospective validation). Analysis-failed captures have no verdict and
 * are excluded from the matrix, reported separately.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JupiterClient } from "../dist/core/jupiter.js";
import { computeConfusion } from "../dist/core/stats.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GT_BASE = "https://api.geckoterminal.com/api/v2";
const RISK_THRESHOLD = 50;

const args = process.argv.slice(2);
const argVal = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const capturePath = join(root, argVal("--capture", "data/prospective/capture-2026-12-13.jsonl"));
const outPath = argVal("--out", null) ? join(root, argVal("--out", null)) : null;
const dryRun = args.includes("--dry-run");
const verifyOnly = args.includes("--verify-only");
const paceMs = Number(argVal("--pace-ms", "2600"));
const limit = Number(argVal("--limit", "0")) || Infinity;

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function readCapture(path) {
  const lines = readFileSync(path, "utf8").split("\n").filter((l) => l.trim().length > 0);
  const records = lines.map((l, i) => {
    try { return JSON.parse(l); } catch { throw new Error(`capture line ${i + 1} is not valid JSON`); }
  });
  let prevHash = sha256("prospective-capture genesis 2026-12-13");
  for (let i = 0; i < records.length; i++) {
    const { hash, ...rest } = records[i];
    if (rest.prevHash !== prevHash) throw new Error(`hash chain broken at line ${i + 1}: prevHash mismatch`);
    const expect = sha256(`${prevHash}\n${JSON.stringify(rest)}`);
    if (hash !== expect) throw new Error(`hash chain broken at line ${i + 1}: hash mismatch`);
    prevHash = hash;
  }
  return { records, finalHash: prevHash };
}

/* --- paced keyless GeckoTerminal reads ---------------------------------- */
let lastGtAt = 0;
async function gtGet(path) {
  for (let attempt = 0; ; attempt++) {
    const wait = Math.max(0, lastGtAt + paceMs - Date.now());
    if (wait > 0) await sleep(wait);
    lastGtAt = Date.now();
    const res = await fetch(`${GT_BASE}${path}`, { headers: { accept: "application/json" } });
    if (res.status === 429 && attempt < 4) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 15_000 * 2 ** attempt;
      console.error(`  [pace] GeckoTerminal 429, backing off ${Math.round(backoff / 1000)}s`);
      await sleep(backoff);
      continue;
    }
    if (res.status === 404) return { notFound: true };
    if (!res.ok) throw new Error(`GET ${path} -> HTTP ${res.status}`);
    return { body: await res.json() };
  }
}

async function currentState(mint) {
  const token = await gtGet(`/networks/solana/tokens/${mint}`);
  if (token.notFound) return { found: false };
  const a = token.body?.data?.attributes ?? {};
  const poolsRes = await gtGet(`/networks/solana/tokens/${mint}/pools?page=1`);
  const pools = poolsRes.notFound ? [] : (poolsRes.body?.data ?? []);
  const poolSum = pools.reduce((s, p) => s + (num(p.attributes?.reserve_in_usd) ?? 0), 0);
  const totalReserveUsd = num(a.total_reserve_in_usd);
  const reserveUsd = pools.length && totalReserveUsd !== null ? Math.max(poolSum, totalReserveUsd) : (pools.length ? poolSum : totalReserveUsd);
  return {
    found: true,
    symbol: a.symbol ?? null,
    priceUsd: num(a.price_usd),
    decimals: num(a.decimals),
    totalReserveUsd,
    poolCount: pools.length,
    reserveUsd,
    volume24hUsd: num(a.volume_usd?.h24),
  };
}

/** Jupiter sell-route existence for ~$10 equivalent. Unknown on network error. */
async function sellRoute(jupiter, mint, priceUsd, decimals) {
  if (!priceUsd || priceUsd <= 0 || decimals === null) return "unknown";
  const sellUi = 10 / priceUsd;
  const amountRaw = BigInt(Math.max(1, Math.floor(sellUi * 10 ** decimals))).toString();
  try {
    const { value: quote } = await jupiter.quoteSell(mint, amountRaw);
    return quote ? "route" : "no-route";
  } catch {
    return "unknown";
  }
}

function labelOutcome(capture, state, route) {
  const reasons = [];
  if (!state.found || state.poolCount === 0) reasons.push("not-found-or-no-pools");
  const reserve = state.reserveUsd;
  const volume = state.volume24hUsd;
  if (reserve !== null && reserve < 500) reasons.push("reserve<500");
  if (reserve !== null && capture.liquidityUsd > 0 && reserve <= capture.liquidityUsd * 0.1 && reserve < 5_000) {
    reasons.push("reserve-fell>=90%-and<5000");
  }
  if (volume !== null && volume < 100 && reserve !== null && reserve < 2_000) reasons.push("volume24h<100-and-reserve<2000");
  if (route === "no-route" && ((reserve !== null && reserve < 2_000) || (volume !== null && volume < 500))) {
    reasons.push("no-sell-route-and-thin");
  }
  return { label: reasons.length ? "rug/dead" : "surviving", reasons };
}

async function main() {
  const { records, finalHash } = readCapture(capturePath);
  const header = records.find((r) => r.type === "header");
  const captures = records.filter((r) => r.type === "capture");
  console.log(`Capture: ${capturePath}`);
  console.log(`Hash chain: OK (${records.length} records, final hash ${finalHash})`);
  console.log(`Cohort: ${captures.length} tokens, captured from ${header?.captureStartedAtUtc ?? "?"}`);
  if (verifyOnly) return;

  const evaluatedAt = new Date().toISOString();
  console.log(`Evaluation at ${evaluatedAt}${dryRun ? " — DRY RUN against current state, NOT a prospective result" : ""}`);
  const jupiter = new JupiterClient();
  const rows = [];
  let indeterminate = 0;
  let noVerdict = 0;
  const todo = captures.slice(0, limit);
  for (let i = 0; i < todo.length; i++) {
    const c = todo[i];
    if (c.status !== "analyzed" || c.riskScore === null) {
      noVerdict++;
      rows.push({ mint: c.mint, symbol: c.symbol, captureRisk: null, predicted: null, label: "no-verdict", reasons: [c.failureReason ?? "analysis-failed"] });
      console.error(`[${i + 1}/${todo.length}] ${c.mint} no capture verdict (excluded)`);
      continue;
    }
    let state;
    try {
      state = await currentState(c.mint);
    } catch (err) {
      indeterminate++;
      rows.push({ mint: c.mint, symbol: c.symbol, captureRisk: c.riskScore, predicted: c.verdict, label: "indeterminate", reasons: [String(err?.message ?? err)] });
      console.error(`[${i + 1}/${todo.length}] ${c.symbol ?? c.mint} INDETERMINATE: ${err?.message ?? err}`);
      continue;
    }
    const route = state.found ? await sellRoute(jupiter, c.mint, state.priceUsd, state.decimals) : "no-route";
    const { label, reasons } = labelOutcome(c, state, route);
    const ageHours = (new Date(evaluatedAt).getTime() - new Date(c.capturedAtUtc).getTime()) / 3_600_000;
    rows.push({
      mint: c.mint, symbol: c.symbol ?? state.symbol, captureRisk: c.riskScore,
      predicted: c.riskScore >= RISK_THRESHOLD ? "predicted-rug/dead" : "predicted-surviving",
      label, reasons, route,
      captureLiquidityUsd: c.liquidityUsd, reserveUsd: state.reserveUsd,
      volume24hUsd: state.volume24hUsd, poolCount: state.poolCount,
      hoursSinceCapture: Math.round(ageHours * 10) / 10,
    });
    console.error(`[${i + 1}/${todo.length}] ${c.symbol ?? c.mint} risk=${c.riskScore} -> ${label}${reasons.length ? ` (${reasons.join(", ")})` : ""} reserve=$${state.reserveUsd === null ? "n/a" : Math.round(state.reserveUsd)} vol24h=$${state.volume24hUsd === null ? "n/a" : Math.round(state.volume24hUsd)} route=${route}`);
  }

  const scored = rows
    .filter((r) => r.label === "rug/dead" || r.label === "surviving")
    .map((r) => ({ label: r.label === "rug/dead" ? "rug/dead" : "established", riskScore: r.captureRisk }));
  const cm = computeConfusion(scored, RISK_THRESHOLD);
  const fmt = (x) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
  console.log("");
  console.log(`| Token | Capture risk | Predicted | Outcome${dryRun ? " (dry-run)" : ""} | Reserve now | Vol 24h | Route |`);
  console.log(`|---|---|---|---|---|---|---|`);
  for (const r of rows) {
    console.log(`| ${r.symbol ?? r.mint.slice(0, 8)} | ${r.captureRisk ?? "n/a"} | ${r.predicted ?? "—"} | ${r.label}${r.reasons?.length ? ` (${r.reasons.join(", ")})` : ""} | ${r.reserveUsd == null ? "n/a" : `$${Math.round(r.reserveUsd)}`} | ${r.volume24hUsd == null ? "n/a" : `$${Math.round(r.volume24hUsd)}`} | ${r.route ?? "—"} |`);
  }
  console.log("");
  console.log(`### Prospective confusion matrix at risk threshold ${RISK_THRESHOLD}${dryRun ? " (DRY RUN — labels are current state, not the 14/15 Dec outcome)" : ""}`);
  console.log(`|  | Actual rug/dead | Actual surviving |`);
  console.log(`|---|---|---|`);
  console.log(`| **Predicted rug (≥${RISK_THRESHOLD})** | TP ${cm.tp} | FP ${cm.fp} |`);
  console.log(`| **Predicted surviving (<${RISK_THRESHOLD})** | FN ${cm.fn} | TN ${cm.tn} |`);
  console.log(`Precision ${fmt(cm.precision)} · Recall ${fmt(cm.recall)} · F1 ${fmt(cm.f1)} · False-positive rate ${fmt(cm.falsePositiveRate)} · Accuracy ${fmt(cm.accuracy)} (scored n=${scored.length}, indeterminate=${indeterminate}, no-verdict=${noVerdict})`);

  if (outPath) {
    writeFileSync(outPath, `${JSON.stringify({
      evaluatedAtUtc: evaluatedAt, dryRun, capturePath, captureFinalHash: finalHash,
      riskThreshold: RISK_THRESHOLD, confusion: cm, scored: scored.length, indeterminate, noVerdict, rows,
    }, null, 2)}\n`);
    console.log(`Wrote ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
