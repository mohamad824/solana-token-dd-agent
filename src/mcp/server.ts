#!/usr/bin/env node
/**
 * MCP server exposing the due-diligence agent to other agents.
 *
 * Tools:
 *   token_due_diligence  — full grounded memo for a Solana token
 *   wallet_exposure      — read-only check: does a wallet hold a token?
 *   discover_tokens      — ranked shortlist from new + trending pools
 *   compare_tokens       — side-by-side comparison of two tokens
 *
 * Run: npm run build && npm run mcp   (stdio transport)
 * Example client config (Claude Code / Cursor):
 *   { "mcpServers": { "solana-dd": { "command": "node", "args": ["dist/mcp/server.js"] } } }
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { isSolanaAddress, runDueDiligence } from "../core/analyze.js";
import { compareReports, renderCompare } from "../core/compare.js";
import { providerFromEnv } from "../core/coingecko.js";
import { renderDiscovery, runDiscovery } from "../core/discover.js";
import { JupiterClient } from "../core/jupiter.js";
import { renderMemo } from "../core/memo.js";
import { SolanaRpc } from "../core/solana.js";

const server = new McpServer({
  name: "solana-token-dd-agent",
  version: "0.1.0",
});

async function resolveAddress(query: string): Promise<string> {
  if (isSolanaAddress(query)) return query.trim();
  const provider = providerFromEnv();
  const found = await provider.searchToken(query);
  if (found.value.length === 0) throw new Error(`No Solana token found for "${query}"`);
  return found.value[0].address;
}

server.tool(
  "token_due_diligence",
  "Run grounded due diligence on a Solana token (early alpha & rug detection): liquidity, pool-vault-aware holder concentration, mint/freeze authorities (read from Solana RPC), Token-2022 extension risks, a simulated sell via Jupiter + RPC simulation (proves sellability without spending funds), buy/sell pressure, early-buyer and funding-cluster signals, price history, and category comparables — from CoinGecko onchain data. Returns a memo where every figure carries a source citation, a 0-100 risk score AND a 0-100 momentum (accumulation-signals) score with itemized evidence, red flags, and a proven-vs-unproven separation. Momentum signals are not price predictions. Use before buying, recommending, or trading an unfamiliar Solana token.",
  {
    token: z.string().describe("Solana token mint address, or a ticker/name to resolve via pool search (e.g. BONK)"),
    wallet: z.string().optional().describe("Optional public Solana wallet address for a read-only exposure check"),
    format: z.enum(["memo", "json"]).default("memo").describe("memo = markdown report; json = structured report object"),
    stressTest: z.boolean().optional().describe("v2: also run liquidity stress test (Jupiter sell quotes at $10/$100/$500/$1,000; simulated, not guaranteed execution)"),
    deepWallets: z.boolean().optional().describe("v2: funding-cluster checks over top-20 investor wallets instead of top-5 (more RPC calls)"),
  },
  async ({ token, wallet, format, stressTest, deepWallets }) => {
    const address = await resolveAddress(token);
    const report = await runDueDiligence(providerFromEnv(), new SolanaRpc(), address, {
      wallet,
      jupiter: new JupiterClient(),
      stressTest: stressTest ?? false,
      fundingWalletLimit: deepWallets ? 20 : undefined,
    });
    const text = format === "json" ? JSON.stringify(report, null, 2) : renderMemo(report);
    return { content: [{ type: "text", text }] };
  },
);

server.tool(
  "wallet_exposure",
  "Read-only check of whether a public Solana wallet holds a given token: balance, share of supply, and USD value at the retrieved price. Never signs anything.",
  {
    wallet: z.string().describe("Public Solana wallet address"),
    token: z.string().describe("Solana token mint address (or ticker to resolve)"),
  },
  async ({ wallet, token }) => {
    if (!isSolanaAddress(wallet)) throw new Error("wallet is not a valid Solana address");
    const address = await resolveAddress(token);
    const rpc = new SolanaRpc();
    const mint = await rpc.getMintInfo(address);
    const provider = providerFromEnv();
    let priceUsd: number | null = null;
    try {
      priceUsd = (await provider.getToken(address)).value.market.priceUsd;
    } catch {
      priceUsd = null;
    }
    const exposure = await rpc.getWalletExposure(wallet, address, mint.value.supplyUi, priceUsd);
    const e = exposure.value;
    const text = e.holdsToken
      ? `Wallet ${wallet} holds ${e.uiBalance} of token ${address} = ${e.pctOfSupply?.toFixed(4)}% of supply${e.valueUsd !== null ? ` (≈$${e.valueUsd.toFixed(2)})` : ""}. Source: ${exposure.source.provider} ${exposure.source.endpoint} at ${exposure.source.retrievedAt}.`
      : `Wallet ${wallet} holds none of token ${address}. Source: ${exposure.source.provider} ${exposure.source.endpoint} at ${exposure.source.retrievedAt}.`;
    return { content: [{ type: "text", text }] };
  },
);

server.tool(
  "discover_tokens",
  "Token discovery: scan new + trending Solana pools from CoinGecko onchain data, run the full dual-score due-diligence pipeline (risk + momentum, sellability simulation, LP structure) on each candidate, and return a ranked shortlist — momentum descending among tokens that are sellable and below the risk threshold. Excluded high-risk / no-route tokens are listed in a flagged section so nothing is hidden. Momentum signals are observed accumulation, not price predictions. Takes a few minutes (candidates are analyzed sequentially with pacing). Follow up with token_due_diligence on any shortlisted address for the full cited memo.",
  {
    limit: z.number().int().positive().max(25).default(12).describe("Max candidates to analyze"),
    minLiquidityUsd: z.number().nonnegative().default(1000).describe("Minimum pool reserve in USD for a candidate"),
    maxRisk: z.number().min(0).max(100).default(60).describe("Shortlist requires risk score below this"),
    format: z.enum(["markdown", "json"]).default("markdown").describe("markdown = ranked report; json = structured result (reports omitted)"),
  },
  async ({ limit, minLiquidityUsd, maxRisk, format }) => {
    const provider = providerFromEnv();
    const rpc = new SolanaRpc();
    const jupiter = new JupiterClient();
    const result = await runDiscovery(provider, (address) => runDueDiligence(provider, rpc, address, { jupiter }), {
      limit,
      minLiquidityUsd,
      maxRisk,
    });
    const text =
      format === "json"
        ? JSON.stringify(
            {
              ...result,
              shortlist: result.shortlist.map(({ report: _r, ...e }) => e),
              flagged: result.flagged.map(({ report: _r, ...e }) => e),
            },
            null,
            2,
          )
        : renderDiscovery(result);
    return { content: [{ type: "text", text }] };
  },
);


server.tool(
  "compare_tokens",
  "Compare two Solana tokens side by side with the same due-diligence core: risk score, momentum signals, simulated sellability, liquidity, holder concentration, LP structure, red flags, and data quality (including PROVISIONAL flags when critical data is missing). Returns an honest relative read (which is lower-risk, which shows stronger momentum) that explicitly is NOT a buy recommendation. Momentum is an accumulation signal, not a price prediction.",
  {
    tokenA: z.string().describe("First Solana token address or ticker"),
    tokenB: z.string().describe("Second Solana token address or ticker"),
    format: z.enum(["markdown", "json"]).default("markdown").describe("markdown = comparison table; json = structured comparison"),
  },
  async ({ tokenA, tokenB, format }) => {
    const provider = providerFromEnv();
    const rpc = new SolanaRpc();
    const jupiter = new JupiterClient();
    const addrA = await resolveAddress(tokenA);
    const addrB = await resolveAddress(tokenB);
    const reportA = await runDueDiligence(provider, rpc, addrA, { jupiter });
    const reportB = await runDueDiligence(provider, rpc, addrB, { jupiter });
    const result = compareReports(reportA, reportB);
    const text = format === "json" ? JSON.stringify(result, null, 2) : renderCompare(result);
    return { content: [{ type: "text", text }] };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
