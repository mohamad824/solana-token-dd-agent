/**
 * Sellability check via Jupiter + Solana RPC simulation.
 *
 * Proves a token can actually be sold without spending funds:
 *  1. Ask Jupiter for a sell quote (token -> SOL) for a small amount.
 *  2. Build the swap transaction with a real holder as the simulated seller.
 *  3. Run `simulateTransaction` (no signing, no sending).
 *
 * A missing route is itself evidence (no functioning sell path through the
 * main Solana aggregator). A failed simulation is reported with its error;
 * an "insufficient funds" failure caused by the simulated seller's balance
 * is labeled as inconclusive, never as a honeypot verdict.
 */
import type { SellabilityInfo, Sourced, SourceRef } from "./types.js";
import { SolanaRpc } from "./solana.js";

export const WSOL = "So11111111111111111111111111111111111111112";
const JUP_BASE = "https://lite-api.jup.ag/swap/v1";

export class JupiterError extends Error {
  constructor(
    message: string,
    readonly stage: "quote" | "swap",
  ) {
    super(message);
    this.name = "JupiterError";
  }
}

export interface JupiterQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: string;
  routePlan: Array<{ swapInfo: { label: string; ammKey: string } }>;
  swapUsdValue?: string;
  [k: string]: unknown;
}

type FetchFn = typeof fetch;

export class JupiterClient {
  private sourceCounter = 200; // Jupiter citations: S201+
  private readonly fixtures: Map<string, unknown> | null;
  private readonly fetchFn: FetchFn;

  constructor(fixtures?: Map<string, unknown>, fetchFn?: FetchFn) {
    this.fixtures = fixtures ?? null;
    this.fetchFn = fetchFn ?? fetch;
  }

  /** True when answering from recorded fixtures (single recorded quote). */
  get isSample(): boolean {
    return this.fixtures !== null;
  }

  /** Up to 3 attempts on network errors / 5xx, 30s timeout each. */
  private async fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1_500 * attempt));
      try {
        const res = await this.fetchFn(url, { ...init, signal: AbortSignal.timeout(30_000) });
        if (res.status >= 500 && attempt < 2) continue;
        return res;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  private nextSource(endpoint: string): SourceRef {
    this.sourceCounter += 1;
    return {
      id: `S${this.sourceCounter}`,
      provider: this.fixtures ? "Bundled sample fixture (recorded Jupiter response)" : "Jupiter API (lite)",
      endpoint,
      retrievedAt: new Date().toISOString(),
      ...(this.fixtures ? { sample: true } : {}),
    };
  }

  /** Sell quote. Returns null when Jupiter has no route (HTTP 400 "No routes found"). */
  async quoteSell(inputMint: string, amountRaw: string, slippageBps = 300): Promise<Sourced<JupiterQuote | null>> {
    const endpoint = `GET /swap/v1/quote?inputMint=${inputMint}&outputMint=SOL&amount=${amountRaw}&slippageBps=${slippageBps}`;
    const source = this.nextSource(endpoint);
    if (this.fixtures) {
      const body = this.fixtures.get("jupQuote") as { status?: number; body?: JupiterQuote } | undefined;
      if (!body) throw new JupiterError("No sample fixture for jupQuote", "quote");
      if (body.status && body.status >= 400) return { value: null, source };
      return { value: body.body ?? null, source };
    }
    let res: Response;
    try {
      res = await this.fetchWithRetry(`${JUP_BASE}/quote?inputMint=${inputMint}&outputMint=${WSOL}&amount=${amountRaw}&slippageBps=${slippageBps}`, {
        headers: { accept: "application/json" },
      });
    } catch (err) {
      throw new JupiterError(`Network error calling Jupiter quote: ${(err as Error).message}`, "quote");
    }
    if (res.status === 400) {
      // Jupiter returns 400 with an error body when no route exists.
      return { value: null, source };
    }
    if (!res.ok) throw new JupiterError(`Jupiter quote failed: HTTP ${res.status}`, "quote");
    return { value: (await res.json()) as JupiterQuote, source };
  }

  /** Build (but never send) the swap transaction for a simulated seller. */
  async buildSwapTx(quote: JupiterQuote, userPublicKey: string): Promise<Sourced<string>> {
    const endpoint = "POST /swap/v1/swap";
    const source = this.nextSource(endpoint);
    if (this.fixtures) {
      const body = this.fixtures.get("jupSwap") as { swapTransaction?: string } | undefined;
      if (!body?.swapTransaction) throw new JupiterError("No sample fixture for jupSwap", "swap");
      return { value: body.swapTransaction, source };
    }
    let res: Response;
    try {
      res = await this.fetchWithRetry(`${JUP_BASE}/swap`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quoteResponse: quote, userPublicKey, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
      });
    } catch (err) {
      throw new JupiterError(`Network error calling Jupiter swap: ${(err as Error).message}`, "swap");
    }
    if (!res.ok) throw new JupiterError(`Jupiter swap build failed: HTTP ${res.status}`, "swap");
    const body = (await res.json()) as { swapTransaction?: string };
    if (!body.swapTransaction) throw new JupiterError("Jupiter swap response carried no transaction", "swap");
    return { value: body.swapTransaction, source };
  }
}

