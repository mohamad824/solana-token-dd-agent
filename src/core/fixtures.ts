/**
 * Sample-mode fixtures: real API responses recorded on 2026-12-11, bundled so
 * the agent runs end to end with no API key and no network. Every figure
 * produced in sample mode is labeled as a sample in its citation.
 *
 * Regenerate with `npm run fixtures:capture` (see scripts/capture-fixtures.mjs).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type SampleName = "bonk" | "sketchy";

export const SAMPLE_TOKENS: Record<SampleName, { address: string; label: string }> = {
  bonk: { address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", label: "Bonk (established memecoin)" },
  sketchy: { address: "EruZxq4mKNF1xTyHEjN5qEBifDuSDrUjp6bGB6skpump", label: "Solana Queen (minutes-old pump.fun token at capture time)" },
};

function fixturesDir(): string {
  // Walk up from this module until a fixtures/ directory is found
  // (works from dist/, dist-test/, and src/ layouts).
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    const candidate = join(dir, "fixtures");
    if (existsSync(join(candidate, "bonk", "token.json"))) return candidate;
    dir = dirname(dir);
  }
  throw new Error("fixtures/ directory not found — run from the project root");
}

export function loadSampleFixtures(name: SampleName): { market: Map<string, unknown>; rpc: Map<string, unknown> } {
  const dir = join(fixturesDir(), name);
  const read = (file: string): unknown => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const market = new Map<string, unknown>([
    ["token", read("token.json")],
    ["tokenInfo", read("token-info.json")],
    ["pools", read("pools.json")],
    ["ohlcv", read("ohlcv.json")],
    ["trades", read("trades.json")],
    ["search", read("search.json")],
  ]);
  const rpc = new Map<string, unknown>([
    ["rpcMint", read("rpc-mint.json")],
    ["rpcLargest", read("rpc-largest.json")],
    ["rpcWallet", read("rpc-wallet.json")],
  ]);
  return { market, rpc };
}
