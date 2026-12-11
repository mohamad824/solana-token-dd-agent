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
import { rankEntries, runDiscovery, selectCandidates, toEntry } from "../src/core/discover.js";
import { loadFixturesFromDir, loadSampleFixtures, SAMPLE_TOKENS, validationFixturesDir } from "../src/core/fixtures.js";
import { checkSellability, JupiterClient } from "../src/core/jupiter.js";
import { computeLpStats, decodeCpmm, decodePumpCurve, decodePumpSwap, decodeRaydiumV4LpMint } from "../src/core/lp.js";
import { renderMemo } from "../src/core/memo.js";
import { base58Decode, base58Encode, funderFromTx, isOnCurve, SolanaRpc, type ParsedTx } from "../src/core/solana.js";
import { computeConfusion, median, peakDrawdownPct } from "../src/core/stats.js";
import type { DueDiligenceReport, LpInfo, PoolInfo, Sourced, SourceRef, TradeInfo } from "../src/core/types.js";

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
    lp: null,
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
  assert.match(memo, /## LP structure — who can pull the liquidity\?/);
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
  const prev = { at: "t0", score: 30, band: "moderate", momentumScore: 40, totalReserveUsd: 100_000, priceUsd: 1, lpSupplyUi: 1000, creatorLpPct: 60, topLpHolderPct: 60, curveProgressPct: null };
  const curr = { at: "t1", score: 65, band: "high", momentumScore: 65, totalReserveUsd: 60_000, priceUsd: 0.5, lpSupplyUi: 800, creatorLpPct: 40, topLpHolderPct: 40, curveProgressPct: null };
  const alerts = diffSnapshots(prev, curr);
  assert.ok(alerts.some((a) => a.includes("RISK BAND CHANGED")));
  assert.ok(alerts.some((a) => a.includes("LIQUIDITY DROP")));
  assert.ok(alerts.some((a) => a.includes("Momentum crossed")));
  assert.ok(alerts.some((a) => a.includes("LP SUPPLY DROP")), "LP supply drop should alert");
  assert.ok(alerts.some((a) => a.includes("CREATOR LP SHARE FELL")), "creator LP exit should alert");
  assert.ok(alerts.some((a) => a.includes("TOP LP HOLDER SHARE FELL")), "top LP holder move should alert");
  assert.deepEqual(diffSnapshots(prev, prev), []);
});

