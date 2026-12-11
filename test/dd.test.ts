import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  computeConcentration,
  computeEarlyBuyers,
  computePressure,
  diffSnapshots,
  isSolanaAddress,
  labelAccounts,
  runDueDiligence,
  scoreMomentum,
  scoreRisk,
} from "../src/core/analyze.js";
import { MarketDataProvider } from "../src/core/coingecko.js";
import { loadFixturesFromDir, loadSampleFixtures, SAMPLE_TOKENS, validationFixturesDir } from "../src/core/fixtures.js";
import { checkSellability, JupiterClient } from "../src/core/jupiter.js";
import { renderMemo } from "../src/core/memo.js";
import { funderFromTx, isOnCurve, SolanaRpc, type ParsedTx } from "../src/core/solana.js";
import type { DueDiligenceReport, PoolInfo, Sourced, SourceRef, TradeInfo } from "../src/core/types.js";

async function sampleReport(name: "bonk" | "sketchy") {
  const fx = loadSampleFixtures(name);
  return runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS[name].address, {
    jupiter: new JupiterClient(fx.jupiter),
  });
}

const SRC: SourceRef = { id: "S1", provider: "test", endpoint: "test", retrievedAt: "2026-12-11T00:00:00Z" };
function sourced<T>(value: T): Sourced<T> {
  return { value, source: SRC };
}

function emptyWindow() {
  return { volumeUsd: null, buys: null, sells: null, buyers: null, sellers: null, priceChangePct: null };
}

function fakePool(over: Partial<PoolInfo> = {}): PoolInfo {
  return {
    address: "Pool1111111111111111111111111111111111111",
    name: "T / SOL",
    dexId: "raydium",
    reserveUsd: 1_000_000,
    volume24hUsd: 100_000,
    fdvUsd: null,
    marketCapUsd: null,
    priceChange24hPct: null,
    txns24h: { buys: null, sells: null, buyers: null, sellers: null },
    windows: { h1: emptyWindow(), h6: emptyWindow(), h24: emptyWindow() },
    createdAt: "2024-01-01T00:00:00Z",
    baseTokenAddress: null,
    quoteTokenAddress: null,
    ...over,
  };
}

function fakeReport(over: Partial<DueDiligenceReport> = {}): DueDiligenceReport {
  return {
    generatedAt: "2026-12-11T00:00:00Z",
    providerMode: "geckoterminal-mirror",
    network: "solana",
    token: sourced({ address: "X", name: "T", symbol: "T", decimals: 6, imageUrl: null, coingeckoCoinId: null }),
    market: sourced({ priceUsd: 1, fdvUsd: null, marketCapUsd: null, totalReserveUsd: 1_000_000, volume24hUsd: 100_000, totalSupply: 1_000_000 }),
    pools: sourced([fakePool()]),
    holders: sourced({ count: 10_000, top10Pct: 10, pct11to20: null, pct21to40: null, restPct: null, lastUpdated: null }),
    largestAccounts: null,
    security: sourced({
      mintAuthority: "no",
      freezeAuthority: "no",
      isHoneypot: "unknown",
      gtScore: 90,
      gtScoreDetails: null,
      gtVerified: true,
      developerAddress: null,
      developerHoldingPct: null,
      transferFeePct: null,
      permanentDelegate: null,
      hasTransferHook: null,
      defaultAccountFrozen: null,
      tokenProgram: "spl-token",
    }),
    ohlcv: null,
    recentTrades: null,
    comparables: null,
    socials: sourced({ description: null, websites: ["https://example.com"], twitter: null, telegram: null, discord: null, imageUrl: null }),
    walletExposure: null,
    concentration: null,
    sellability: null,
    pressure: null,
    sniper: null,
    momentum: { score: 0, band: "dormant", signals: [], combinedRead: "" },
    risk: { score: 0, band: "low", items: [], redFlags: [], confidence: "high" },
    provenFacts: [],
    unprovenClaims: [],
    dataGaps: [],
    sources: [SRC],
    ...over,
  };
}

test("address validation", () => {
  assert.equal(isSolanaAddress("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"), true);
  assert.equal(isSolanaAddress("BONK"), false);
  assert.equal(isSolanaAddress("0x1234"), false);
});

