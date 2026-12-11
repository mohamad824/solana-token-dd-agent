#!/usr/bin/env node
/**
 * dd — Solana token due-diligence CLI.
 *
 *   dd <token-address> [--wallet <address>] [--out memo.md] [--json]
 *   dd <ticker>                      (resolves via pool search)
 *   dd --sample bonk|sketchy         (offline, recorded fixtures)
 */
import { writeFileSync } from "node:fs";
import { isSolanaAddress, runDueDiligence } from "../core/analyze.js";
import { providerFromEnv } from "../core/coingecko.js";
import { loadSampleFixtures, SAMPLE_TOKENS, type SampleName } from "../core/fixtures.js";
import { renderMemo } from "../core/memo.js";
import { SolanaRpc } from "../core/solana.js";

interface Args {
  query: string | null;
  wallet: string | null;
  out: string | null;
  json: boolean;
  sample: SampleName | null;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { query: null, wallet: null, out: null, json: false, sample: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--wallet") args.wallet = argv[++i] ?? null;
    else if (a === "--out") args.out = argv[++i] ?? null;
    else if (a === "--json") args.json = true;
    else if (a === "--sample") {
      const v = argv[++i];
      if (v !== "bonk" && v !== "sketchy") throw new Error("--sample must be bonk or sketchy");
      args.sample = v;
    } else if (a === "--help" || a === "-h") {
      printHelp();
      process.exit(0);
    } else if (!a.startsWith("-") && !args.query) args.query = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function printHelp(): void {
  console.log(`dd — Solana token due-diligence agent

Usage:
  dd <token-address> [--wallet <address>] [--out <file>] [--json]
  dd <ticker-or-name>                resolve via CoinGecko pool search
  dd --sample bonk|sketchy           offline demo on recorded fixtures

Environment:
  COINGECKO_API_KEY   CoinGecko demo/pro key (without it, the keyless
                      GeckoTerminal mirror of CoinGecko onchain data is used)
  COINGECKO_API_PLAN  demo (default) | pro
  SOLANA_RPC_URL      read-only Solana RPC (default: public mainnet-beta)

Examples:
  dd DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
  dd BONK --out bonk-memo.md
  dd <token> --wallet <your-public-wallet>   # exposure check, read-only`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  let provider;
  let rpc: SolanaRpc;
  let address: string;

  if (args.sample) {
    const fx = loadSampleFixtures(args.sample);
    provider = providerFromEnv(fx.market);
    rpc = new SolanaRpc(undefined, fx.rpc);
    address = SAMPLE_TOKENS[args.sample].address;
    console.error(`[sample mode] ${SAMPLE_TOKENS[args.sample].label} — recorded fixtures, not live data`);
  } else {
    if (!args.query) {
      printHelp();
      process.exit(1);
    }
    provider = providerFromEnv();
    rpc = new SolanaRpc();
    if (isSolanaAddress(args.query)) {
      address = args.query.trim();
    } else {
      console.error(`Resolving "${args.query}" via pool search…`);
      const found = await provider.searchToken(args.query);
      if (found.value.length === 0) {
        console.error(`No Solana token found for "${args.query}". Try the token address directly.`);
        process.exit(1);
      }
      address = found.value[0].address;
      console.error(`Resolved to ${address} (${found.value[0].name}, top reserve $${found.value[0].reserveUsd?.toFixed(0) ?? "n/a"})`);
      if (found.value.length > 1) {
        console.error(`Note: ${found.value.length} candidate tokens matched; picked the one with the deepest pool. Pass an address to be exact.`);
      }
    }
  }

  if (args.wallet && !isSolanaAddress(args.wallet)) {
    console.error(`--wallet value "${args.wallet}" is not a valid Solana address`);
    process.exit(1);
  }

  const report = await runDueDiligence(provider, rpc, address, { wallet: args.wallet ?? undefined });

  if (args.json) {
    const out = JSON.stringify(report, null, 2);
    if (args.out) writeFileSync(args.out, out);
    else console.log(out);
    return;
  }
  const memo = renderMemo(report);
  if (args.out) {
    writeFileSync(args.out, memo);
    console.error(`Memo written to ${args.out} — verdict: ${report.risk.band.toUpperCase()} (${report.risk.score}/100)`);
  } else {
    console.log(memo);
  }
}

main().catch((err: unknown) => {
  console.error(`dd failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
