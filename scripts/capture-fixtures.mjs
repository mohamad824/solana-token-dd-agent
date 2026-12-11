/**
 * Captures live API responses as offline fixtures.
 *
 * Usage:
 *   node scripts/capture-fixtures.mjs <tokenAddress> <outDir> <searchQuery>
 *
 * Records: GeckoTerminal token/info/pools/ohlcv/trades/search + SOL price,
 * Solana RPC mint/largest-accounts/owners/wallet/signatures/txs/simulate,
 * Jupiter quote/swap. The simulated seller is the largest labeled investor
 * wallet (or a balance-verified recent trader). Nothing is signed or sent;
 * the swap transaction is only simulated.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [address, outDir, searchQuery] = process.argv.slice(2);
if (!address || !outDir) {
  console.error("usage: node scripts/capture-fixtures.mjs <tokenAddress> <outDir> [searchQuery]");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const save = (name, body) => {
  writeFileSync(join(outDir, name), JSON.stringify(body, null, 2));
  console.log("saved", name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GT = "https://api.geckoterminal.com/api/v2";
const WSOL = "So11111111111111111111111111111111111111112";
const RPCS = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com", "https://solana.api.onfinality.io/public"];

async function getJson(url) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" } });
      if (r.ok) return await r.json();
      if (r.status === 429) { await sleep(6000); continue; }
      console.log("GET", url, "HTTP", r.status);
      return null;
    } catch (e) {
      console.log("GET fail", url, e.message);
      await sleep(3000);
    }
  }
  return null;
}

async function rpc(method, params, tries = 8) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    const url = RPCS[i % RPCS.length];
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(method === "getProgramAccounts" ? 90_000 : 30_000),
      });
      const body = await r.json().catch(() => null);
      if (r.ok && body && !body.error) return body;
      last = body ?? { error: { message: `HTTP ${r.status}` } };
      const msg = JSON.stringify(last).slice(0, 120);
      console.log(`rpc ${method} @ ${new URL(url).host}: ${msg}`);
      if (body?.error && !/429|too many|blocked|-32029|-32602/i.test(msg)) return body;
    } catch (e) {
      last = { error: { message: e.message } };
    }
    await sleep(2500 * (i + 1));
  }
  return last;
}

// --- Market data ---
const token = await getJson(`${GT}/networks/solana/tokens/${address}`);
save("token.json", token);
const info = await getJson(`${GT}/networks/solana/tokens/${address}/info`);
save("token-info.json", info);
const pools = await getJson(`${GT}/networks/solana/tokens/${address}/pools?page=1`);
save("pools.json", pools);
const solToken = await getJson(`${GT}/networks/solana/tokens/${WSOL}`);
save("sol-token.json", solToken);
const topPool = pools?.data?.[0]?.attributes?.address;
let tradesBody = { data: [] };
if (topPool) {
  const ohlcv = await getJson(`${GT}/networks/solana/pools/${topPool}/ohlcv/day?limit=30`);
  save("ohlcv.json", ohlcv);
  tradesBody = (await getJson(`${GT}/networks/solana/pools/${topPool}/trades`)) ?? { data: [] };
  save("trades.json", tradesBody);
} else {
  save("ohlcv.json", { data: { attributes: { ohlcv_list: [] } } });
  save("trades.json", tradesBody);
}
const search = await getJson(`${GT}/search/pools?query=${encodeURIComponent(searchQuery ?? address)}`);
save("search.json", search);

// --- RPC ---
const mint = await rpc("getAccountInfo", [address, { encoding: "jsonParsed" }]);
save("rpc-mint.json", mint);
let largest = await rpc("getTokenLargestAccounts", [address]);
if (!(largest?.result?.value ?? []).length) {
  // Public RPCs throttle getTokenLargestAccounts; derive the same top-20 from
  // getProgramAccounts (identical amounts; derivation noted here + in README).
  console.log("largest throttled — deriving from getProgramAccounts");
  const decimals0 = token?.data?.attributes?.decimals ?? 6;
  const gpa = await rpc("getProgramAccounts", [
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    { encoding: "base64", dataSlice: { offset: 32, length: 40 }, filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: address } }] },
  ]);
  const rows = (gpa?.result ?? []).map((r) => {
    const d = Buffer.from(r.account.data[0], "base64");
    const amt = d.length >= 40 ? d.readBigUInt64LE(32) : 0n;
    return { address: r.pubkey, amount: amt.toString(), decimals: decimals0, uiAmount: Number(amt) / 10 ** decimals0, amt };
  }).sort((a, b) => (b.amt > a.amt ? 1 : -1)).slice(0, 20).map(({ amt, ...rest }) => rest);
  if (rows.length) largest = { jsonrpc: "2.0", result: { value: rows }, derivedVia: "getProgramAccounts (getTokenLargestAccounts throttled at capture)" };
}
save("rpc-largest.json", largest);
const largestAddrs = (largest?.result?.value ?? []).map((a) => a.address);
let owners = null;
if (largestAddrs.length) {
  owners = await rpc("getMultipleAccounts", [largestAddrs, { encoding: "jsonParsed" }]);
  save("rpc-owners.json", owners);
}
// Simulated seller: largest investor-ish account owner, else a recent trader with balance.
const poolAddrs = new Set((pools?.data ?? []).map((p) => p.attributes.address));
let seller = null;
let sellerBalance = 0;
const ownerList = (owners?.result?.value ?? []).map((v, i) => ({
  account: largestAddrs[i],
  owner: v?.data?.parsed?.info?.owner ?? null,
  ui: largest?.result?.value?.[i]?.uiAmount ?? 0,
}));
for (const o of ownerList) {
  if (o.owner && !poolAddrs.has(o.owner) && !poolAddrs.has(o.account) && o.ui > 0) {
    seller = o.owner;
    sellerBalance = o.ui;
    break;
  }
}
const decimals = token?.data?.attributes?.decimals ?? 6;
const price = Number(token?.data?.attributes?.price_usd ?? 0);
if (!seller) {
  const candidates = [...new Set((tradesBody?.data ?? []).map((t) => t.attributes?.tx_from_address).filter(Boolean))].slice(0, 6);
  for (const c of candidates) {
    const exp = await rpc("getTokenAccountsByOwner", [c, { mint: address }, { encoding: "jsonParsed" }]);
    const bal = (exp?.result?.value ?? []).reduce((s, a) => s + (a.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0), 0);
    if (bal > 0) { seller = c; sellerBalance = bal; break; }
  }
}
console.log("simulated seller:", seller, "balance:", sellerBalance);

// Wallet fixture: exposure of the simulated seller (used by sample --wallet tests).
const walletBody = seller
  ? await rpc("getTokenAccountsByOwner", [seller, { mint: address }, { encoding: "jsonParsed" }])
  : { jsonrpc: "2.0", result: { value: [] } };
save("rpc-wallet.json", walletBody);

// Funding-cluster fixtures for top investor wallets.
const investorWallets = ownerList.filter((o) => o.owner && !poolAddrs.has(o.owner)).slice(0, 5).map((o) => o.owner);
const sigMap = {};
const txMap = {};
for (const w of investorWallets) {
  const sigs = await rpc("getSignaturesForAddress", [w, { limit: 1000 }]);
  sigMap[w] = sigs;
  const oldest = sigs?.result?.[sigs.result.length - 1];
  if (oldest) {
    txMap[oldest.signature] = await rpc("getTransaction", [oldest.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
  }
  await sleep(800);
}
save("rpc-signatures.json", sigMap);
save("rpc-txs.json", txMap);

// --- LP analysis fixtures (pool accounts, LP mint/holders/owners) ---
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58enc = (buf) => {
  let zeros = 0;
  while (zeros < buf.length && buf[zeros] === 0) zeros++;
  const digits = [0];
  for (const b of buf) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) { carry += digits[i] << 8; digits[i] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let s = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) s += B58[digits[i]];
  return s;
};
const pkAt = (d, o) => (d.length >= o + 32 ? b58enc(d.subarray(o, o + 32)) : null);
const poolsSorted = [...(pools?.data ?? [])].sort((a, b) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0));
const accountDataMap = {};
let lpMint = null;
let poolCreator = null;
for (const p of poolsSorted.slice(0, 2)) {
  const pa = p.attributes.address;
  const body = await rpc("getAccountInfo", [pa, { encoding: "base64" }]);
  accountDataMap[pa] = body;
  const owner = body?.result?.value?.owner;
  const data = body?.result?.value?.data ? Buffer.from(body.result.value.data[0], "base64") : null;
  console.log("pool", pa, "program", owner);
  if (data && !lpMint) {
    if (owner === "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8") lpMint = pkAt(data, 464);
    else if (owner === "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C") { lpMint = pkAt(data, 136); poolCreator = pkAt(data, 40); }
    else if (owner === "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA") { lpMint = pkAt(data, 107); poolCreator = pkAt(data, 11); }
  }
  await sleep(600);
}
save("rpc-account-data.json", accountDataMap);
console.log("lpMint:", lpMint, "poolCreator:", poolCreator);
if (lpMint) {
  const lpMintBody = await rpc("getAccountInfo", [lpMint, { encoding: "jsonParsed" }]);
  save("rpc-lp-mint.json", lpMintBody);
  const lpDecimals = lpMintBody?.result?.value?.data?.parsed?.info?.decimals ?? 6;
  let lpLargest = await rpc("getTokenLargestAccounts", [lpMint]);
  let lpAddrs = (lpLargest?.result?.value ?? []).map((a) => a.address);
  if (!lpAddrs.length) {
    // Public RPCs throttle getTokenLargestAccounts; record the GPA fallback body.
    const gpa = await rpc("getProgramAccounts", [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      { encoding: "base64", dataSlice: { offset: 32, length: 40 }, filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: lpMint } }] },
    ]);
    save("rpc-lp-largest-gpa.json", gpa);
    const rows = (gpa?.result ?? []).map((r) => {
      const d = Buffer.from(r.account.data[0], "base64");
      const amt = d.length >= 40 ? d.readBigUInt64LE(32) : 0n;
      return { address: r.pubkey, amt };
    }).sort((a, b) => (b.amt > a.amt ? 1 : -1));
    lpAddrs = rows.slice(0, 20).map((r) => r.address);
    console.log("lp largest via GPA:", lpAddrs.length, "of", rows.length);
  }
  save("rpc-lp-largest.json", lpLargest);
  if (lpAddrs.length) {
    const lpOwners = await rpc("getMultipleAccounts", [lpAddrs, { encoding: "jsonParsed" }]);
    save("rpc-lp-owners.json", lpOwners);
    const ownerList2 = [...new Set((lpOwners?.result?.value ?? []).map((v) => v?.data?.parsed?.info?.owner).filter(Boolean))];
    if (ownerList2.length) {
      const programs = await rpc("getMultipleAccounts", [ownerList2, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
      save("rpc-lp-owner-programs.json", programs);
    }
  }
  const creator = poolCreator ?? info?.data?.attributes?.developer_address ?? null;
  if (creator) {
    const creatorLp = await rpc("getTokenAccountsByOwner", [creator, { mint: lpMint }, { encoding: "jsonParsed" }]);
    save("rpc-creator-lp.json", creatorLp);
  }
}

// --- Early-buyer holdings fixtures (weak smart-money proxy) ---
{
  const poolCreated = poolsSorted[0]?.attributes?.pool_created_at;
  const walletMintsMap = {};
  if (poolCreated) {
    const end = new Date(poolCreated).getTime() + 3_600_000;
    const vol = new Map();
    for (const t of tradesBody?.data ?? []) {
      const a = t.attributes ?? {};
      if (a.kind !== "buy" || !a.tx_from_address) continue;
      if (new Date(a.block_timestamp).getTime() > end) continue;
      vol.set(a.tx_from_address, (vol.get(a.tx_from_address) ?? 0) + Number(a.volume_in_usd ?? 0));
    }
    const earlyWallets = [...vol.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([w]) => w);
    console.log("early buyer wallets:", earlyWallets);
    for (const w of earlyWallets) {
      walletMintsMap[w] = await rpc("getTokenAccountsByOwner", [w, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]);
      await sleep(600);
    }
  }
  save("rpc-wallet-mints.json", walletMintsMap);
}

// --- Jupiter sellability ---
let sellUi = price > 0 ? 10 / price : 0;
if (sellerBalance > 0) sellUi = Math.min(sellUi, sellerBalance * 0.5);
const amountRaw = String(Math.max(1, Math.floor(sellUi * 10 ** decimals)));
const quoteUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${address}&outputMint=${WSOL}&amount=${amountRaw}&slippageBps=300`;
let quote = null;
for (let i = 0; i < 3; i++) {
  try {
    const r = await fetch(quoteUrl);
    if (r.status === 400) { save("jup-quote.json", { status: 400 }); quote = null; break; }
    if (r.ok) { quote = await r.json(); save("jup-quote.json", { status: 200, body: quote }); break; }
  } catch (e) { console.log("jup quote fail", e.message); }
  await sleep(3000);
}
if (quote && seller) {
  let swap = null;
  for (let i = 0; i < 3 && !swap; i++) {
    try {
      const r = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quoteResponse: quote, userPublicKey: seller, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
      });
      if (r.ok) swap = await r.json();
      else console.log("jup swap HTTP", r.status);
    } catch (e) { console.log("jup swap fail", e.message); }
    await sleep(2000);
  }
  if (swap?.swapTransaction) {
    save("jup-swap.json", swap);
    const sim = await rpc("simulateTransaction", [swap.swapTransaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }]);
    save("rpc-simulate.json", sim);
  }
}
console.log("capture complete ->", outDir);
