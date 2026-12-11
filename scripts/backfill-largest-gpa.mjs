/**
 * Backfills largest-account fixtures via getProgramAccounts when the direct
 * getTokenLargestAccounts method is throttled on public RPCs. Produces the
 * identical top-20 data (amount-sorted token accounts) in the fixture shape
 * the product consumes, plus owner labels, funding sigs/txs, and the Jupiter
 * swap/simulation fixtures. Usage:
 *   node scripts/backfill-largest-gpa.mjs <tokenAddress> <fixtureDir>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RPC = process.env.GPA_RPC || "https://api.mainnet-beta.solana.com";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

async function rpc(method, params, tries = 6, spacing = 6000) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const b = await r.json().catch(() => null);
      if (r.ok && b && !b.error) return b;
      console.log(method, "try", i, JSON.stringify(b).slice(0, 100));
      if (b?.error && !/429|too many|-32029|rate limit/i.test(JSON.stringify(b))) return b;
    } catch (e) {
      console.log(method, "try", i, e.message);
    }
    await sleep(spacing * (i + 1));
  }
  return null;
}

const [address, dir] = process.argv.slice(2);
const save = (n, b) => {
  writeFileSync(join(dir, n), JSON.stringify(b, null, 2));
  console.log("saved", n);
};
const read = (n) => JSON.parse(readFileSync(join(dir, n), "utf8"));

const mint = read("rpc-mint.json");
const program = mint?.result?.value?.owner === T22 ? T22 : TOKEN;
const decimals = mint?.result?.value?.data?.parsed?.info?.decimals ?? 6;
console.log("program", program === T22 ? "token-2022" : "spl", "decimals", decimals);

const gpa = await rpc(
  "getProgramAccounts",
  [program, { encoding: "base64", dataSlice: { offset: 64, length: 8 }, filters: [{ memcmp: { offset: 0, bytes: address } }] }],
  4,
  10000,
);
if (!gpa?.result) {
  console.log("GPA failed for", dir);
  process.exit(0);
}
console.log("token accounts:", gpa.result.length);
const rows = gpa.result
  .map((a) => {
    const buf = Buffer.from(a.account.data[0], "base64");
    const amt = buf.length >= 8 ? buf.readBigUInt64LE(0) : 0n;
    return { address: a.pubkey, amount: amt.toString(), amt };
  })
  .sort((x, y) => (x.amt < y.amt ? 1 : x.amt > y.amt ? -1 : 0))
  .slice(0, 20);
const largest = {
  jsonrpc: "2.0",
  result: {
    context: { apiVersion: "derived-via-getProgramAccounts", slot: 0 },
    value: rows.map((r) => ({
      address: r.address,
      amount: r.amount,
      decimals,
      uiAmount: Number(r.amt) / 10 ** decimals,
      uiAmountString: (Number(r.amt) / 10 ** decimals).toString(),
    })),
  },
  id: 1,
};
save("rpc-largest.json", largest);
const addrs = rows.map((r) => r.address);
const owners = await rpc("getMultipleAccounts", [addrs, { encoding: "jsonParsed" }]);
if (owners) save("rpc-owners.json", owners);

const pools = read("pools.json");
const poolAddrs = new Set((pools?.data ?? []).map((p) => p.attributes.address));
const ownerList = (owners?.result?.value ?? []).map((v, i) => ({
  account: addrs[i],
  owner: v?.data?.parsed?.info?.owner ?? null,
  ui: largest.result.value[i].uiAmount,
}));
const investors = ownerList.filter((o) => o.owner && !poolAddrs.has(o.owner) && !poolAddrs.has(o.account)).slice(0, 5).map((o) => o.owner);
const sigMap = {};
const txMap = {};
for (const w of investors) {
  const sigs = await rpc("getSignaturesForAddress", [w, { limit: 1000 }]);
  if (sigs) sigMap[w] = sigs;
  const oldest = sigs?.result?.[sigs.result.length - 1];
  if (oldest) {
    const tx = await rpc("getTransaction", [oldest.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
    if (tx) txMap[oldest.signature] = tx;
  }
  await sleep(500);
}
save("rpc-signatures.json", sigMap);
save("rpc-txs.json", txMap);

if (!existsSync(join(dir, "jup-swap.json"))) {
  const s = ownerList.find((o) => o.owner && !poolAddrs.has(o.owner) && !poolAddrs.has(o.account) && o.ui > 0);
  const token = read("token.json");
  const price = Number(token?.data?.attributes?.price_usd ?? 0);
  if (s && price > 0) {
    const amt = String(Math.max(1, Math.floor(Math.min(10 / price, s.ui * 0.5) * 10 ** decimals)));
    const WSOL = "So11111111111111111111111111111111111111112";
    const qr = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${address}&outputMint=${WSOL}&amount=${amt}&slippageBps=300`);
    if (qr.status === 400) save("jup-quote.json", { status: 400 });
    else if (qr.ok) {
      const q = await qr.json();
      save("jup-quote.json", { status: 200, body: q });
      const sr = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quoteResponse: q, userPublicKey: s.owner, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
      });
      if (sr.ok) {
        const sw = await sr.json();
        save("jup-swap.json", sw);
        const sim = await rpc("simulateTransaction", [sw.swapTransaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }]);
        if (sim) save("rpc-simulate.json", sim);
      }
    }
  }
}
console.log("done", dir);
