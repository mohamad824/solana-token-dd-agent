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
const largest = await rpc("getTokenLargestAccounts", [address]);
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
