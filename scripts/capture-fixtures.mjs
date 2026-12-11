/**
 * Records real API responses into fixtures/{bonk,sketchy}/ for sample mode.
 * Sources: GeckoTerminal public API (CoinGecko onchain mirror) + Solana RPC.
 * Run: npm run fixtures:capture
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GT = "https://api.geckoterminal.com/api/v2";
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

const TOKENS = {
  bonk: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  sketchy: "EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump",
};
// A public wallet used only to record the wallet-exposure response shape.
const SAMPLE_WALLET = "6BEu7qAhvkjgh33YQ5Z74kbaUYgjr4bwF5yHjvmXmp7S";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (res.ok) return res.json();
    if (res.status === 429) {
      await sleep(5000 * (attempt + 1));
      continue;
    }
    throw new Error(`${url} -> HTTP ${res.status}`);
  }
  throw new Error(`${url} -> HTTP 429 after retries`);
}

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return res.json();
}

for (const [name, addr] of Object.entries(TOKENS)) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const save = (file, body) => {
    writeFileSync(join(dir, file), JSON.stringify(body, null, 2));
    console.log(name, file, "ok");
  };

  save("token.json", await getJson(`${GT}/networks/solana/tokens/${addr}`));
  await sleep(1500);
  save("token-info.json", await getJson(`${GT}/networks/solana/tokens/${addr}/info`));
  await sleep(1500);
  const pools = await getJson(`${GT}/networks/solana/tokens/${addr}/pools?page=1`);
  save("pools.json", pools);
  await sleep(1500);
  const topPool = pools.data?.[0]?.attributes?.address;
  if (topPool) {
    save("ohlcv.json", await getJson(`${GT}/networks/solana/pools/${topPool}/ohlcv/day?limit=30`));
    await sleep(1500);
    save("trades.json", await getJson(`${GT}/networks/solana/pools/${topPool}/trades`));
    await sleep(1500);
  }
  save("search.json", await getJson(`${GT}/search/pools?query=${encodeURIComponent(name === "bonk" ? "BONK" : "SOLQUEEN")}`));
  save("rpc-mint.json", await rpc("getAccountInfo", [addr, { encoding: "jsonParsed" }]));
  await sleep(1500);
  save("rpc-largest.json", await rpc("getTokenLargestAccounts", [addr]));
  await sleep(1500);
  save("rpc-wallet.json", await rpc("getTokenAccountsByOwner", [SAMPLE_WALLET, { mint: addr }, { encoding: "jsonParsed" }]));
}
console.log("done");
