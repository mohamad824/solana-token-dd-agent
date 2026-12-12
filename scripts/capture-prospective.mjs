#!/usr/bin/env node
/**
 * Prospective validation capture (pre-registered cohort, verdicts locked
 * before outcomes are known). See docs/prospective-validation.md.
 *
 *   npm run build
 *   node scripts/capture-prospective.mjs [--target 40] [--out data/prospective/capture-2026-12-13.jsonl]
 *   node scripts/capture-prospective.mjs --select-only   # print cohort, no DD, no writes
 *
 * Keyless only: GeckoTerminal public API (no COINGECKO_API_KEY is read, even
 * if present in the environment) + public Solana RPC + Jupiter quote API.
 * The Analyst+ megafilter feed requires a pro-plan key, so the keyless
 * discovery surface is new_pools + trending_pools; that limitation is
 * recorded in the capture header and the methodology doc.
 *
 * Cohort selection (fixed before any outcome is known):
 *   - Feeds: GET /networks/solana/new_pools pages 1-4 and
 *     /networks/solana/trending_pools pages 1-5 (GeckoTerminal, keyless).
 *   - Eligible: discovery pool age <= 72h at selection time, reserve >= $50,
 *     candidate mint is not WSOL/USDC/USDT; deduplicated by mint keeping the
 *     deepest-reserve pool.
 *   - Stratified by discovery-pool reserve into 5 buckets
 *     (<$1k, $1-5k, $5-25k, $25-100k, >=$100k) so the cohort is not one
 *     liquidity class; up to ceil(target/5) per bucket, chosen in
 *     sha256(mint) order (deterministic, no hand-picking). Unfilled bucket
 *     slots are backfilled from the remaining eligible pool, same order.
 *   - Every selected token gets one append-only JSONL record, including
 *     analysis failures (recorded as failures, never silently dropped).
 *   - Hash chain: each record carries prevHash and
 *     hash = sha256(prevHash + "\n" + JSON.stringify(record without hash)).
 *     Genesis prevHash = sha256("prospective-capture genesis 2026-12-13").
 *
 * This records validation verdicts (risk score vs the pre-registered
 * threshold 50). It is not a price prediction and touches no wallet.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runDueDiligence } from "../dist/core/analyze.js";
import { MarketDataProvider } from "../dist/core/coingecko.js";
import { JupiterClient } from "../dist/core/jupiter.js";
import { SolanaRpc } from "../dist/core/solana.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GT_BASE = "https://api.geckoterminal.com/api/v2";
const QUOTE_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // WSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
const BUCKETS = [
  { name: "lt-1k", min: 50, max: 1_000 },
  { name: "1k-5k", min: 1_000, max: 5_000 },
  { name: "5k-25k", min: 5_000, max: 25_000 },
  { name: "25k-100k", min: 25_000, max: 100_000 },
  { name: "gte-100k", min: 100_000, max: Infinity },
];
const MAX_POOL_AGE_HOURS = 72;
const MIN_RESERVE_USD = 50;
const RISK_THRESHOLD = 50;

const args = process.argv.slice(2);
const argVal = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const target = Number(argVal("--target", "40"));
const paceMs = Number(argVal("--pace-ms", "2600"));
const selectOnly = args.includes("--select-only");
const outPath = join(root, argVal("--out", "data/prospective/capture-2026-12-13.jsonl"));

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/* --- GeckoTerminal pacing: serialize + min interval + 429 backoff ------- */
/* Installed as a global fetch wrapper so the DD pipeline's own keyless     */
/* calls are paced too, not just discovery. Other hosts pass through.      */
const rawFetch = globalThis.fetch;
let gtQueue = Promise.resolve();
let lastGtAt = 0;
let gtCalls = 0;
let gt429s = 0;
function pacedGtFetch(url, init) {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      const wait = Math.max(0, lastGtAt + paceMs - Date.now());
      if (wait > 0) await sleep(wait);
      lastGtAt = Date.now();
      gtCalls++;
      const res = await rawFetch(url, init);
      if (res.status !== 429 || attempt >= 4) return res;
      gt429s++;
      const retryAfter = Number(res.headers.get("retry-after"));
      const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 15_000 * 2 ** attempt;
      console.error(`  [pace] GeckoTerminal 429, backing off ${Math.round(backoff / 1000)}s (attempt ${attempt + 1})`);
      await sleep(backoff);
    }
  };
  const p = gtQueue.then(run, run);
  gtQueue = p.catch(() => {});
  return p;
}
globalThis.fetch = (url, init) => {
  const u = typeof url === "string" ? url : url?.url ?? "";
  return u.startsWith(GT_BASE) ? pacedGtFetch(u, init) : rawFetch(url, init);
};