test("base58 encode/decode roundtrip", () => {
  for (const s of ["DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "11111111111111111111111111111111", "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"]) {
    assert.equal(base58Encode(base58Decode(s)!), s);
  }
});

test("LP pool-state decoders read the verified offsets", () => {
  const put = (buf: Buffer, offset: number, addr: string) => buf.set(base58Decode(addr)!, offset);
  const LP = "CQurpF3WS3yEqFEt1Bu8s5zmZqznQG3EJkcYvsyg3sLc";
  const CREATOR = "HiMomvku1FajUW4mc33wudNg6vjaSVEwZhcv7DXGJmjH";

  const v4 = Buffer.alloc(752);
  put(v4, 464, LP);
  assert.equal(decodeRaydiumV4LpMint(v4), LP);
  assert.equal(decodeRaydiumV4LpMint(Buffer.alloc(100)), null);

  const cpmm = Buffer.alloc(637);
  put(cpmm, 136, LP);
  put(cpmm, 40, CREATOR);
  assert.deepEqual(decodeCpmm(cpmm), { lpMint: LP, creator: CREATOR });

  const ps = Buffer.alloc(301);
  put(ps, 107, LP);
  put(ps, 11, CREATOR);
  assert.deepEqual(decodePumpSwap(ps), { lpMint: LP, creator: CREATOR });

  const curve = Buffer.alloc(206);
  curve.writeBigUInt64LE(1_072_578_375_735_041n, 8);
  curve.writeBigUInt64LE(15_775_049_670n, 16);
  curve.writeBigUInt64LE(396_550_000_000_000n, 24); // half the real reserve sold
  curve.writeBigUInt64LE(40_000_000_000n, 32);
  const decoded = decodePumpCurve(curve);
  assert.ok(decoded);
  assert.equal(decoded.complete, false);
  assert.ok(Math.abs(decoded.progressPct - 50) < 0.1, `expected ~50%, got ${decoded.progressPct}`);
  assert.equal(decoded.realSolReserves, 40);
});

test("LP holder classification: burned, locked, creator, top holder", () => {
  const stats = computeLpStats(
    [
      { account: "A1", owner: "11111111111111111111111111111111", ownerProgram: null, pctOfLpSupply: 30 },
      { account: "A2", owner: "LockerPDA111111111111111111111111111111111", ownerProgram: "LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn", pctOfLpSupply: 25 },
      { account: "A3", owner: "CreatorWallet111111111111111111111111111111", ownerProgram: null, pctOfLpSupply: 20 },
      { account: "A4", owner: "CreatorWallet111111111111111111111111111111", ownerProgram: null, pctOfLpSupply: 5 },
      { account: "A5", owner: "FreeWallet1111111111111111111111111111111111", ownerProgram: null, pctOfLpSupply: 10 },
    ],
    "CreatorWallet111111111111111111111111111111",
  );
  assert.equal(stats.burnedPct, 30);
  assert.equal(stats.lockedPct, 25);
  assert.equal(stats.creatorLpPct, 25); // aggregated per owner
  assert.equal(stats.topLpHolderPct, 30);
  assert.equal(stats.topFreeLpHolderPct, 25); // creator bucket counts as free; burn/locked do not
  assert.equal(stats.programHeldPct, 0);
});

function fakeLp(over: Partial<LpInfo["main"] & object> = {}): Sourced<LpInfo> {
  const main = {
    poolAddress: "Pool1111111111111111111111111111111111111",
    dexId: "raydium",
    programId: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
    kind: "raydium-v4" as const,
    lpMint: "LpMint111111111111111111111111111111111111",
    lpSupplyUi: 1000,
    topLpHolderPct: 10,
    topLpHolder: "Someone111111111111111111111111111111111111",
    burnedPct: 0,
    lockedPct: 0,
    programHeldPct: 0,
    topFreeLpHolderPct: 10,
    creatorLpPct: 0,
    creatorAddress: "Creator111111111111111111111111111111111111",
    curveProgressPct: null,
    curveComplete: null,
    note: "test",
    ...over,
  };
  return sourced({ pools: [main], main, note: "test" });
}

test("LP scoring: creator LP majority is a red flag; burned LP reduces risk", () => {
  const creatorHeavy = fakeReport({ lp: fakeLp({ creatorLpPct: 65, topLpHolderPct: 65, topLpHolder: "Creator111111111111111111111111111111111111" }) });
  scoreRisk(creatorHeavy);
  assert.ok(creatorHeavy.risk.items.some((i) => i.label.includes("Creator holds ≥50%") && i.points === 18));
  assert.ok(creatorHeavy.risk.redFlags.some((f) => f.includes("Creator holds")));

  const burned = fakeReport({ lp: fakeLp({ burnedPct: 70, lockedPct: 15 }) });
  scoreRisk(burned);
  assert.ok(burned.risk.items.some((i) => i.label.includes("burned or locked") && i.points === -5));
  assert.ok(burned.risk.score >= 0, "score floor at 0");
  const clean = fakeReport();
  scoreRisk(clean);
  assert.ok(burned.risk.score <= clean.risk.score, "burned LP must not increase risk");
});

test("discovery candidate selection dedupes, filters, caps", () => {
  const c = (tokenAddress: string, reserveUsd: number) => ({
    tokenAddress,
    tokenName: "T / SOL",
    poolAddress: "P",
    dexId: "pumpswap",
    reserveUsd,
    poolCreatedAt: null,
    source: "new" as const,
  });
  const selected = selectCandidates([c("A", 500), c("A", 5000), c("B", 200), c("C", 9000), c("D", 3000)], 2, 1000);
  assert.deepEqual(selected.map((x) => x.tokenAddress), ["C", "A"]); // B filtered, A deduped to deepest, cap 2
});

test("discovery ranking: momentum desc among sellable+safe; flagged kept visible", async () => {
  const mk = (risk: number, momentum: number, sell: string) => {
    const r = fakeReport();
    r.risk.score = risk;
    r.risk.band = risk >= 60 ? "high" : "low";
    r.momentum = { score: momentum, band: "building", signals: [{ points: 10, maxPoints: 20, label: "Unique buyer growth", evidence: "x3" }], combinedRead: "read" };
    r.sellability = sourced({
      status: sell as never,
      sellAmountUi: null,
      simulatedSeller: null,
      quote: null,
      simulation: null,
      impliedPriceUsd: null,
      marketPriceUsd: null,
      shortfallPct: null,
      priceImpactPct: null,
      effectiveTaxPct: null,
      note: "",
    });
    return r;
  };
  const cand = (a: string) => ({ tokenAddress: a, tokenName: "T / SOL", poolAddress: "P", dexId: null, reserveUsd: 5000, poolCreatedAt: "2026-12-11T00:00:00Z", source: "trending" as const });
  const entries = [
    toEntry(cand("SAFE1"), mk(10, 50, "sellable"), 60),
    toEntry(cand("SAFE2"), mk(20, 80, "sellable"), 60),
    toEntry(cand("RUG"), mk(90, 70, "sellable"), 60),
    toEntry(cand("NOROUTE"), mk(30, 40, "no-route"), 60),
  ];
  const { shortlist, flagged } = rankEntries(entries, 60);
  assert.deepEqual(shortlist.map((e) => e.candidate.tokenAddress), ["SAFE2", "SAFE1"]);
  assert.deepEqual(flagged.map((e) => e.candidate.tokenAddress), ["RUG", "NOROUTE"]);
  assert.match(flagged[1].reason, /no Jupiter sell route/);

  const provider = new MarketDataProvider({ sampleFixtures: new Map() });
  const result = await runDiscovery(
    provider,
    async (addr) => {
      if (addr === "BOOM") throw new Error("boom");
      return mk(10, 50, "sellable");
    },
    { paceMs: 0 },
    [cand("OK"), cand("BOOM")],
  );
  assert.equal(result.shortlist.length, 1);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0].reason, /boom/);
});

