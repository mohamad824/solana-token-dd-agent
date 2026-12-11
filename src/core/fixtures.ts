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

function readIfExists(dir: string, file: string): unknown | undefined {
  const p = join(dir, file);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined;
}

/** Load a fixture set from an arbitrary directory (sample + validation sets). */
export function loadFixturesFromDir(dir: string): { market: Map<string, unknown>; rpc: Map<string, unknown>; jupiter: Map<string, unknown> } {
  const read = (file: string): unknown => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const market = new Map<string, unknown>([
    ["token", read("token.json")],
    ["tokenInfo", read("token-info.json")],
    ["pools", read("pools.json")],
    ["ohlcv", read("ohlcv.json")],
    ["trades", read("trades.json")],
    ["search", read("search.json")],
  ]);
  const solToken = readIfExists(dir, "sol-token.json");
  if (solToken !== undefined) market.set("solToken", solToken);
  const rpc = new Map<string, unknown>([
    ["rpcMint", read("rpc-mint.json")],
    ["rpcLargest", read("rpc-largest.json")],
    ["rpcWallet", read("rpc-wallet.json")],
  ]);
  const owners = readIfExists(dir, "rpc-owners.json");
  if (owners !== undefined) rpc.set("rpcOwners", owners);
  const simulate = readIfExists(dir, "rpc-simulate.json");
  if (simulate !== undefined) rpc.set("rpcSimulate", simulate);
  // LP-analysis fixtures (pool account data, LP mint/holders/owners).
  const accountData = readIfExists(dir, "rpc-account-data.json") as Record<string, unknown> | undefined;
  if (accountData) for (const [addr, body] of Object.entries(accountData)) rpc.set(`rpcAccountData:${addr}`, body);
  const lpMint = readIfExists(dir, "rpc-lp-mint.json");
  if (lpMint !== undefined) rpc.set("rpcLpMint", lpMint);
  const lpLargest = readIfExists(dir, "rpc-lp-largest.json");
  if (lpLargest !== undefined) rpc.set("rpcLpLargest", lpLargest);
  const lpLargestGpa = readIfExists(dir, "rpc-lp-largest-gpa.json");
  if (lpLargestGpa !== undefined) rpc.set("rpcLpLargestGpa", lpLargestGpa);
  const lpOwners = readIfExists(dir, "rpc-lp-owners.json");
  if (lpOwners !== undefined) rpc.set("rpcLpOwners", lpOwners);
  const lpPrograms = readIfExists(dir, "rpc-lp-owner-programs.json");
  if (lpPrograms !== undefined) rpc.set("rpcLpOwnerPrograms", lpPrograms);
  const creatorLp = readIfExists(dir, "rpc-creator-lp.json");
  if (creatorLp !== undefined) rpc.set("rpcCreatorLp", creatorLp);
  // Per-address signature/tx fixtures for funding-cluster checks.
  const sigs = readIfExists(dir, "rpc-signatures.json") as Record<string, unknown> | undefined;
  if (sigs) for (const [addr, body] of Object.entries(sigs)) rpc.set(`rpcSignatures:${addr}`, body);
  const txs = readIfExists(dir, "rpc-txs.json") as Record<string, unknown> | undefined;
  if (txs) for (const [sig, body] of Object.entries(txs)) rpc.set(`rpcTx:${sig}`, body);
  // Early-buyer holdings fixtures (wallet -> getTokenAccountsByOwner body).
  const walletMints = readIfExists(dir, "rpc-wallet-mints.json") as Record<string, unknown> | undefined;
  if (walletMints) for (const [addr, body] of Object.entries(walletMints)) rpc.set(`rpcWalletMints:${addr}`, body);
  const jupiter = new Map<string, unknown>();
  const jupQuote = readIfExists(dir, "jup-quote.json");
  if (jupQuote !== undefined) jupiter.set("jupQuote", jupQuote);
  const jupSwap = readIfExists(dir, "jup-swap.json");
  if (jupSwap !== undefined) jupiter.set("jupSwap", jupSwap);
  return { market, rpc, jupiter };
}

export function loadSampleFixtures(name: SampleName): { market: Map<string, unknown>; rpc: Map<string, unknown>; jupiter: Map<string, unknown> } {
  return loadFixturesFromDir(join(fixturesDir(), name));
}

export interface DiscoverySampleCandidate {
  address: string;
  /** Fixture directory relative to fixtures/ (e.g. "bonk", "validation/wif"). */
  dir: string;
  tokenName: string;
  poolAddress: string;
  dexId: string | null;
  reserveUsd: number | null;
  poolCreatedAt: string | null;
  source: "new" | "trending";
}

/** Recorded discovery candidates for `dd discover --sample` (offline). */
export function loadDiscoverySample(): { candidates: DiscoverySampleCandidate[]; dirFor: (address: string) => string } {
  const base = fixturesDir();
  const manifest = JSON.parse(readFileSync(join(base, "discovery", "candidates.json"), "utf8")) as {
    candidates: DiscoverySampleCandidate[];
  };
  return {
    candidates: manifest.candidates,
    dirFor: (address: string) => {
      const c = manifest.candidates.find((x) => x.address === address);
      if (!c) throw new Error(`No discovery sample fixture for ${address}`);
      return join(base, c.dir);
    },
  };
}

export function validationFixturesDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    const candidate = join(dir, "fixtures", "validation");
    if (existsSync(join(candidate, "manifest.json"))) return candidate;
    dir = dirname(dir);
  }
  throw new Error("fixtures/validation directory not found");
}
