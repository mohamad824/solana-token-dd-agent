/**
 * v2 upgrade tests (P1–P6). All offline: pure functions + recorded
 * fixtures + fake Jupiter fetch. No network, no fabricated labels.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { runDueDiligence } from "../src/core/analyze.js";
import { backtestSignal, candleIntervalSeconds, ohlcvProxySignal } from "../src/core/backtest.js";
import { MarketDataProvider } from "../src/core/coingecko.js";
import { compareReports, renderCompare } from "../src/core/compare.js";
import { loadSampleFixtures, SAMPLE_TOKENS } from "../src/core/fixtures.js";
import { JupiterClient, type JupiterQuote } from "../src/core/jupiter.js";
import { renderMemo } from "../src/core/memo.js";
import { DEFAULT_ALERT_CONFIG, diffSnapshotsStructured } from "../src/core/monitor.js";
import { computeDataQuality } from "../src/core/quality.js";
import { runLiquidityStress, stressRowFromQuote, summarizeStress } from "../src/core/stress.js";
import { chronologicalSplit, computeConfusion } from "../src/core/stats.js";
import { SolanaRpc } from "../src/core/solana.js";
import { buildWalletIntel, classifyWallet, detectCoordinatedBursts } from "../src/core/wallet-intel.js";
import type { OhlcvPoint, Snapshot, TradeInfo } from "../src/core/types.js";

/* P1 — stats */
test("v2 stats: F1, false-positive rate, specificity", () => {
  const rows = [
    ...Array.from({ length: 7 }, () => ({ label: "rug/dead" as const, riskScore: 80 })),
    ...Array.from({ length: 3 }, () => ({ label: "rug/dead" as const, riskScore: 40 })),
    ...Array.from({ length: 10 }, () => ({ label: "established" as const, riskScore: 10 })),
  ];
  const cm = computeConfusion(rows, 50);
  assert.equal(cm.precision, 1);
  assert.equal(cm.recall, 0.7);
  assert.ok(Math.abs((cm.f1 ?? 0) - 0.8235) < 0.001);
  assert.equal(cm.falsePositiveRate, 0);
  assert.equal(cm.specificity, 1);
  const withFp = computeConfusion([...rows, { label: "established", riskScore: 90 }], 50);
  assert.ok(Math.abs((withFp.falsePositiveRate ?? 0) - 1 / 11) < 1e-9);
});

test("v2 stats: chronological split is ordered, contiguous, undated excluded", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    eventTime: new Date(Date.UTC(2025, 0, 10 - i)).toISOString(), // reverse order input
    i,
  }));
  rows.push({ eventTime: null as unknown as string, i: 99 });
  const s = chronologicalSplit(rows);
  assert.equal(s.train.length, 6);
  assert.equal(s.validation.length, 2);
  assert.equal(s.test.length, 2);
  assert.equal(s.undated.length, 1);
  const times = [...s.train, ...s.validation, ...s.test].map((r) => r.eventTime);
  assert.deepEqual(times, [...times].sort());
});

/* P3 — stress */
const quote = (inAmount: string, outAmount: string, impact: string, labels: string[]): JupiterQuote => ({
  inputMint: "Mint1111111111111111111111111111111111111",
  outputMint: "So11111111111111111111111111111111111111112",
  inAmount,
  outAmount,
  priceImpactPct: impact,
  routePlan: labels.map((label) => ({ swapInfo: { label, ammKey: "Pool1111111111111111111111111111111111111" } })),
});

test("v2 stress: row math (implied price, shortfall, hops) and no-route", () => {
  // Sell 1000 tokens (6dp) for 0.5 SOL; SOL $200, market $0.11 -> implied $0.10
  const row = stressRowFromQuote(100, quote("1000000000", "500000000", "0.5", ["Raydium"]), 6, 0.11, 200);
  assert.equal(row.status, "quoted");
  assert.equal(row.hops, 1);
  assert.ok(Math.abs((row.impliedPriceUsd ?? 0) - 0.1) < 1e-9);
  assert.ok(Math.abs((row.shortfallPct ?? 0) - 9.0909) < 0.001);
  assert.equal(row.outAmountUsd, 100);
  const none = stressRowFromQuote(1000, null, 6, 0.11, 200);
  assert.equal(none.status, "no-route");
  assert.equal(none.impliedPriceUsd, null);
});