test("validation stats: confusion matrix, median, drawdown", () => {
  const cm = computeConfusion(
    [
      { label: "rug/dead", riskScore: 80 },
      { label: "rug/dead", riskScore: 30 },
      { label: "established", riskScore: 70 },
      { label: "established", riskScore: 10 },
      { label: "established", riskScore: 20 },
    ],
    50,
  );
  assert.deepEqual([cm.tp, cm.fp, cm.tn, cm.fn], [1, 1, 2, 1]);
  assert.equal(cm.precision, 0.5);
  assert.equal(cm.recall, 0.5);
  assert.equal(cm.accuracy, 0.6);
  assert.equal(median([1, 3, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(peakDrawdownPct([{ high: 100, close: 90 }, { high: 80, close: 25 }]), 75);
});

test("error paths: unknown sample token throws; gaps never fabricate", async () => {
  const fx = loadSampleFixtures("bonk");
  const provider = new MarketDataProvider({ sampleFixtures: new Map() });
  await assert.rejects(() => provider.getToken(SAMPLE_TOKENS.bonk.address));
  const r = await runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS.bonk.address);
  assert.ok(r.dataGaps.some((g) => g.section.includes("comparables")));
});

test("validation backtest: 20 labeled tokens, confusion matrix at threshold 50", async () => {
  const dir = validationFixturesDir();
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
    tokens: Array<{ slug: string; address: string; dir: string; label: string }>;
  };
  assert.equal(manifest.tokens.length, 20, "labeled set must hold 20 tokens");
  assert.equal(manifest.tokens.filter((t) => t.label === "established").length, 10);
  assert.equal(manifest.tokens.filter((t) => t.label === "rug/dead").length, 10);
  const rows: Array<{ label: "established" | "rug/dead"; riskScore: number; slug: string }> = [];
  for (const t of manifest.tokens) {
    const fx = loadFixturesFromDir(join(dir, t.dir));
    const r = await runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), t.address, {
      jupiter: new JupiterClient(fx.jupiter),
    });
    rows.push({ label: t.label as "established" | "rug/dead", riskScore: r.risk.score, slug: t.slug });
  }
  // Hard requirement: no established token may be flagged as a rug at the
  // operating threshold, and every established token stays ≤ moderate.
  const established = rows.filter((r) => r.label === "established");
  assert.ok(
    established.every((r) => r.riskScore <= 39),
    `established tokens above moderate: ${established.filter((r) => r.riskScore > 39).map((r) => `${r.slug}=${r.riskScore}`).join(", ")}`,
  );
  const cm = computeConfusion(rows, 50);
  assert.equal(cm.fp, 0, "no false positives at threshold 50");
  assert.equal(cm.precision, 1);
  // Documented result on the recorded set (see README tuning log): the three
  // false negatives are post-collapse zombies whose present-tense structure
  // (sellable, distributed, renounced) scores below the rug threshold.
  assert.equal(cm.tp, 7);
  assert.equal(cm.fn, 3);
  assert.equal(cm.tn, 10);
  assert.ok((cm.accuracy ?? 0) >= 0.85);
});
