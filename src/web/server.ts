/**
 * Web UI server — zero-dependency node:http.
 *   npm run build && npm run web   →  http://localhost:4173
 */
import { createServer } from "node:http";
import { isSolanaAddress, runDueDiligence } from "../core/analyze.js";
import { compareReports } from "../core/compare.js";
import { providerFromEnv } from "../core/coingecko.js";
import { runDiscovery } from "../core/discover.js";
import { loadDiscoverySample, loadFixturesFromDir, loadSampleFixtures, SAMPLE_TOKENS, type SampleName } from "../core/fixtures.js";
import { JupiterClient } from "../core/jupiter.js";
import { SolanaRpc } from "../core/solana.js";
import { PAGE_HTML } from "./page.js";

const PORT = Number(process.env.PORT || 4173);

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(payload);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(PAGE_HTML);
      return;
    }

    if (url.pathname === "/api/search") {
      const q = url.searchParams.get("q")?.trim() ?? "";
      if (!q) return json(res, 400, { error: "Missing q parameter" });
      const provider = providerFromEnv();
      const found = await provider.searchToken(q);
      return json(res, 200, { results: found.value.slice(0, 8), source: found.source });
    }

    if (url.pathname === "/api/dd") {
      const sample = url.searchParams.get("sample");
      const wallet = url.searchParams.get("wallet")?.trim() || undefined;
      let address = url.searchParams.get("address")?.trim() ?? "";

      if (sample === "bonk" || sample === "sketchy") {
        const name = sample as SampleName;
        const fx = loadSampleFixtures(name);
        const report = await runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS[name].address, { wallet, jupiter: new JupiterClient(fx.jupiter) });
        return json(res, 200, report);
      }

      if (!address) return json(res, 400, { error: "Missing address parameter" });
      const provider = providerFromEnv();
      if (!isSolanaAddress(address)) {
        const found = await provider.searchToken(address);
        if (found.value.length === 0) return json(res, 404, { error: `No Solana token found for "${address}"` });
        address = found.value[0].address;
      }
      if (wallet && !isSolanaAddress(wallet)) return json(res, 400, { error: "wallet is not a valid Solana address" });
      const report = await runDueDiligence(provider, new SolanaRpc(), address, { wallet, jupiter: new JupiterClient() });
      return json(res, 200, report);
    }


    if (url.pathname === "/api/compare") {
      if (url.searchParams.get("sample") === "1") {
        const runSample = (name: SampleName) => {
          const fx = loadSampleFixtures(name);
          return runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), SAMPLE_TOKENS[name].address, { jupiter: new JupiterClient(fx.jupiter) });
        };
        const [ra, rb] = [await runSample("bonk"), await runSample("sketchy")];
        return json(res, 200, compareReports(ra, rb));
      }
      const qa = url.searchParams.get("a")?.trim() ?? "";
      const qb = url.searchParams.get("b")?.trim() ?? "";
      if (!qa || !qb) return json(res, 400, { error: "Missing a/b parameters (or use ?sample=1)" });
      const provider = providerFromEnv();
      const resolve = async (q: string) => {
        if (isSolanaAddress(q)) return q;
        const found = await provider.searchToken(q);
        if (found.value.length === 0) throw new Error(`No Solana token found for "${q}"`);
        return found.value[0].address;
      };
      const rpc = new SolanaRpc();
      const jupiter = new JupiterClient();
      const ra = await runDueDiligence(provider, rpc, await resolve(qa), { jupiter });
      const rb = await runDueDiligence(provider, rpc, await resolve(qb), { jupiter });
      return json(res, 200, compareReports(ra, rb));
    }

    if (url.pathname === "/api/discover") {
      const limit = Math.min(25, Math.max(1, Number(url.searchParams.get("limit") ?? 8) || 8));
      const minLiquidityUsd = Math.max(0, Number(url.searchParams.get("minLiquidity") ?? 1000) || 0);
      const maxRisk = Math.min(100, Math.max(0, Number(url.searchParams.get("maxRisk") ?? 60) || 60));
      const strip = (d: Awaited<ReturnType<typeof runDiscovery>>) => ({
        ...d,
        shortlist: d.shortlist.map(({ report: _r, ...e }) => e),
        flagged: d.flagged.map(({ report: _r, ...e }) => e),
      });
      if (url.searchParams.get("sample") === "1") {
        const sample = loadDiscoverySample();
        const candidates = sample.candidates.map((c) => ({
          tokenAddress: c.address,
          tokenName: c.tokenName,
          poolAddress: c.poolAddress,
          dexId: c.dexId,
          reserveUsd: c.reserveUsd,
          poolCreatedAt: c.poolCreatedAt,
          source: c.source,
        }));
        const result = await runDiscovery(
          providerFromEnv(new Map()),
          async (address) => {
            const fx = loadFixturesFromDir(sample.dirFor(address));
            return runDueDiligence(providerFromEnv(fx.market), new SolanaRpc(undefined, fx.rpc), address, { jupiter: new JupiterClient(fx.jupiter) });
          },
          { limit, minLiquidityUsd: 0, maxRisk, paceMs: 0 },
          candidates,
        );
        result.providerMode = "sample";
        return json(res, 200, strip(result));
      }
      const provider = providerFromEnv();
      const rpc = new SolanaRpc();
      const jupiter = new JupiterClient();
      const result = await runDiscovery(provider, (address) => runDueDiligence(provider, rpc, address, { jupiter }), {
        limit,
        minLiquidityUsd,
        maxRisk,
      });
      return json(res, 200, strip(result));
    }

    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  } catch (err) {
    json(res, 502, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, () => {
  console.log(`Solana Token DD Agent — http://localhost:${PORT}`);
  console.log(process.env.COINGECKO_API_KEY ? "Data mode: CoinGecko API (key configured)" : "Data mode: keyless GeckoTerminal mirror (set COINGECKO_API_KEY for CoinGecko API)");
});
