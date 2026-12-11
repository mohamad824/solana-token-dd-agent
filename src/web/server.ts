/**
 * Web UI server — zero-dependency node:http.
 *   npm run build && npm run web   →  http://localhost:4173
 */
import { createServer } from "node:http";
import { isSolanaAddress, runDueDiligence } from "../core/analyze.js";
import { providerFromEnv } from "../core/coingecko.js";
import { loadSampleFixtures, SAMPLE_TOKENS, type SampleName } from "../core/fixtures.js";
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
