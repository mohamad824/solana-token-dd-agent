import assert from "node:assert/strict";
import test from "node:test";
import { isSolanaAddress, runDueDiligence } from "../src/core/analyze.js";
import { MarketDataProvider } from "../src/core/coingecko.js";
import { loadSampleFixtures, SAMPLE_TOKENS } from "../src/core/fixtures.js";
import { renderMemo } from "../src/core/memo.js";
import { SolanaRpc } from "../src/core/solana.js";

async function sampleReport(name: "bonk" | "sketchy") {
  const fx = loadSampleFixtures(name);
  return runDueDiligence(new MarketDataProvider({ sampleFixtures: fx.market }), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS[name].address);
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
});

test("sample sketchy token: high risk with red flags", async () => {
  const r = await sampleReport("sketchy");
  assert.ok(r.risk.score >= 60, `expected >=60, got ${r.risk.score}`);
  assert.ok(r.risk.redFlags.length >= 2);
  assert.equal(r.security?.value.tokenProgram, "token-2022");
  assert.ok(r.dataGaps.length >= 1, "missing holder data must surface as a gap, not a number");
});

test("memo renders verdict, citations, proven/unproven split", async () => {
  const r = await sampleReport("sketchy");
  const memo = renderMemo(r);
  assert.match(memo, /HIGH RISK/);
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