export interface SellabilityInputs {
  tokenAddress: string;
  decimals: number | null;
  marketPriceUsd: number | null;
  solPriceUsd: number | null;
  /** A real holder wallet to simulate as seller, with its UI balance. */
  simulatedSeller: { wallet: string; uiBalance: number } | null;
  /** Declared Token-2022 transfer fee %, when known (explains part of any shortfall). */
  declaredTransferFeePct: number | null;
  /** Target sell size in USD (default $10). */
  targetUsd?: number;
}

const INSUFFICIENT_FUNDS_RE = /insufficient|0x1\b|custom program error: 0x1/i;

/**
 * Run the full sellability check. Never throws for market outcomes
 * (no-route / simulation failure are results, not exceptions); throws only
 * on transport failures so the caller can record a data gap.
 */
export async function checkSellability(
  jupiter: JupiterClient,
  rpc: SolanaRpc,
  inputs: SellabilityInputs,
  collectSource: (s: SourceRef) => void,
): Promise<Sourced<SellabilityInfo>> {
  const { tokenAddress, decimals, marketPriceUsd, solPriceUsd, simulatedSeller } = inputs;
  const targetUsd = inputs.targetUsd ?? 10;

  // Sell amount: ~$10 worth, bounded by the simulated seller's balance.
  // Dead tokens may have no quoted price; then size from the seller's
  // balance (1%) so the no-route outcome can still be proven.
  let sellUi: number | null = null;
  if (marketPriceUsd && marketPriceUsd > 0) sellUi = targetUsd / marketPriceUsd;
  if (simulatedSeller && sellUi !== null) sellUi = Math.min(sellUi, simulatedSeller.uiBalance * 0.5);
  if (sellUi === null && simulatedSeller && simulatedSeller.uiBalance > 0) sellUi = simulatedSeller.uiBalance * 0.01;
  if (sellUi === null || decimals === null || sellUi <= 0) {
    throw new JupiterError("Cannot size a sell amount (missing price or decimals)", "quote");
  }
  const amountRaw = BigInt(Math.max(1, Math.floor(sellUi * 10 ** decimals))).toString();

  const quoteRes = await jupiter.quoteSell(tokenAddress, amountRaw);
  collectSource(quoteRes.source);
  const quote = quoteRes.value;

  if (!quote) {
    return {
      source: quoteRes.source,
      value: {
        status: "no-route",
        sellAmountUi: sellUi,
        simulatedSeller: simulatedSeller?.wallet ?? null,
        quote: null,
        simulation: null,
        impliedPriceUsd: null,
        marketPriceUsd,
        shortfallPct: null,
        priceImpactPct: null,
        effectiveTaxPct: null,
        note: "Jupiter returned no sell route for this token. That proves there is no functioning sell path through the main Solana aggregator right now; it does not by itself prove a honeypot (a direct pool swap might still work).",
      },
    };
  }

  const outSol = Number(quote.outAmount) / 1e9;
  const priceImpactPct = Number(quote.priceImpactPct);
  // The quote's inAmount is the ground truth for what was actually quoted;
  // use it (not the requested size) for implied-price math.
  const quotedSellUi = Number(quote.inAmount) / 10 ** decimals;
  const effectiveSellUi = quotedSellUi > 0 ? quotedSellUi : sellUi;
  const impliedPriceUsd = solPriceUsd !== null && effectiveSellUi > 0 ? (outSol * solPriceUsd) / effectiveSellUi : null;
  const shortfallPct =
    impliedPriceUsd !== null && marketPriceUsd !== null && marketPriceUsd > 0
      ? (1 - impliedPriceUsd / marketPriceUsd) * 100
      : null;
  // Effective tax = shortfall not explained by quoted price impact.
  const effectiveTaxPct =
    shortfallPct !== null && Number.isFinite(priceImpactPct) ? Math.max(0, shortfallPct - priceImpactPct) : null;

  const quoteInfo = {
    inAmountRaw: quote.inAmount,
    outAmountSol: outSol,
    routeLabels: (quote.routePlan ?? []).map((r) => r.swapInfo.label),
    slippageBps: 300,
  };

  if (!simulatedSeller) {
    return {
      source: quoteRes.source,
      value: {
        status: "unknown",
        sellAmountUi: effectiveSellUi,
        simulatedSeller: null,
        quote: quoteInfo,
        simulation: null,
        impliedPriceUsd,
        marketPriceUsd,
        shortfallPct,
        priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : null,
        effectiveTaxPct,
        note: "A Jupiter sell quote exists, but no holder wallet was available to simulate the sale from, so sellability is quote-proven only, not simulation-proven.",
      },
    };
  }

  const swapRes = await jupiter.buildSwapTx(quote, simulatedSeller.wallet);
  collectSource(swapRes.source);
  const simRes = await rpc.simulateTransaction(swapRes.value);
  collectSource(simRes.source);
  const sim = simRes.value;
  const logText = sim.logs.join("\n");
  const insufficient = sim.err !== null && INSUFFICIENT_FUNDS_RE.test(`${sim.err} ${logText}`);

  if (sim.err === null) {
    return {
      source: simRes.source,
      value: {
        status: "sellable",
        sellAmountUi: effectiveSellUi,
        simulatedSeller: simulatedSeller.wallet,
        quote: quoteInfo,
        simulation: { ok: true, err: null, unitsConsumed: sim.unitsConsumed, logTail: sim.logs.slice(-5) },
        impliedPriceUsd,
        marketPriceUsd,
        shortfallPct,
        priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : null,
        effectiveTaxPct,
        note: `Sell simulation succeeded from holder wallet ${simulatedSeller.wallet} (no transaction was signed or sent). Shortfall vs market price includes quoted price impact${inputs.declaredTransferFeePct ? ` and the declared ${inputs.declaredTransferFeePct}% Token-2022 transfer fee` : ""}.`,
      },
    };
  }

  return {
    source: simRes.source,
    value: {
      status: insufficient ? "unknown" : "simulation-failed",
      sellAmountUi: effectiveSellUi,
      simulatedSeller: simulatedSeller.wallet,
      quote: quoteInfo,
      simulation: { ok: false, err: sim.err, unitsConsumed: sim.unitsConsumed, logTail: sim.logs.slice(-5) },
      impliedPriceUsd,
      marketPriceUsd,
      shortfallPct,
      priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : null,
      effectiveTaxPct,
      note: insufficient
        ? "Simulation failed with an insufficient-funds style error from the simulated seller — inconclusive for honeypot purposes (the failure may reflect the seller's balances/fees, not a sell block)."
        : "Sell simulation failed on-chain logic (not an insufficient-funds error). A quoted route exists but executing the sale reverts — treat as a strong honeypot/sell-block signal until explained.",
    },
  };
}
