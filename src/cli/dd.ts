#!/usr/bin/env node
/**
 * dd — Solana token due-diligence CLI (early alpha & rug detection).
 *
 *   dd <token-address> [--wallet <address>] [--out memo.md] [--json]
 *   dd <ticker>                      (resolves via pool search)
 *   dd --sample bonk|sketchy         (offline, recorded fixtures)
 *   dd <token> --watch <minutes>     (re-run on an interval; alert on
 *                                     risk-band change or >20% liquidity drop)
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { isSolanaAddress, runDueDiligence, snapshotOf, type Snapshot } from "../core/analyze.js";
import { compareReports, renderCompare } from "../core/compare.js";
import { providerFromEnv } from "../core/coingecko.js";
import { renderDiscovery, runDiscovery } from "../core/discover.js";
import { loadDiscoverySample, loadFixturesFromDir, loadSampleFixtures, SAMPLE_TOKENS, type SampleName } from "../core/fixtures.js";
import { JupiterClient } from "../core/jupiter.js";
import { renderMemo } from "../core/memo.js";
import { alertEventLine, DEFAULT_ALERT_CONFIG, diffSnapshotsStructured, statusEventLine } from "../core/monitor.js";
import { SolanaRpc } from "../core/solana.js";
import type { DiscoveryCandidate, DueDiligenceReport } from "../core/types.js";

interface Args {
  query: string | null;
  wallet: string | null;
  out: string | null;
  json: boolean;
  sample: SampleName | null;
  watchMinutes: number | null;
  discover: boolean;
  compare: boolean;
  query2: string | null;
  sampleCompare: boolean;
  sampleDiscover: boolean;
  limit: number | null;
  stress: boolean;
  deepWallets: boolean;
  watchLog: string | null;
  alertLiquidityDrop: number | null;
  minLiquidity: number | null;
  maxRisk: number | null;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    query: null,
    wallet: null,
    out: null,
    json: false,
    sample: null,
    watchMinutes: null,
    discover: false,
    compare: false,
    query2: null,
    sampleCompare: false,
    sampleDiscover: false,
    limit: null,
    minLiquidity: null,
    maxRisk: null,
    stress: false,
    deepWallets: false,
    watchLog: null,
    alertLiquidityDrop: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "discover" && !args.query && !args.discover && !args.compare) args.discover = true;
    else if (a === "compare" && !args.query && !args.compare && !args.discover) args.compare = true;
    else if (a === "--wallet") args.wallet = argv[++i] ?? null;
    else if (a === "--out") args.out = argv[++i] ?? null;
    else if (a === "--json") args.json = true;
    else if (a === "--limit") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v <= 0) throw new Error("--limit needs a positive integer");
      args.limit = v;
    } else if (a === "--min-liquidity") {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v < 0) throw new Error("--min-liquidity needs a non-negative USD amount");
      args.minLiquidity = v;
    } else if (a === "--max-risk") {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v < 0 || v > 100) throw new Error("--max-risk needs a score between 0 and 100");
      args.maxRisk = v;
    } else if (a === "--stress") args.stress = true;
    else if (a === "--deep-wallets") args.deepWallets = true;
    else if (a === "--watch-log") args.watchLog = argv[++i] ?? null;
    else if (a === "--alert-liquidity-drop") {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v <= 0 || v >= 100) throw new Error("--alert-liquidity-drop needs a percent between 0 and 100");
      args.alertLiquidityDrop = v;
    } else if (a === "--watch") {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v <= 0) throw new Error("--watch needs a positive number of minutes");
      args.watchMinutes = v;
    } else if (a === "--sample") {
      const v = argv[i + 1];
      if (v === "bonk" || v === "sketchy") {
        args.sample = v;
        i++;
      } else if (args.discover) args.sampleDiscover = true;
      else if (args.compare) args.sampleCompare = true;
      else throw new Error("--sample must be bonk or sketchy (or use `dd discover --sample` / `dd compare --sample`)");
    } else if (a === "--help" || a === "-h") {
      printHelp();
      process.exit(0);
    } else if (!a.startsWith("-") && !args.query) args.query = a;
    else if (!a.startsWith("-") && args.compare && !args.query2) args.query2 = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function printHelp(): void {
  console.log(`dd — Solana Token DD: Early Alpha & Rug Detection Agent

Usage:
  dd <token-address> [--wallet <address>] [--out <file>] [--json]
  dd <ticker-or-name>                resolve via CoinGecko pool search
  dd --sample bonk|sketchy           offline demo on recorded fixtures
  dd <token> --watch <minutes>       re-run every N minutes; prints a one-line
                                     status each cycle and ALERTS on risk-band
                                     change, >20% liquidity drop, or LP
                                     withdrawal signals (Ctrl+C stops)
  dd discover [--limit N] [--min-liquidity USD] [--max-risk N] [--json] [--out <file>]
                                     scan new + trending Solana pools, run the
                                     full dual-score pipeline on each candidate,
                                     and print a ranked shortlist (momentum
                                     desc among sellable, low-risk tokens);
                                     excluded tokens are shown in a flagged
                                     section — nothing is hidden
  dd discover --sample               offline discovery on recorded fixtures
  dd compare <tokenA> <tokenB>       side-by-side risk/momentum/sellability/
                                     liquidity/holder/LP/data-quality table
                                     with an honest relative read (never a
                                     buy recommendation) [--json] [--out <file>]
  dd compare --sample                offline compare: BONK vs sketchy sample

v2 options (additive; defaults unchanged):
  --stress                           liquidity stress test: Jupiter sell quotes
                                     at $10/$100/$500/$1,000 (simulated only)
  --deep-wallets                     funding-cluster checks over top-20 investor
                                     wallets instead of top-5 (more RPC calls)
  --watch-log <file>                 with --watch: append JSONL status/alert
                                     events to <file> (historical event log)
  --alert-liquidity-drop <pct>       with --watch: liquidity-drop alert
                                     threshold percent (default 20)

Environment:
  COINGECKO_API_KEY   CoinGecko demo/pro key (without it, the keyless
                      GeckoTerminal mirror of CoinGecko onchain data is used)
  COINGECKO_API_PLAN  demo (default) | pro
  SOLANA_RPC_URL      read-only Solana RPC (tried first; public endpoints
                      are used as fallbacks on rate limits)

Examples:
  dd DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
  dd BONK --out bonk-memo.md
  dd <token> --wallet <your-public-wallet>   # exposure check, read-only
  dd <token> --watch 5                       # monitor a fresh launch`);
}

function usd(n: number | null): string {
  if (n === null) return "n/a";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

function statusLine(s: Snapshot): string {
  const lp =
    s.lpSupplyUi !== null
      ? ` · LP supply ${s.lpSupplyUi.toFixed(2)}${s.creatorLpPct !== null ? ` (creator ${s.creatorLpPct.toFixed(1)}%)` : ""}`
      : s.curveProgressPct !== null
        ? ` · curve ${s.curveProgressPct.toFixed(1)}%`
        : "";
  return `[${s.at}] risk ${s.score}/100 (${s.band}) · momentum ${s.momentumScore}/100 · liquidity ${usd(s.totalReserveUsd)} · price ${s.priceUsd === null ? "n/a" : `$${s.priceUsd}`}${lp}`;
}

async function runDiscoverCommand(args: Args): Promise<void> {
  let result;
  if (args.sampleDiscover) {
    const sample = loadDiscoverySample();
    const candidates: DiscoveryCandidate[] = sample.candidates.map((c) => ({
      tokenAddress: c.address,
      tokenName: c.tokenName,
      poolAddress: c.poolAddress,
      dexId: c.dexId,
      reserveUsd: c.reserveUsd,
      poolCreatedAt: c.poolCreatedAt,
      source: c.source,
    }));
    console.error("[sample mode] discovery on recorded fixtures — not live data");
    result = await runDiscovery(
      providerFromEnv(new Map()),
      async (address) => {
        const fx = loadFixturesFromDir(sample.dirFor(address));
        return runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), address, {
          jupiter: new JupiterClient(fx.jupiter),
        });
      },
      {
        limit: args.limit ?? undefined,
        minLiquidityUsd: args.minLiquidity ?? 0,
        maxRisk: args.maxRisk ?? undefined,
        paceMs: 0,
        onProgress: (m) => console.error(m),
      },
      candidates,
    );
    result.providerMode = "sample";
  } else {
    const provider = providerFromEnv();
    const rpc = new SolanaRpc();
    const jupiter = new JupiterClient();
    result = await runDiscovery(
      provider,
      (address) => runDueDiligence(provider, rpc, address, { jupiter }),
      {
        limit: args.limit ?? undefined,
        minLiquidityUsd: args.minLiquidity ?? undefined,
        maxRisk: args.maxRisk ?? undefined,
        onProgress: (m) => console.error(m),
      },
    );
  }
  const out = args.json
    ? JSON.stringify({ ...result, shortlist: result.shortlist.map(({ report: _r, ...e }) => e), flagged: result.flagged.map(({ report: _r, ...e }) => e) }, null, 2)
    : renderDiscovery(result);
  if (args.out) {
    writeFileSync(args.out, out);
    console.error(`Discovery report written to ${args.out} — ${result.shortlist.length} shortlisted, ${result.flagged.length} flagged, ${result.failures.length} failed`);
  } else {
    console.log(out);
  }
}


async function resolveQuery(provider: ReturnType<typeof providerFromEnv>, query: string): Promise<string> {
  if (isSolanaAddress(query)) return query.trim();
  console.error(`Resolving "${query}" via pool search…`);
  const found = await provider.searchToken(query);
  if (found.value.length === 0) throw new Error(`No Solana token found for "${query}". Try the token address directly.`);
  console.error(`Resolved to ${found.value[0].address} (${found.value[0].name})`);
  return found.value[0].address;
}

async function runCompareCommand(args: Args): Promise<void> {
  let reportA: DueDiligenceReport;
  let reportB: DueDiligenceReport;
  if (args.sampleCompare || args.sample) {
    console.error("[sample mode] compare BONK vs sketchy — recorded fixtures, not live data");
    const runSample = (name: SampleName) => {
      const fx = loadSampleFixtures(name);
      return runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS[name].address, {
        jupiter: new JupiterClient(fx.jupiter),
      });
    };
    reportA = await runSample("bonk");
    reportB = await runSample("sketchy");
  } else {
    if (!args.query || !args.query2) throw new Error("usage: dd compare <tokenA> <tokenB>  (or dd compare --sample)");
    const provider = providerFromEnv();
    const rpc = new SolanaRpc();
    const jupiter = new JupiterClient();
    const addrA = await resolveQuery(provider, args.query);
    const addrB = await resolveQuery(provider, args.query2);
    reportA = await runDueDiligence(provider, rpc, addrA, { jupiter, stressTest: args.stress, fundingWalletLimit: args.deepWallets ? 20 : undefined });
    reportB = await runDueDiligence(provider, rpc, addrB, { jupiter, stressTest: args.stress, fundingWalletLimit: args.deepWallets ? 20 : undefined });
  }
  const result = compareReports(reportA, reportB);
  const out = args.json ? JSON.stringify(result, null, 2) : renderCompare(result);
  if (args.out) {
    writeFileSync(args.out, out);
    console.error(`Compare report written to ${args.out}`);
  } else {
    console.log(out);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.discover) {
    await runDiscoverCommand(args);
    return;
  }
  if (args.compare) {
    await runCompareCommand(args);
    return;
  }

  let provider;
  let rpc: SolanaRpc;
  let jupiter: JupiterClient;
  let address: string;

  if (args.sample) {
    const fx = loadSampleFixtures(args.sample);
    provider = providerFromEnv(fx.market);
    rpc = new SolanaRpc(undefined, fx.rpc);
    jupiter = new JupiterClient(fx.jupiter);
    address = SAMPLE_TOKENS[args.sample].address;
    console.error(`[sample mode] ${SAMPLE_TOKENS[args.sample].label} — recorded fixtures, not live data`);
  } else {
    if (!args.query) {
      printHelp();
      process.exit(1);
    }
    provider = providerFromEnv();
    rpc = new SolanaRpc();
    jupiter = new JupiterClient();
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

  const runOnce = (): Promise<DueDiligenceReport> =>
    runDueDiligence(provider, rpc, address, {
      wallet: args.wallet ?? undefined,
      jupiter,
      stressTest: args.stress,
      fundingWalletLimit: args.deepWallets ? 20 : undefined,
    });

  if (args.watchMinutes !== null) {
    console.error(`Watching ${address} every ${args.watchMinutes} minute(s). Alerts: risk-band change, liquidity drop >20%, momentum crossing into strong. Ctrl+C to stop.`);
    let prev: Snapshot | null = null;
    for (;;) {
      try {
        const report = await runOnce();
        const snap = snapshotOf(report);
        console.log(statusLine(snap));
        if (args.watchLog) appendFileSync(args.watchLog, statusEventLine(snap, address) + "\n");
        if (prev) {
          const config = { ...DEFAULT_ALERT_CONFIG, ...(args.alertLiquidityDrop !== null ? { liquidityDropPct: args.alertLiquidityDrop } : {}) };
          for (const event of diffSnapshotsStructured(prev, snap, config)) {
            console.log(`  🚨 ALERT: ${event.message}`);
            if (args.watchLog) appendFileSync(args.watchLog, alertEventLine(event, address) + "\n");
          }
        }
        prev = snap;
        if (args.out) writeFileSync(args.out, renderMemo(report));
      } catch (err) {
        console.error(`watch cycle failed: ${err instanceof Error ? err.message : String(err)} (retrying next cycle)`);
      }
      await new Promise((r) => setTimeout(r, (args.watchMinutes as number) * 60_000));
    }
  }

  const report = await runOnce();

  if (args.json) {
    const out = JSON.stringify(report, null, 2);
    if (args.out) writeFileSync(args.out, out);
    else console.log(out);
    return;
  }
  const memo = renderMemo(report);
  if (args.out) {
    writeFileSync(args.out, memo);
    console.error(
      `Memo written to ${args.out} — verdict: ${report.risk.band.toUpperCase()} risk (${report.risk.score}/100), momentum ${report.momentum.score}/100 (${report.momentum.band})`,
    );
  } else {
    console.log(memo);
  }
}

main().catch((err: unknown) => {
  console.error(`dd failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