async function gtGet(path) {
  const res = await fetch(`${GT_BASE}${path}`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`GET ${path} -> HTTP ${res.status}`);
  return res.json();
}

function parsePools(body, feed) {
  const out = [];
  for (const p of body?.data ?? []) {
    const rel = p.relationships ?? {};
    const strip = (id) => (id ? String(id).replace(/^solana_/, "") : null);
    const base = strip(rel.base_token?.data?.id);
    const quote = strip(rel.quote_token?.data?.id);
    const mint = base && !QUOTE_MINTS.has(base) ? base : quote;
    if (!mint || QUOTE_MINTS.has(mint)) continue;
    const a = p.attributes ?? {};
    out.push({
      mint,
      poolName: a.name ?? "",
      poolAddress: a.address ?? "",
      dexId: rel.dex?.data?.id ?? null,
      reserveUsd: num(a.reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      poolCreatedAt: a.pool_created_at ?? null,
      feed,
    });
  }
  return out;
}

async function discover() {
  const feeds = [
    ...[1, 2, 3, 4].map((page) => ({ path: `/networks/solana/new_pools?page=${page}`, feed: "new" })),
    ...[1, 2, 3, 4, 5].map((page) => ({ path: `/networks/solana/trending_pools?page=${page}`, feed: "trending" })),
  ];
  const raw = [];
  const feedStats = [];
  for (const f of feeds) {
    try {
      const body = await gtGet(f.path);
      const pools = parsePools(body, f.feed);
      raw.push(...pools);
      feedStats.push({ endpoint: `GET ${f.path}`, pools: pools.length, retrievedAt: new Date().toISOString() });
      console.error(`[discover] ${f.path}: ${pools.length} pools`);
    } catch (err) {
      feedStats.push({ endpoint: `GET ${f.path}`, error: String(err?.message ?? err), retrievedAt: new Date().toISOString() });
      console.error(`[discover] ${f.path} FAILED: ${err?.message ?? err}`);
    }
  }
  return { raw, feedStats };
}

function selectCohort(raw, selectionAt) {
  const byMint = new Map();
  for (const c of raw) {
    const prev = byMint.get(c.mint);
    if (!prev || (c.reserveUsd ?? 0) > (prev.reserveUsd ?? 0)) byMint.set(c.mint, c);
  }
  const eligible = [];
  const excluded = { tooOld: 0, reserveTooLow: 0, undated: 0 };
  for (const c of byMint.values()) {
    const createdMs = c.poolCreatedAt ? new Date(c.poolCreatedAt).getTime() : NaN;
    if (!Number.isFinite(createdMs)) { excluded.undated++; continue; }
    const ageHours = (selectionAt.getTime() - createdMs) / 3_600_000;
    if (ageHours > MAX_POOL_AGE_HOURS || ageHours < 0) { excluded.tooOld++; continue; }
    if ((c.reserveUsd ?? 0) < MIN_RESERVE_USD) { excluded.reserveTooLow++; continue; }
    const bucket = BUCKETS.find((b) => c.reserveUsd >= b.min && c.reserveUsd < b.max);
    eligible.push({ ...c, poolAgeHoursAtSelection: ageHours, bucket: bucket.name, sortKey: sha256(c.mint) });
  }
  const perBucket = Math.ceil(target / BUCKETS.length);
  const chosen = [];
  const chosenMints = new Set();
  const bucketStats = {};
  for (const b of BUCKETS) {
    const inBucket = eligible.filter((c) => c.bucket === b.name).sort((x, y) => x.sortKey.localeCompare(y.sortKey));
    bucketStats[b.name] = { eligible: inBucket.length, taken: 0 };
    for (const c of inBucket.slice(0, perBucket)) {
      chosen.push(c); chosenMints.add(c.mint); bucketStats[b.name].taken++;
    }
  }
  if (chosen.length < target) {
    const rest = eligible.filter((c) => !chosenMints.has(c.mint)).sort((x, y) => x.sortKey.localeCompare(y.sortKey));
    for (const c of rest.slice(0, target - chosen.length)) {
      chosen.push({ ...c, backfill: true }); chosenMints.add(c.mint); bucketStats[c.bucket].taken++;
    }
  }
  // Stable capture order: bucket order, then sha256(mint).
  const bucketIdx = new Map(BUCKETS.map((b, i) => [b.name, i]));
  chosen.sort((x, y) => bucketIdx.get(x.bucket) - bucketIdx.get(y.bucket) || x.sortKey.localeCompare(y.sortKey));
  return { cohort: chosen.slice(0, target), eligibleCount: eligible.length, uniqueMints: byMint.size, excluded, bucketStats };
}

function recordFromReport(candidate, report, capturedAt) {
  const pools = report.pools?.value ?? [];
  const poolSum = pools.length ? pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0) : null;
  const totalReserveUsd = report.market?.value.totalReserveUsd ?? null;
  const ddLiquidityUsd = poolSum !== null && totalReserveUsd !== null ? Math.max(poolSum, totalReserveUsd) : (poolSum ?? totalReserveUsd);
  // Minutes-old tokens can have no indexed pools/reserve in the DD read yet;
  // fall back to the discovery pool reserve so the record always carries a
  // capture-time liquidity baseline for the >=90%-fall outcome clause.
  const liquidityUsd = ddLiquidityUsd ?? candidate.reserveUsd;
  const liquiditySource = ddLiquidityUsd !== null ? "dd-report" : "discovery-pool-fallback";
  const oldestPoolCreatedAt = pools.map((p) => p.createdAt).filter(Boolean).sort()[0] ?? candidate.poolCreatedAt;
  const topPool = pools[0] ?? null;
  return {
    type: "capture",
    status: "analyzed",
    mint: candidate.mint,
    symbol: report.token.value.symbol,
    name: report.token.value.name,
    capturedAtUtc: capturedAt,
    reportGeneratedAtUtc: report.generatedAt,
    verdict: report.risk.score >= RISK_THRESHOLD ? "predicted-rug/dead" : "predicted-surviving",
    riskThreshold: RISK_THRESHOLD,
    riskScore: report.risk.score,
    riskBand: report.risk.band,
    riskConfidence: report.risk.confidence,
    momentumScore: report.momentum.score,
    momentumBand: report.momentum.band,
    sellability: report.sellability?.value.status ?? "unknown",
    liquidityUsd,
    liquiditySource,
    totalReserveUsd,
    topPoolReserveUsd: topPool?.reserveUsd ?? candidate.reserveUsd,
    volume24hUsd: report.market?.value.volume24hUsd ?? topPool?.volume24hUsd ?? candidate.volume24hUsd,
    priceUsd: report.market?.value.priceUsd ?? null,
    fdvUsd: report.market?.value.fdvUsd ?? null,
    holderCount: report.holders?.value.count ?? null,
    poolCount: pools.length,
    discovery: {
      feed: candidate.feed,
      poolAddress: candidate.poolAddress,
      poolName: candidate.poolName,
      dexId: candidate.dexId,
      poolCreatedAt: candidate.poolCreatedAt,
      poolAgeHoursAtSelection: candidate.poolAgeHoursAtSelection,
      reserveBucket: candidate.bucket,
      backfill: candidate.backfill === true,
    },
    oldestPoolCreatedAt,
    oldestPoolAgeHours: oldestPoolCreatedAt ? (new Date(capturedAt).getTime() - new Date(oldestPoolCreatedAt).getTime()) / 3_600_000 : null,
    redFlags: report.risk.redFlags,
    dataGaps: report.dataGaps.map((g) => g.section),
    sources: [...new Set(report.sources.map((s) => s.provider))],
    providerMode: report.providerMode,
  };
}