test("v2 stress: runner over fake Jupiter fetch, per-size failure is a row", async () => {
  const fakeFetch = (async (url: string) => {
    const amount = new URL(url).searchParams.get("amount") ?? "0";
    if (Number(amount) > 5_000_000_000) {
      return { status: 400, ok: false, json: async () => ({ error: "No routes found" }) } as Response;
    }
    return {
      status: 200,
      ok: true,
      json: async () => quote(amount, String(Math.floor(Number(amount) / 2000)), "0.1", ["Raydium", "Orca"]),
    } as Response;
  }) as typeof fetch;
  const jupiter = new JupiterClient(undefined, fakeFetch);
  const sources: string[] = [];
  const info = await runLiquidityStress(
    jupiter,
    { tokenAddress: "Mint1111111111111111111111111111111111111", decimals: 6, marketPriceUsd: 0.1, solPriceUsd: 200 },
    (s) => sources.push(s.id),
  );
  assert.equal(info.rows.length, 4);
  assert.deepEqual(info.rows.map((r) => r.targetUsd), [10, 100, 500, 1000]);
  assert.equal(info.rows[3].status, "no-route"); // $1000 = 10k tokens > fake limit
  assert.equal(info.maxRoutedUsd, 500);
  assert.match(info.note, /not guaranteed execution/);
  assert.equal(sources.length, 4);
  const summary = summarizeStress([], null);
  assert.equal(summary.maxRoutedUsd, null);
});

/* P6 — quality / fail-safe */
test("v2 quality: missing critical section marks provisional", () => {
  const q = computeDataQuality(
    [
      { section: "market", present: true, critical: true, source: null },
      { section: "pools", present: false, critical: true, source: null },
      { section: "ohlcv", present: false, critical: false, source: null },
    ],
    "2026-12-12T00:00:00Z",
    [{ section: "Pools", reason: "timeout" }],
  );
  assert.equal(q.provisional, true);
  assert.deepEqual(q.missingCritical, ["pools"]);
  assert.ok(Math.abs(q.completenessPct - 33.3) < 0.01);
  assert.match(q.note, /PROVISIONAL/);
});

