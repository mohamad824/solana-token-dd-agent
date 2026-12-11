/**
 * Streaming variant of the largest-accounts backfill for tokens with
 * 100k+ token accounts: scans the getProgramAccounts response incrementally
 * and keeps only the top-20 amounts, so multi-hundred-MB responses never
 * need a full JSON parse.
 *   node scripts/backfill-largest-stream.mjs <tokenAddress> <fixtureDir>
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

async function streamTop20() {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getProgramAccounts",
      params: [program, { encoding: "base64", dataSlice: { offset: 64, length: 8 }, filters: [{ memcmp: { offset: 0, bytes: address } }] }],
    }),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const decoder = new TextDecoder();
  let buf = "";
  let count = 0;
  const top = [];
  const seen = new Set();
  const re = /"pubkey":"([1-9A-HJ-NP-Za-km-z]{32,44})","account":\{"lamports":\d+,"data":\["([A-Za-z0-9+/=]+)"/g;
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let m;
    let lastEnd = 0;
    while ((m = re.exec(buf)) !== null) {
      lastEnd = re.lastIndex;
      if (seen.has(m[1])) continue; // chunk-overlap re-match
      seen.add(m[1]);
      count++;
      const amtBuf = Buffer.from(m[2], "base64");
      const amt = amtBuf.length >= 8 ? amtBuf.readBigUInt64LE(0) : 0n;
      if (top.length < 20 || amt > top[top.length - 1].amt) {
        top.push({ address: m[1], amt });
        top.sort((a, b) => (a.amt < b.amt ? 1 : a.amt > b.amt ? -1 : 0));
        if (top.length > 20) top.pop();
      }
    }
    buf = buf.slice(Math.max(0, lastEnd - 200));
    re.lastIndex = 0;
  }
  console.log("token accounts scanned:", count);
  if (count === 0) throw new Error("no accounts parsed (response may be an error body)");
  return top;
}

let rows = null;
for (let i = 0; i < 4 && !rows; i++) {
  try {
    rows = await streamTop20();
  } catch (e) {
    console.log("stream try", i, e.message);
    await sleep(15000 * (i + 1));
  }
}
if (!rows) {
  console.log("stream backfill failed for", dir);
  process.exit(0);
}
const largest = {
  jsonrpc: "2.0",
  result: {
    context: { apiVersion: "derived-via-getProgramAccounts", slot: 0 },
    value: rows.map((r) => ({
      address: r.address,
      amount: r.amt.toString(),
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