async function main() {
  if (!selectOnly && existsSync(outPath)) {
    console.error(`Refusing to overwrite existing capture file: ${outPath} (append-only; move it aside deliberately if re-capturing)`);
    process.exit(2);
  }
  const selectionAt = new Date();
  const { raw, feedStats } = await discover();
  const { cohort, eligibleCount, uniqueMints, excluded, bucketStats } = selectCohort(raw, selectionAt);
  console.error(
    `[select] ${raw.length} pools, ${uniqueMints} unique mints, ${eligibleCount} eligible ` +
    `(excluded: tooOld=${excluded.tooOld} reserveTooLow=${excluded.reserveTooLow} undated=${excluded.undated}), cohort=${cohort.length}`,
  );
  console.error(`[select] buckets: ${JSON.stringify(bucketStats)}`);
  if (selectOnly) {
    for (const c of cohort) {
      console.log(`${c.bucket}\t$${Math.round(c.reserveUsd)}\tage=${c.poolAgeHoursAtSelection.toFixed(1)}h\t${c.feed}\t${c.poolName}\t${c.mint}`);
    }
    return;
  }
  if (cohort.length < 30) {
    console.error(`Cohort too small (${cohort.length} < 30); not writing a capture. Widen feeds/age and re-run.`);
    process.exit(3);
  }

  mkdirSync(dirname(outPath), { recursive: true });
  let prevHash = sha256("prospective-capture genesis 2026-12-13");
  const appendRecord = (rec) => {
    const withPrev = { ...rec, prevHash };
    const hash = sha256(`${prevHash}\n${JSON.stringify(withPrev)}`);
    appendFileSync(outPath, `${JSON.stringify({ ...withPrev, hash })}\n`);
    prevHash = hash;
    return hash;
  };

  const captureStartedAt = new Date().toISOString();
  appendRecord({
    type: "header",
    cohort: "prospective-2026-12-13",
    captureStartedAtUtc: captureStartedAt,
    selectionAtUtc: selectionAt.toISOString(),
    target,
    cohortSize: cohort.length,
    criteria: {
      feeds: feedStats,
      maxPoolAgeHours: MAX_POOL_AGE_HOURS,
      minReserveUsd: MIN_RESERVE_USD,
      reserveBuckets: BUCKETS.map((b) => ({ name: b.name, min: b.min, max: b.max === Infinity ? null : b.max })),
      perBucketCap: Math.ceil(target / BUCKETS.length),
      withinBucketOrder: "sha256(mint) ascending (deterministic, no hand-picking)",
      dedupe: "by mint, deepest-reserve pool kept",
      excludedQuoteMints: [...QUOTE_MINTS],
      eligibleCount,
      uniqueMints,
      excluded,
      bucketStats,
    },
    dataSources: [
      "GeckoTerminal public API (keyless) — discovery + market data",
      "Solana mainnet public RPC — mint/holders/LP/simulation reads",
      "Jupiter quote API (keyless) — sell-route check inside DD pipeline",
    ],
    megafilterNote: "Analyst+ megafilter requires a pro-plan CoinGecko key; keyless capture uses new_pools + trending_pools instead.",
    riskThreshold: RISK_THRESHOLD,
    verdictMeaning: "predicted-rug/dead = riskScore >= 50 at capture; a validation verdict to be scored against the pre-registered outcome definition in docs/prospective-validation.md, not a price prediction.",
    evaluation: "scripts/evaluate-prospective.mjs on 2026-12-14 (interim, ~24h) and 2026-12-15 (primary, ~48h) WIB; see docs/prospective-validation.md",
  });

  // Keyless by construction: no apiKey is passed, env keys are never read.
  const provider = new MarketDataProvider({});
  const rpc = new SolanaRpc(undefined);
  const jupiter = new JupiterClient();
  let analyzed = 0;
  let failed = 0;
  for (let i = 0; i < cohort.length; i++) {
    const c = cohort[i];
    const capturedAt = new Date().toISOString();
    try {
      const report = await runDueDiligence(provider, rpc, c.mint, { jupiter });
      const rec = recordFromReport(c, report, capturedAt);
      appendRecord(rec);
      analyzed++;
      console.error(`[${i + 1}/${cohort.length}] ${rec.symbol ?? c.poolName} risk=${rec.riskScore} (${rec.riskBand}) momentum=${rec.momentumScore} sell=${rec.sellability} liq=$${rec.liquidityUsd === null ? "n/a" : Math.round(rec.liquidityUsd)}`);
    } catch (err) {
      failed++;
      appendRecord({
        type: "capture",
        status: "analysis-failed",
        mint: c.mint,
        symbol: null,
        name: c.poolName,
        capturedAtUtc: capturedAt,
        verdict: null,
        riskThreshold: RISK_THRESHOLD,
        riskScore: null,
        momentumScore: null,
        sellability: null,
        liquidityUsd: c.reserveUsd,
        volume24hUsd: c.volume24hUsd,
        discovery: {
          feed: c.feed, poolAddress: c.poolAddress, poolName: c.poolName, dexId: c.dexId,
          poolCreatedAt: c.poolCreatedAt, poolAgeHoursAtSelection: c.poolAgeHoursAtSelection,
          reserveBucket: c.bucket, backfill: c.backfill === true,
        },
        failureReason: String(err?.message ?? err),
        sources: ["GeckoTerminal public API (keyless) — discovery"],
        providerMode: "geckoterminal-mirror",
      });
      console.error(`[${i + 1}/${cohort.length}] ${c.poolName} ANALYSIS FAILED: ${err?.message ?? err}`);
    }
  }

  const finishedAt = new Date().toISOString();
  const finalHash = appendRecord({
    type: "footer",
    captureFinishedAtUtc: finishedAt,
    cohortSize: cohort.length,
    analyzed,
    analysisFailed: failed,
    geckoTerminalCalls: gtCalls,
    geckoTerminal429s: gt429s,
    paceMs,
  });
  writeFileSync(
    join(dirname(outPath), "capture-2026-12-13.summary.json"),
    `${JSON.stringify({ captureStartedAtUtc: captureStartedAt, captureFinishedAtUtc: finishedAt, cohortSize: cohort.length, analyzed, analysisFailed: failed, finalHash, bucketStats, eligibleCount, uniqueMints, excluded }, null, 2)}\n`,
  );
  console.error(`[done] ${analyzed} analyzed, ${failed} failed, GT calls=${gtCalls} 429s=${gt429s}, final hash ${finalHash}`);
  console.log(outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