/* P2 — wallet intel */
test("v2 wallet-intel: classification needs evidence; no invented exchange labels", () => {
  const dev = "11111111111111111111111111111111";
  assert.equal(classifyWallet(dev, { developerAddress: dev }).kind, "developer");
  const ordinary = classifyWallet("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");
  assert.equal(ordinary.kind, "ordinary-or-unknown");
  const labeled = classifyWallet("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", {
    exchangeLabels: new Map([["DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "test label source"]]),
  });
  assert.equal(labeled.kind, "exchange-labeled");
});

test("v2 wallet-intel: coordinated burst detection + caveat travels with data", () => {
  const t = (wallet: string, minute: number, kind: string): TradeInfo => ({
    blockTimestamp: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
    kind,
    volumeUsd: 100,
    txHash: `tx${wallet}${minute}`,
    fromAddress: wallet,
  });
  const trades = [t("A", 0, "sell"), t("B", 3, "sell"), t("C", 9, "sell"), t("D", 40, "sell"), t("E", 1, "buy")];
  const bursts = detectCoordinatedBursts(trades);
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0].side, "sell");
  assert.deepEqual(bursts[0].wallets.sort(), ["A", "B", "C"]);
  const intel = buildWalletIntel({
    fundingClusters: [{ funder: "DevWallet", wallets: ["A", "B"], funderIsDeveloper: true }],
    walletsChecked: 20,
    developerAddress: "DevWallet",
    trades,
  });
  assert.deepEqual(intel.developerLinkedWallets.sort(), ["A", "B"]);
  assert.match(intel.caveat, /not proof of common ownership/);
});

/* P4 — backtest */
function candles(n: number, fn: (i: number) => Partial<OhlcvPoint>): OhlcvPoint[] {
  return Array.from({ length: n }, (_, i) => ({
    t: 1_700_000_000 + i * 86_400,
    open: 1,
    high: 1.1,
    low: 0.9,
    close: 1,
    volumeUsd: 1000,
    ...fn(i),
  }));
}

test("v2 backtest: horizons, costs, MAE/MFE, baseline, unavailable short horizons", () => {
  const pts = candles(30, (i) => ({ close: 1 + i * 0.01, high: 1 + i * 0.01 + 0.05, low: 1 + i * 0.01 - 0.05 }));
  assert.equal(candleIntervalSeconds(pts), 86_400);
  const results = backtestSignal(pts, () => true, { feeBpsPerSide: 0, slippageBpsPerSide: 0 });
  const h1 = results.find((r) => r.label === "1h")!;
  assert.equal(h1.available, false);
  assert.match(h1.unavailableReason ?? "", /not interpolated/);
  const d1 = results.find((r) => r.label === "24h")!;
  assert.equal(d1.available, true);
  assert.ok(d1.signals > 0);
  assert.ok((d1.meanNetReturnPct ?? 0) > 0); // rising series, zero costs
  assert.ok((d1.meanMaePct ?? 1) <= 0);
  assert.ok((d1.meanMfePct ?? -1) >= 0);
  assert.ok(Math.abs((d1.meanNetReturnPct ?? 0) - (d1.baselineMeanNetReturnPct ?? 0)) < 1e-9); // always-signal == baseline
  const costly = backtestSignal(pts, () => true, { feeBpsPerSide: 500, slippageBpsPerSide: 500 });
  assert.ok((costly.find((r) => r.label === "24h")!.meanNetReturnPct ?? 0) < (d1.meanNetReturnPct ?? 0));
  assert.equal(ohlcvProxySignal(pts.slice(0, 5)), false); // warmup guard
});

/* P5 — monitor */
const snap = (over: Partial<Snapshot>): Snapshot => ({
  at: "2026-12-12T00:00:00Z",
  score: 30,
  band: "moderate",
  momentumScore: 40,
  totalReserveUsd: 100_000,
  priceUsd: 1,
  lpSupplyUi: 1000,
  creatorLpPct: 30,
  topLpHolderPct: 40,
  curveProgressPct: null,
  developerHoldingPct: 10,
  holderCount: 1000,
  top10InvestorPct: 30,
  sellSharePct: 40,
  uniqueSellers: 5,
  ...over,
});

test("v2 monitor: structured alerts incl. dev/holder/sell-pressure; configurable threshold", () => {
  const events = diffSnapshotsStructured(
    snap({}),
    snap({ totalReserveUsd: 70_000, developerHoldingPct: 7, holderCount: 900, sellSharePct: 70, top10InvestorPct: 45 }),
  );
  const kinds = events.map((e) => e.kind);
  for (const k of ["liquidity-drop", "developer-holding-fall", "holder-outflow", "sell-pressure-spike", "concentration-rise"]) {
    assert.ok(kinds.includes(k), `missing ${k}`);
  }
  // Same move under a looser liquidity threshold -> no liquidity alert.
  const loose = diffSnapshotsStructured(snap({}), snap({ totalReserveUsd: 70_000 }), {
    ...DEFAULT_ALERT_CONFIG,
    liquidityDropPct: 50,
  });
  assert.ok(!loose.some((e) => e.kind === "liquidity-drop"));
  // Missing v2 fields skip their checks (no fabricated alerts).
  const legacy = diffSnapshotsStructured(
    snap({ developerHoldingPct: null, holderCount: null }),
    snap({ developerHoldingPct: null, holderCount: null }),
  );
  assert.equal(legacy.length, 0);
});

/* Integration — sample report carries v2 sections, scoring unchanged */
test("v2 integration: sample BONK memo has data-quality + wallet-intel sections", async () => {
  const fx = loadSampleFixtures("bonk");
  const report = await runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS.bonk.address, {
    jupiter: new JupiterClient(fx.jupiter),
  });
  assert.ok(report.dataQuality);
  assert.ok(report.dataQuality!.completenessPct > 0);
  assert.ok(report.walletIntel);
  assert.match(report.walletIntel!.value.caveat, /not proof of common ownership/);
  assert.equal(report.liquidityStress, null); // opt-in only
  const memo = renderMemo(report);
  assert.match(memo, /## Data quality/);
  assert.match(memo, /## Wallet intelligence/);
  assert.match(memo, /Data completeness:/);
});

/* Megafilter feed — Analyst+ only, never fabricated in keyless/sample mode */
test("v2 megafilter: keyless and demo-plan providers refuse; pro-plan parses pools", async () => {
  await assert.rejects(() => new MarketDataProvider({}).getMegafilterPools(1000), /Analyst\+/);
  await assert.rejects(
    () => new MarketDataProvider({ apiKey: "test-key", plan: "demo" }).getMegafilterPools(1000),
    /Analyst\+/,
  );
  const body = {
    data: [
      {
        attributes: { name: "AAA / SOL", address: "PoolAddr111", reserve_in_usd: "50000", pool_created_at: "2026-12-12T00:00:00Z" },
        relationships: {
          base_token: { data: { id: "solana_TokenAddr111" } },
          quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } },
          dex: { data: { id: "raydium" } },
        },
      },
    ],
  };
  const originalFetch = globalThis.fetch;
  let seenUrl = "";
  globalThis.fetch = (async (url: string) => {
    seenUrl = String(url);
    return { status: 200, ok: true, json: async () => body } as Response;
  }) as typeof fetch;
  try {
    const pro = new MarketDataProvider({ apiKey: "test-key", plan: "pro" });
    const { value, source } = await pro.getMegafilterPools(5000);
    assert.match(seenUrl, /pro-api\.coingecko\.com\/api\/v3\/onchain\/pools\/megafilter/);
    assert.match(seenUrl, /networks=solana/);
    assert.match(seenUrl, /reserve_in_usd_min=5000/);
    assert.equal(value.length, 1);
    assert.equal(value[0].tokenAddress, "TokenAddr111");
    assert.equal(value[0].source, "megafilter");
    assert.match(source.endpoint, /megafilter/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

/* Compare mode */
test("compare: BONK vs sketchy sample — relative read, no buy recommendation", async () => {
  const runSample = (name: "bonk" | "sketchy") => {
    const fx = loadSampleFixtures(name);
    return runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS[name].address, {
      jupiter: new JupiterClient(fx.jupiter),
    });
  };
  const result = compareReports(await runSample("bonk"), await runSample("sketchy"));
  assert.ok(result.a.riskScore < result.b.riskScore);
  assert.match(result.verdict, /lower structural risk/);
  assert.match(result.verdict, /not a recommendation to buy/);
  const md = renderCompare(result);
  assert.match(md, /Risk score/);
  assert.match(md, /Sellability \(simulated\)/);
  assert.match(md, /Data quality/);
});