test("sample BONK: low risk, grounded figures, citations resolve", async () => {
  const r = await sampleReport("bonk");
  assert.equal(r.token.value.symbol?.toLowerCase(), "bonk");
  assert.equal(r.risk.band, "low");
  assert.ok(r.market && (r.market.value.totalReserveUsd ?? 0) > 100_000);
  assert.equal(r.security?.value.mintAuthority, "no");
  assert.equal(r.security?.value.freezeAuthority, "no");
  assert.ok((r.holders?.value.top10Pct ?? 0) > 0);
  // Every source id cited in proven facts exists in the source list.
  const ids = new Set(r.sources.map((s) => s.id));
  for (const fact of r.provenFacts) {
    const cited = fact.match(/\[(S\d+)\]/g) ?? [];
    for (const c of cited) assert.ok(ids.has(c.slice(1, -1)), `unresolved citation ${c}`);
  }
  // Risk items sum to the score (capped at 100).
  const sum = r.risk.items.reduce((s, i) => s + i.points, 0);
  assert.equal(r.risk.score, Math.min(100, sum));
  // Momentum signals sum to the momentum score.
  const msum = r.momentum.signals.reduce((s, x) => s + x.points, 0);
  assert.equal(r.momentum.score, Math.min(100, msum));
});

test("sample sketchy token: high risk with red flags", async () => {
  const r = await sampleReport("sketchy");
  assert.ok(r.risk.score >= 60, `expected >=60, got ${r.risk.score}`);
  assert.ok(r.risk.redFlags.length >= 2);
  assert.equal(r.security?.value.tokenProgram, "token-2022");
});

test("memo renders dual scores, sellability, citations, proven/unproven split", async () => {
  const r = await sampleReport("sketchy");
  const memo = renderMemo(r);
  assert.match(memo, /HIGH RISK|EXTREME RISK/);
  assert.match(memo, /Momentum:/);
  assert.match(memo, /## Sellability \(simulated sale\)/);
  assert.match(memo, /## Momentum signals \(early alpha\)/);
  assert.match(memo, /Signals, not predictions/);
  assert.match(memo, /## Proven facts vs unproven claims/);
  assert.match(memo, /\[S1\]/);
  assert.match(memo, /Data by \[CoinGecko\]/);
  assert.match(memo, /SAMPLE fixtures/);
});

test("Token-2022 extension risks are parsed from RPC", async () => {
  const rpcBody = {
    result: {
      value: {
        owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
        data: {
          parsed: {
            type: "mint",
            info: {
              decimals: 6,
              supply: "1000000000000",
              mintAuthority: "SomeAuthority1111111111111111111111111111",
              freezeAuthority: null,
              extensions: [
                { extension: "transferFeeConfig", state: { newerTransferFee: { transferFeeBasisPoints: 500 } } },
                { extension: "permanentDelegate", state: { delegate: "Delegate111111111111111111111111111111111" } },
                { extension: "defaultAccountState", state: { accountState: "frozen" } },
              ],
            },
          },
        },
      },
    },
  };
  const rpc = new SolanaRpc(undefined, new Map([["rpcMint", rpcBody]]));
  const mint = await rpc.getMintInfo("Whatever1111111111111111111111111111111111");
  assert.equal(mint.value.tokenProgram, "token-2022");
  assert.equal(mint.value.transferFeePct, 5);
  assert.equal(mint.value.permanentDelegate, "Delegate111111111111111111111111111111111");
  assert.equal(mint.value.defaultAccountFrozen, true);
  assert.equal(mint.value.supplyUi, 1_000_000);
});

test("ed25519 on-curve detection separates wallets from PDAs", () => {
  assert.equal(isOnCurve("HiMomvku1FajUW4mc33wudNg6vjaSVEwZhcv7DXGJmjH"), true); // normal wallet
  assert.equal(isOnCurve("31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777"), false); // Meteora pool PDA
  assert.equal(isOnCurve("not-base58!!"), false);
});

test("pool-vault labeling: vaults excluded from investor concentration", () => {
  const largest = [
    { address: "PoolVault11111111111111111111111111111111", uiAmount: 400, pctOfSupply: 40 },
    { address: "Acct1111111111111111111111111111111111111", uiAmount: 200, pctOfSupply: 20 },
    { address: "Acct2222222222222222222222222222222222222", uiAmount: 100, pctOfSupply: 10 },
  ];
  const owners = [
    { address: largest[0].address, owner: "31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777", programOwner: null },
    { address: largest[1].address, owner: "HiMomvku1FajUW4mc33wudNg6vjaSVEwZhcv7DXGJmjH", programOwner: null },
    { address: largest[2].address, owner: "ERo5RiMfU5GcuWwmikUr6ZpcCGy79nmMrpmTak6DmDQG", programOwner: null },
  ];
  const labeled = labelAccounts(largest, owners, new Set(["31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777"]));
  assert.equal(labeled[0].kind, "pool-vault");
  assert.equal(labeled[1].kind, "investor");
  const conc = computeConcentration(labeled, true);
  assert.equal(conc.top10AllPct, 70);
  assert.equal(conc.top10InvestorPct, 30); // vault's 40% excluded
  assert.equal(conc.vaultSharePct, 40);
  assert.equal(conc.largestInvestorPct, 20);
});

test("sellability: recorded BONK fixture proves sellable; no-route fixture is honest", async () => {
  const r = await sampleReport("bonk");
  assert.equal(r.sellability?.value.status, "sellable");
  assert.ok(r.sellability?.value.simulation?.ok);
  assert.ok((r.sellability?.value.effectiveTaxPct ?? 99) < 5);

  const jupiter = new JupiterClient(new Map([["jupQuote", { status: 400 }]]));
  const rpc = new SolanaRpc(undefined, new Map());
  const noRoute = await checkSellability(
    jupiter,
    rpc,
    {
      tokenAddress: "X",
      decimals: 6,
      marketPriceUsd: 1,
      solPriceUsd: 200,
      simulatedSeller: { wallet: "HiMomvku1FajUW4mc33wudNg6vjaSVEwZhcv7DXGJmjH", uiBalance: 100 },
      declaredTransferFeePct: null,
    },
    () => {},
  );
  assert.equal(noRoute.value.status, "no-route");
  assert.match(noRoute.value.note, /does not by itself prove a honeypot/);
});

test("RPC fallback rotates on 429 and sticks to the healthy endpoint", async () => {
  const calls: string[] = [];
  const fakeFetch = (async (url: string) => {
    calls.push(String(url));
    if (String(url).includes("mainnet-beta")) {
      return { ok: false, status: 429, json: async () => ({}) } as Response;
    }
    return { ok: true, status: 200, json: async () => ({ result: { value: [] } }) } as Response;
  }) as typeof fetch;
  const rpc = new SolanaRpc(undefined, undefined, fakeFetch);
  const res = await rpc.getLargestAccounts("Mint111", 1000);
  assert.deepEqual(res.value, []);
  assert.ok(calls.length >= 2, "should have rotated past the 429 endpoint");
  const before = calls.length;
  await rpc.getLargestAccounts("Mint111", 1000);
  assert.equal(calls.length, before + 1, "sticky endpoint should answer first next time");
});

test("scoring edge cases: no pools, renounced+deep, active mint authority", () => {
  const noPools = fakeReport({ pools: sourced([]), market: sourced({ priceUsd: 1, fdvUsd: null, marketCapUsd: null, totalReserveUsd: 0, volume24hUsd: 0, totalSupply: 1 }) });
  scoreRisk(noPools);
  assert.ok(noPools.risk.items.some((i) => i.label.includes("No indexed liquidity pools") && i.points === 40));

  const clean = fakeReport();
  scoreRisk(clean);
  assert.ok(clean.risk.score <= 10, `renounced + deep liquidity should score low, got ${clean.risk.score}`);

  const minty = fakeReport();
  minty.security!.value.mintAuthority = "Authority111111111111111111111111111111111";
  scoreRisk(minty);
  assert.ok(minty.risk.items.some((i) => i.label.includes("Mint authority") && i.points === 15));
});

test("pressure computation from trades", () => {
  const t = (kind: "buy" | "sell", vol: number, from: string, ts: string): TradeInfo => ({
    kind,
    volumeUsd: vol,
    blockTimestamp: ts,
    txHash: "x",
    fromAddress: from,
  });
  const p = computePressure([
    t("buy", 100, "A", "2026-12-11T00:00:00Z"),
    t("buy", 50, "B", "2026-12-11T00:01:00Z"),
    t("sell", 300, "C", "2026-12-11T00:02:00Z"),
    t("sell", 50, "C", "2026-12-11T00:03:00Z"),
  ]);
  assert.equal(p.buyCount, 2);
  assert.equal(p.sellCount, 2);
  assert.equal(p.buySharePct, 30);
  assert.equal(p.uniqueBuyers, 2);
  assert.equal(p.uniqueSellers, 1);
  assert.ok(Math.abs((p.largestSellSharePct ?? 0) - 85.7) < 0.2);
});

test("early-buyer concentration respects the first-hour window", () => {
  const t = (vol: number, from: string, ts: string): TradeInfo => ({
    kind: "buy",
    volumeUsd: vol,
    blockTimestamp: ts,
    txHash: "x",
    fromAddress: from,
  });
  const inWindow = computeEarlyBuyers([t(80, "A", "2026-12-11T00:30:00Z"), t(20, "B", "2026-12-11T03:00:00Z")], "2026-12-11T00:00:00Z");
  assert.equal(inWindow.sharePct, 80);
  assert.equal(inWindow.count, 1);
  const lateWindow = computeEarlyBuyers([t(80, "A", "2026-12-11T05:00:00Z")], "2026-12-11T00:00:00Z");
  assert.equal(lateWindow.sharePct, null);
  assert.match(lateWindow.gap ?? "", /first hour/);
});

test("funder identification from a parsed transaction", () => {
  const tx: ParsedTx = {
    blockTime: 1,
    meta: { fee: 5000, preBalances: [1_000_000_000, 0, 5_000_000], postBalances: [500_000_000, 499_995_000, 5_000_000], err: null },
    transaction: { message: { accountKeys: [{ pubkey: "Funder" }, { pubkey: "Wallet" }, { pubkey: "Other" }] } },
  };
  assert.equal(funderFromTx(tx, "Wallet"), "Funder");
  assert.equal(funderFromTx(tx, "Missing"), null);
});

test("momentum scorer: strong accumulation vs dormant", () => {
  const strongPool = fakePool({
    reserveUsd: 500_000,
    createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    windows: {
      h1: { volumeUsd: 50_000, buys: 200, sells: 50, buyers: 120, sellers: 40, priceChangePct: 5 },
      h6: { volumeUsd: 150_000, buys: 600, sells: 300, buyers: 300, sellers: 150, priceChangePct: 8 },
      h24: { volumeUsd: 400_000, buys: 1600, sells: 1000, buyers: 800, sellers: 500, priceChangePct: 10 },
    },
  });
  const strong = fakeReport({
    pools: sourced([strongPool]),
    holders: sourced({ count: 2_000, top10Pct: 20, pct11to20: null, pct21to40: null, restPct: null, lastUpdated: null }),
    pressure: sourced({
      tradesAnalyzed: 50,
      windowFrom: null,
      windowTo: null,
      buyCount: 35,
      sellCount: 15,
      buyVolumeUsd: 7_000,
      sellVolumeUsd: 3_000,
      buySharePct: 70,
      uniqueBuyers: 30,
      uniqueSellers: 10,
      largestSellSharePct: 20,
    }),
    ohlcv: sourced([
      { t: 1, open: 1, high: 2, low: 0.9, close: 1, volumeUsd: 10_000 },
      { t: 2, open: 1, high: 2, low: 0.95, close: 1.05, volumeUsd: 10_000 },
      { t: 3, open: 1, high: 2, low: 1, close: 1.1, volumeUsd: 10_000 },
      { t: 4, open: 1, high: 2, low: 1, close: 1.15, volumeUsd: 10_000 },
      { t: 5, open: 1, high: 2, low: 1, close: 1.2, volumeUsd: 30_000 },
    ]),
  });
  scoreRisk(strong);
  const mStrong = scoreMomentum(strong);
  assert.ok(mStrong.score >= 60, `expected strong momentum, got ${mStrong.score}`);
  assert.match(mStrong.combinedRead, /Strongest candidate|Lottery/);

  const dormant = fakeReport();
  scoreRisk(dormant);
  const mDormant = scoreMomentum(dormant);
  assert.ok(mDormant.score < 40, `expected dormant/mild, got ${mDormant.score}`);
});

test("watch diff alerts on band change and liquidity drop", () => {
  const prev = { at: "t0", score: 30, band: "moderate", momentumScore: 40, totalReserveUsd: 100_000, priceUsd: 1 };
  const curr = { at: "t1", score: 65, band: "high", momentumScore: 65, totalReserveUsd: 60_000, priceUsd: 0.5 };
  const alerts = diffSnapshots(prev, curr);
  assert.ok(alerts.some((a) => a.includes("RISK BAND CHANGED")));
  assert.ok(alerts.some((a) => a.includes("LIQUIDITY DROP")));
  assert.ok(alerts.some((a) => a.includes("Momentum crossed")));
  assert.deepEqual(diffSnapshots(prev, prev), []);
});

test("error paths: unknown sample token throws; gaps never fabricate", async () => {
  const fx = loadSampleFixtures("bonk");
  const provider = new MarketDataProvider({ sampleFixtures: new Map() });
  await assert.rejects(() => provider.getToken(SAMPLE_TOKENS.bonk.address));
  const r = await runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS.bonk.address);
  assert.ok(r.dataGaps.some((g) => g.section.includes("comparables")));
});

test("validation backtest: established ≤ moderate, rug/dead ≥ high", async () => {
  const dir = validationFixturesDir();
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
    tokens: Array<{ slug: string; address: string; dir: string; label: string }>;
  };
  const failures: string[] = [];
  for (const t of manifest.tokens) {
    const fx = loadFixturesFromDir(join(dir, t.dir));
    const r = await runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), t.address, {
      jupiter: new JupiterClient(fx.jupiter),
    });
    const ok = t.label === "established" ? r.risk.score <= 39 : r.risk.score >= 60;
    if (!ok) failures.push(`${t.slug}: label=${t.label} score=${r.risk.score} (${r.risk.band})`);
  }
  assert.deepEqual(failures, [], `misclassifications:\n${failures.join("\n")}`);
});
