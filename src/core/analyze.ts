/**
 * Due-diligence orchestration + risk & momentum scoring.
 *
 * Data collection is failure-tolerant: each section is fetched independently,
 * and a failed section becomes an explicit data gap in the report — never a
 * fabricated number. Both scores are transparent sums of itemized points;
 * every point cites the sourced figure that earned it.
 *
 * Risk score (0–100): structural rug risk — liquidity, concentration
 * (pool-vault-aware), authorities, sellability simulation, sell pressure,
 * insider/funding signals.
 *
 * Momentum score (0–100): observable accumulation signals only — buyer
 * growth, buy pressure, liquidity depth vs age, holder inflow, volume
 * acceleration, early-accumulation pattern. Signals, not predictions:
 * momentum never implies future price.
 */
import { MarketDataProvider, ProviderError } from "./coingecko.js";
import { diffSnapshotsStructured } from "./monitor.js";
import { computeDataQuality } from "./quality.js";
import { runLiquidityStress } from "./stress.js";
import { buildWalletIntel } from "./wallet-intel.js";
import { checkSellability, JupiterClient } from "./jupiter.js";
import { analyzeLp } from "./lp.js";
import { funderFromTx, isOnCurve, RpcError, SolanaRpc, type AccountOwnerInfo } from "./solana.js";
import type {
  ConcentrationInfo,
  DataGap,
  DueDiligenceReport,
  LabeledAccount,
  LargestAccount,
  MomentumInfo,
  MomentumSignal,
  PoolInfo,
  PressureInfo,
  RiskItem,
  SecurityInfo,
  SniperInfo,
  Snapshot,
  Sourced,
  SourceRef,
  TradeInfo,
} from "./types.js";

export type { Snapshot };

export interface AnalyzeOptions {
  wallet?: string;
  /** Jupiter client for the sellability simulation; omitted = section skipped with a gap note. */
  jupiter?: JupiterClient;
  /** v2 (P3): also run the $10/$100/$500/$1,000 liquidity stress test (4 extra Jupiter quotes). */
  stressTest?: boolean;
  /** v2 (P2): investor wallets checked for funding clusters (default 5, deep mode 20). */
  fundingWalletLimit?: number;
}

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(s: string): boolean {
  return SOLANA_ADDRESS_RE.test(s.trim());
}

function errReason(err: unknown): string {
  if (err instanceof ProviderError || err instanceof RpcError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

async function attempt<T>(fn: () => Promise<Sourced<T>>, section: string, gaps: DataGap[]): Promise<Sourced<T> | null> {
  try {
    return await fn();
  } catch (err) {
    gaps.push({ section, reason: errReason(err) });
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Pool-vault-aware concentration labeling.                            */
/* ------------------------------------------------------------------ */

export function labelAccounts(
  largest: LargestAccount[],
  owners: AccountOwnerInfo[] | null,
  poolAddresses: Set<string>,
): LabeledAccount[] {
  const ownerByAddress = new Map((owners ?? []).map((o) => [o.address, o]));
  return largest.map((a) => {
    const info = ownerByAddress.get(a.address);
    const owner = info?.owner ?? null;
    if (poolAddresses.has(a.address)) {
      return { ...a, owner, kind: "pool-vault" as const, labelReason: "account address is an indexed pool address" };
    }
    if (owner && poolAddresses.has(owner)) {
      return { ...a, owner, kind: "pool-vault" as const, labelReason: "owned by an indexed pool address" };
    }
    if (owner && !isOnCurve(owner)) {
      return {
        ...a,
        owner,
        kind: "program-vault" as const,
        labelReason: "owner is off-curve (a program PDA — pool/custodian vault, not a normal wallet)",
      };
    }
    if (owner) {
      return { ...a, owner, kind: "investor" as const, labelReason: "owner is an on-curve wallet" };
    }
    return { ...a, owner: null, kind: "unknown" as const, labelReason: "account owner not retrieved" };
  });
}

export function computeConcentration(labeled: LabeledAccount[], labelingAvailable: boolean): ConcentrationInfo {
  const pct = (a: LabeledAccount) => a.pctOfSupply ?? 0;
  const top10All = labeled.length ? labeled.slice(0, 10).reduce((s, a) => s + pct(a), 0) : null;
  // Investor concentration is per OWNER WALLET, not per token account: one
  // wallet holding through two token accounts is one holder.
  const byOwner = new Map<string, number>();
  for (const a of labeled) {
    if (a.kind === "investor" && a.owner) byOwner.set(a.owner, (byOwner.get(a.owner) ?? 0) + pct(a));
  }
  const ownersSorted = [...byOwner.entries()].sort((x, y) => y[1] - x[1]);
  const top10Investor = labelingAvailable && ownersSorted.length ? ownersSorted.slice(0, 10).reduce((s, [, p]) => s + p, 0) : null;
  const vaultShare = labeled.length
    ? labeled.filter((a) => a.kind === "pool-vault" || a.kind === "program-vault").reduce((s, a) => s + pct(a), 0)
    : null;
  return {
    top10AllPct: top10All,
    top10InvestorPct: top10Investor,
    largestInvestorPct: ownersSorted[0]?.[1] ?? null,
    largestInvestorWallet: ownersSorted[0]?.[0] ?? null,
    vaultSharePct: vaultShare,
    labeledAccounts: labeled,
    labelingAvailable,
  };
}

/* ------------------------------------------------------------------ */
/* Buy/sell pressure from recent trades.                               */
/* ------------------------------------------------------------------ */

export function computePressure(trades: TradeInfo[]): PressureInfo {
  const buys = trades.filter((t) => t.kind === "buy");
  const sells = trades.filter((t) => t.kind === "sell");
  const buyVol = buys.reduce((s, t) => s + (t.volumeUsd ?? 0), 0);
  const sellVol = sells.reduce((s, t) => s + (t.volumeUsd ?? 0), 0);
  const total = buyVol + sellVol;
  const largestSell = sells.reduce((m, t) => Math.max(m, t.volumeUsd ?? 0), 0);
  const sorted = [...trades].sort((a, b) => a.blockTimestamp.localeCompare(b.blockTimestamp));
  return {
    tradesAnalyzed: trades.length,
    windowFrom: sorted[0]?.blockTimestamp ?? null,
    windowTo: sorted[sorted.length - 1]?.blockTimestamp ?? null,
    buyCount: buys.length,
    sellCount: sells.length,
    buyVolumeUsd: trades.length ? buyVol : null,
    sellVolumeUsd: trades.length ? sellVol : null,
    buySharePct: total > 0 ? (buyVol / total) * 100 : null,
    uniqueBuyers: new Set(buys.map((t) => t.fromAddress).filter(Boolean)).size,
    uniqueSellers: new Set(sells.map((t) => t.fromAddress).filter(Boolean)).size,
    largestSellSharePct: sellVol > 0 ? (largestSell / sellVol) * 100 : null,
  };
}

/* ------------------------------------------------------------------ */
/* Early-buyer (sniper) concentration.                                 */
/* ------------------------------------------------------------------ */

export function computeEarlyBuyers(
  trades: TradeInfo[],
  poolCreatedAt: string | null,
): { sharePct: number | null; count: number | null; gap: string | null } {
  if (!poolCreatedAt) return { sharePct: null, count: null, gap: "top pool creation time unavailable" };
  if (trades.length === 0) return { sharePct: null, count: null, gap: "no indexed trades available" };
  const t0 = new Date(poolCreatedAt).getTime();
  const firstHourEnd = t0 + 3_600_000;
  const sorted = [...trades].sort((a, b) => a.blockTimestamp.localeCompare(b.blockTimestamp));
  const oldest = new Date(sorted[0].blockTimestamp).getTime();
  if (oldest > firstHourEnd) {
    return {
      sharePct: null,
      count: null,
      gap: `indexed trades window starts ${sorted[0].blockTimestamp}, after the pool's first hour (pool created ${poolCreatedAt}) — early-buyer share cannot be reconstructed from this window`,
    };
  }
  const buys = sorted.filter((t) => t.kind === "buy");
  const totalBuyVol = buys.reduce((s, t) => s + (t.volumeUsd ?? 0), 0);
  const early = buys.filter((t) => new Date(t.blockTimestamp).getTime() <= firstHourEnd);
  const earlyVol = early.reduce((s, t) => s + (t.volumeUsd ?? 0), 0);
  return {
    sharePct: totalBuyVol > 0 ? (earlyVol / totalBuyVol) * 100 : null,
    count: new Set(early.map((t) => t.fromAddress).filter(Boolean)).size,
    gap: null,
  };
}

/** Wallets that first bought within the pool's first hour (by buy volume desc). */
export function earlyBuyerWallets(trades: TradeInfo[], poolCreatedAt: string | null, limit = 3): string[] {
  if (!poolCreatedAt || trades.length === 0) return [];
  const firstHourEnd = new Date(poolCreatedAt).getTime() + 3_600_000;
  const volByWallet = new Map<string, number>();
  for (const t of trades) {
    if (t.kind !== "buy" || !t.fromAddress) continue;
    if (new Date(t.blockTimestamp).getTime() > firstHourEnd) continue;
    volByWallet.set(t.fromAddress, (volByWallet.get(t.fromAddress) ?? 0) + (t.volumeUsd ?? 0));
  }
  return [...volByWallet.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([w]) => w);
}

/** Established mints used as a weak smart-money proxy for early buyers. */
export const ESTABLISHED_MINTS: Record<string, string> = {
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
};

/* ------------------------------------------------------------------ */
/* Main orchestration.                                                 */
/* ------------------------------------------------------------------ */

export async function runDueDiligence(
  provider: MarketDataProvider,
  rpc: SolanaRpc,
  tokenAddress: string,
  options: AnalyzeOptions = {},
): Promise<DueDiligenceReport> {
  const gaps: DataGap[] = [];
  const sources: SourceRef[] = [];
  const collect = <T>(s: Sourced<T> | null): Sourced<T> | null => {
    if (s) sources.push(s.source);
    return s;
  };

  // Token identity + market figures are the spine; without them there is no report.
  const tokenRes = await provider.getToken(tokenAddress);
  sources.push(tokenRes.source);
  const identity = tokenRes.value.identity;
  const market: Sourced<DueDiligenceReport["market"] extends Sourced<infer M> | null ? M : never> = {
    value: tokenRes.value.market,
    source: tokenRes.source,
  };

  const [info, pools, mint] = await Promise.all([
    attempt(() => provider.getTokenInfo(tokenAddress), "Token info / holders / security flags", gaps),
    attempt(() => provider.getTokenPools(tokenAddress), "Pools & liquidity", gaps),
    attempt(() => rpc.getMintInfo(tokenAddress), "Solana mint account (authorities)", gaps),
  ]);
  collect(info);
  collect(pools);
  collect(mint);

  const topPool = pools?.value[0]?.address ?? null;
  const supplyUi = mint?.value.supplyUi ?? tokenRes.value.market.totalSupply;

  const [ohlcv, trades, largest, comparables, walletExposure, solPrice] = await Promise.all([
    attempt(() => provider.getOhlcv(tokenAddress, topPool), "Price history (OHLCV)", gaps),
    attempt(() => provider.getRecentTrades(tokenAddress, topPool), "Recent trades", gaps),
    attempt(() => rpc.getLargestAccounts(tokenAddress, supplyUi), "Largest token accounts (RPC)", gaps),
    identity.coingeckoCoinId
      ? attempt(() => provider.getComparables(identity.coingeckoCoinId as string), "Category comparables", gaps)
      : Promise.resolve(null),
    options.wallet
      ? attempt(() => rpc.getWalletExposure(options.wallet as string, tokenAddress, supplyUi, tokenRes.value.market.priceUsd), "Wallet exposure", gaps)
      : Promise.resolve(null),
    options.jupiter ? attempt(() => provider.getSolPriceUsd(), "SOL price (for sell-quote valuation)", gaps) : Promise.resolve(null),
  ]);
  collect(ohlcv);
  collect(trades);
  // Public RPCs throttle getTokenLargestAccounts; fall back to CoinGecko top_holders in key mode.
  let largestFinal = largest;
  if (!largestFinal && provider.mode === "coingecko") {
    largestFinal = await attempt(() => provider.getTopHolders(tokenAddress, supplyUi), "Top holders (CoinGecko)", gaps);
    // The RPC gap is now covered; drop it to avoid double-reporting.
    const idx = gaps.findIndex((g) => g.section.startsWith("Largest token accounts"));
    if (largestFinal && idx >= 0) gaps.splice(idx, 1);
  }
  collect(largestFinal);
  collect(comparables);
  collect(walletExposure);
  collect(solPrice);
  if (!identity.coingeckoCoinId) {
    gaps.push({ section: "Category comparables", reason: "Token has no CoinGecko coin listing, so no category peers exist to compare against" });
  }

  // Merge security: API flags + RPC ground truth. RPC wins on authorities.
  const security: Sourced<SecurityInfo> | null =
    info || mint
      ? {
          source: (mint ?? info)!.source,
          value: {
            mintAuthority: mint ? (mint.value.mintAuthority ?? "no") : (info?.value.security.mintAuthority ?? null),
            freezeAuthority: mint ? (mint.value.freezeAuthority ?? "no") : (info?.value.security.freezeAuthority ?? null),
            isHoneypot: info?.value.security.isHoneypot ?? null,
            gtScore: info?.value.security.gtScore ?? null,
            gtScoreDetails: info?.value.security.gtScoreDetails ?? null,
            gtVerified: info?.value.security.gtVerified ?? null,
            developerAddress: info?.value.security.developerAddress ?? null,
            developerHoldingPct: info?.value.security.developerHoldingPct ?? null,
            transferFeePct: mint?.value.transferFeePct ?? null,
            permanentDelegate: mint?.value.permanentDelegate ?? null,
            hasTransferHook: mint?.value.hasTransferHook ?? null,
            defaultAccountFrozen: mint?.value.defaultAccountFrozen ?? null,
            tokenProgram: mint?.value.tokenProgram ?? null,
          },
        }
      : null;

  /* --- Concentration labeling (pool vaults vs investor wallets) --- */
  let concentration: Sourced<ConcentrationInfo> | null = null;
  if (largestFinal && largestFinal.value.length > 0) {
    const poolAddresses = new Set((pools?.value ?? []).map((p) => p.address).filter(Boolean));
    const ownersRes = await attempt(
      () => rpc.getAccountOwners(largestFinal.value.map((a) => a.address)),
      "Largest-account owner labeling (RPC)",
      gaps,
    );
    collect(ownersRes);
    const labeled = labelAccounts(largestFinal.value, ownersRes?.value ?? null, poolAddresses);
    concentration = {
      source: ownersRes?.source ?? largestFinal.source,
      value: computeConcentration(labeled, ownersRes !== null),
    };
  }

  /* --- Sellability simulation (Jupiter quote + RPC simulate) --- */
  let sellability: Sourced<DueDiligenceReport["sellability"] extends Sourced<infer S> | null ? S : never> | null = null;
  if (options.jupiter) {
    const topInvestor = concentration?.value.labeledAccounts.find((a) => a.kind === "investor" && a.owner && (a.uiAmount ?? 0) > 0);
    let simulatedSeller: { wallet: string; uiBalance: number } | null = topInvestor?.owner
      ? { wallet: topInvestor.owner, uiBalance: topInvestor.uiAmount ?? 0 }
      : null;
    if (!simulatedSeller) {
      // Fallback: a recent trader from the trades feed, balance-verified.
      const buyerCandidates = [
        ...new Set(
          [...(trades?.value ?? [])]
            .filter((t) => t.fromAddress)
            .sort((a, b) => (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0))
            .map((t) => t.fromAddress as string),
        ),
      ].slice(0, 8);
      for (const candidate of buyerCandidates) {
        const exposure = await attempt(
          () => rpc.getWalletExposure(candidate, tokenAddress, supplyUi, tokenRes.value.market.priceUsd),
          "Simulated-seller balance check (RPC)",
          gaps,
        );
        if (exposure?.value.holdsToken && (exposure.value.uiBalance ?? 0) > 0) {
          collect(exposure);
          simulatedSeller = { wallet: candidate, uiBalance: exposure.value.uiBalance as number };
          break;
        }
      }
    }
    sellability = await attempt(
      () =>
        checkSellability(
          options.jupiter as JupiterClient,
          rpc,
          {
            tokenAddress,
            decimals: mint?.value.decimals ?? identity.decimals,
            marketPriceUsd: tokenRes.value.market.priceUsd,
            solPriceUsd: solPrice?.value ?? null,
            simulatedSeller,
            declaredTransferFeePct: mint?.value.transferFeePct ?? null,
          },
          (s) => sources.push(s),
        ),
      "Sellability simulation (Jupiter + RPC simulate)",
      gaps,
    );
    if (sellability && !sources.some((s) => s.id === sellability!.source.id)) sources.push(sellability.source);
  } else {
    gaps.push({ section: "Sellability simulation", reason: "Jupiter client not configured for this run" });
  }

  /* --- Buy/sell pressure --- */
  const pressure: Sourced<PressureInfo> | null = trades
    ? { source: trades.source, value: computePressure(trades.value) }
    : null;

  /* --- Sniper / insider signals --- */
  let sniper: Sourced<SniperInfo> | null = null;
  {
    const early = computeEarlyBuyers(trades?.value ?? [], pools?.value[0]?.createdAt ?? null);
    const investorWallets = [
      ...new Set(
        (concentration?.value.labeledAccounts ?? [])
          .filter((a) => a.kind === "investor" && a.owner)
          .map((a) => a.owner as string),
      ),
    ].slice(0, Math.max(1, options.fundingWalletLimit ?? 5));
    const funderByWallet = new Map<string, string>();
    let truncated = false;
    let fundingSource: SourceRef | null = null;
    for (const wallet of investorWallets) {
      const sigs = await attempt(() => rpc.getSignatures(wallet, 1000), `Funding history for ${wallet}`, gaps);
      if (!sigs || sigs.value.length === 0) continue;
      collect(sigs);
      fundingSource = sigs.source;
      if (sigs.value.length >= 1000) truncated = true;
      const oldest = sigs.value[sigs.value.length - 1];
      const tx = await attempt(() => rpc.getTransaction(oldest.signature), `Funding tx for ${wallet}`, gaps);
      if (!tx) continue;
      collect(tx);
      const funder = funderFromTx(tx.value, wallet);
      if (funder) funderByWallet.set(wallet, funder);
    }
    const byFunder = new Map<string, string[]>();
    for (const [wallet, funder] of funderByWallet) {
      byFunder.set(funder, [...(byFunder.get(funder) ?? []), wallet]);
    }
    const dev = security?.value.developerAddress ?? null;
    const clusters = [...byFunder.entries()]
      .filter(([, wallets]) => wallets.length >= 2)
      .map(([funder, wallets]) => ({ funder, wallets, funderIsDeveloper: dev !== null && funder === dev }));
    const devFunded = dev ? [...funderByWallet.entries()].filter(([, f]) => f === dev).map(([w]) => w) : [];
    if (devFunded.length > 0 && !clusters.some((c) => c.funder === dev)) {
      clusters.push({ funder: dev as string, wallets: devFunded, funderIsDeveloper: true });
    }
    // Early-buyer track record (weak smart-money proxy): do first-hour buyer
    // wallets also hold established tokens? Bounded to 3 wallets × 2 RPC calls.
    const earlyWallets = early.sharePct !== null ? earlyBuyerWallets(trades?.value ?? [], pools?.value[0]?.createdAt ?? null) : [];
    const trackRecord: Array<{ wallet: string; holdsEstablished: string[] }> = [];
    let trackChecked = 0;
    for (const wallet of earlyWallets) {
      const mintsRes = await attempt(() => rpc.getWalletTokenMints(wallet), `Early-buyer holdings for ${wallet}`, gaps);
      if (!mintsRes) continue;
      collect(mintsRes);
      trackChecked++;
      const held = new Set(mintsRes.value);
      trackRecord.push({
        wallet,
        holdsEstablished: Object.entries(ESTABLISHED_MINTS).filter(([, mint]) => held.has(mint)).map(([sym]) => sym),
      });
    }
    sniper = {
      source: fundingSource ?? trades?.source ?? tokenRes.source,
      value: {
        earlyBuyerVolumeSharePct: early.sharePct,
        earlyBuyerCount: early.count,
        earlyBuyerGap: early.gap,
        fundingClusters: clusters,
        walletsChecked: investorWallets.length,
        earlyBuyerTrackRecord: trackChecked > 0 ? trackRecord : null,
        earlyBuyerTrackRecordNote:
          early.sharePct === null
            ? "Not checked: first-hour buyers could not be identified from the indexed trades window."
            : trackChecked === 0
              ? "Not checked: early-buyer wallet holdings could not be read (see Data gaps)."
              : `Checked ${trackChecked} first-hour buyer wallet(s) for holdings of established tokens (BONK/WIF/JUP) via Solana RPC. This is a weak smart-money proxy only — holding established tokens does not prove skill, and snipers/insiders often hold them too. Confidence: low.`,
        fundingNote:
          investorWallets.length === 0
            ? "No labeled investor wallets available for funding-cluster checks (largest-account labeling unavailable or empty)."
            : `Earliest inbound funder resolved for ${funderByWallet.size}/${investorWallets.length} top investor wallets from their oldest signature in the first 1,000-signature page${truncated ? " (at least one wallet has >1,000 signatures, so its true first funder may be older than the page reached)" : ""}. A shared funder is a coordination signal, not proof of common ownership.`,
      },
    };
  }

  /* --- LP structure (who can pull the liquidity?) --- */
  const lp = pools?.value.length
    ? await analyzeLp(rpc, pools.value, security?.value.developerAddress ?? null, (s) => sources.push(s), gaps)
    : null;
  if (lp && !sources.some((s) => s.id === lp.source.id)) sources.push(lp.source);
  if (!lp && pools?.value.length) {
    gaps.push({ section: "LP analysis", reason: "pool accounts could not be read (see per-pool gaps)" });
  }

  /* --- v2 (P3): opt-in liquidity stress test --- */
  let liquidityStress: DueDiligenceReport["liquidityStress"] = null;
  if (options.stressTest && options.jupiter) {
    const price = tokenRes.value.market.priceUsd;
    const decimals = mint?.value.decimals ?? identity.decimals;
    if (price !== null && price > 0 && decimals !== null) {
      liquidityStress = await attempt(
        async () => {
          const value = await runLiquidityStress(
            options.jupiter as JupiterClient,
            { tokenAddress, decimals, marketPriceUsd: price, solPriceUsd: solPrice?.value ?? null },
            (src) => sources.push(src),
          );
          return { value, source: sources[sources.length - 1] ?? tokenRes.source };
        },
        "Liquidity stress test (Jupiter quotes)",
        gaps,
      );
    } else {
      gaps.push({ section: "Liquidity stress test", reason: "market price or decimals unavailable, stress sizes cannot be sized" });
    }
  }

  const report: DueDiligenceReport = {
    generatedAt: new Date().toISOString(),
    providerMode: provider.mode,
    network: "solana",
    token: { value: identity, source: tokenRes.source },
    market,
    pools,
    holders: info ? { value: info.value.holders, source: info.source } : null,
    largestAccounts: largestFinal,
    security,
    ohlcv,
    recentTrades: trades,
    comparables,
    socials: info ? { value: info.value.socials, source: info.source } : null,
    walletExposure,
    concentration,
    sellability,
    pressure,
    sniper,
    lp,
    momentum: { score: 0, band: "dormant", signals: [], combinedRead: "" },
    risk: { score: 0, band: "low", items: [], redFlags: [], confidence: "low" },
    provenFacts: [],
    unprovenClaims: [],
    dataGaps: gaps,
    sources,
    walletIntel: sniper
      ? {
          source: sniper.source,
          value: buildWalletIntel({
            fundingClusters: sniper.value.fundingClusters,
            walletsChecked: sniper.value.walletsChecked,
            developerAddress: security?.value.developerAddress ?? null,
            trades: trades?.value ?? [],
          }),
        }
      : null,
    liquidityStress,
  };

  /* --- v2 (P6): data completeness/freshness + provisional flag --- */
  report.dataQuality = computeDataQuality(
    [
      { section: "market", present: report.market !== null, critical: true, source: report.market?.source ?? null },
      { section: "pools", present: report.pools !== null, critical: true, source: report.pools?.source ?? null },
      { section: "holders", present: report.holders !== null, critical: false, source: report.holders?.source ?? null },
      { section: "security", present: report.security !== null, critical: true, source: report.security?.source ?? null },
      { section: "ohlcv", present: (report.ohlcv?.value.length ?? 0) > 0, critical: false, source: report.ohlcv?.source ?? null },
      { section: "recentTrades", present: (report.recentTrades?.value.length ?? 0) > 0, critical: false, source: report.recentTrades?.source ?? null },
      { section: "concentration", present: report.concentration !== null, critical: false, source: report.concentration?.source ?? null },
      { section: "sellability", present: report.sellability !== null, critical: true, source: report.sellability?.source ?? null },
      { section: "lp", present: report.lp !== null, critical: false, source: report.lp?.source ?? null },
    ],
    report.generatedAt,
    gaps,
  );

  scoreRisk(report);
  report.momentum = scoreMomentum(report);
  buildFactSeparation(report);
  return report;
}

/* ------------------------------------------------------------------ */
/* Risk scoring — transparent, itemized, evidence-cited.               */
/* ------------------------------------------------------------------ */

function bandFor(score: number): DueDiligenceReport["risk"]["band"] {
  if (score >= 80) return "extreme";
  if (score >= 60) return "high";
  if (score >= 40) return "elevated";
  if (score >= 20) return "moderate";
  return "low";
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

export function scoreRisk(r: DueDiligenceReport): void {
  const items: RiskItem[] = [];
  const redFlags: string[] = [];
  const add = (points: number, label: string, evidence: string, flag = false) => {
    items.push({ points, label, evidence });
    if (flag) redFlags.push(`${label} — ${evidence}`);
  };

  const market = r.market?.value;
  const pools = r.pools?.value ?? [];
  const sec = r.security?.value;
  const holders = r.holders?.value;

  // Liquidity. The token-level total_reserve_in_usd and the sum of enumerated
  // pool reserves can disagree (e.g. bonding-curve pools). Score on the larger,
  // and say so in the evidence when they differ materially.
  const poolSum = pools.length ? pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0) : null;
  const tokenReserve = market?.totalReserveUsd ?? null;
  const totalReserve =
    poolSum !== null && tokenReserve !== null ? Math.max(poolSum, tokenReserve) : (poolSum ?? tokenReserve);
  const reserveNote =
    poolSum !== null && tokenReserve !== null && Math.abs(poolSum - tokenReserve) > Math.max(100, totalReserve! * 0.25)
      ? ` (sum of ${pools.length} indexed pools ${fmtUsd(poolSum)}; token-level reserve reports ${fmtUsd(tokenReserve)} — scored on the larger)`
      : ` across ${pools.length} pool(s)`;
  if (pools.length === 0 && r.pools) {
    add(40, "No indexed liquidity pools", "0 pools returned — there may be no functioning market", true);
  } else if (totalReserve !== null) {
    if (totalReserve < 1_000) add(30, "Extremely thin liquidity", `total reserve ${fmtUsd(totalReserve)}${reserveNote}`, true);
    else if (totalReserve < 10_000) add(22, "Very thin liquidity", `total reserve ${fmtUsd(totalReserve)}${reserveNote}`, true);
    else if (totalReserve < 50_000) add(14, "Thin liquidity", `total reserve ${fmtUsd(totalReserve)}${reserveNote}`);
    else if (totalReserve < 250_000) add(7, "Modest liquidity", `total reserve ${fmtUsd(totalReserve)}${reserveNote}`);
  }
  const topPool = pools[0];
  if (topPool && totalReserve && topPool.reserveUsd !== null && totalReserve > 0) {
    const share = (topPool.reserveUsd / totalReserve) * 100;
    if (share > 90 && pools.length > 1) add(5, "Liquidity concentrated in one pool", `top pool holds ${share.toFixed(1)}% of reserve`);
  }
  if (topPool?.createdAt) {
    const ageH = (Date.now() - new Date(topPool.createdAt).getTime()) / 3_600_000;
    if (ageH < 1) add(15, "Top pool (by reserve) is under 1 hour old", `created ${topPool.createdAt}`, true);
    else if (ageH < 24) add(10, "Top pool is under 24 hours old", `created ${topPool.createdAt}`);
    else if (ageH < 24 * 7) add(5, "Top pool is under a week old", `created ${topPool.createdAt}`);
  }

  // Volume sanity
  const vol = market?.volume24hUsd ?? null;
  if (vol !== null && totalReserve !== null && totalReserve > 0) {
    const ratio = vol / totalReserve;
    if (ratio > 3) add(8, "24h volume is >3× total liquidity", `volume ${fmtUsd(vol)} vs reserve ${fmtUsd(totalReserve)} — churn/wash pattern possible`);
    if (vol === 0) add(10, "Zero 24h volume", "no trades in the last 24h", true);
    // Exit-illiquidity tiers (mutually exclusive, strongest first): headline
    // reserve is only real if the market turns over. Established Solana
    // tokens turn over ≥~1% of reserve/day; post-collapse zombies sit under
    // 0.05% — at that rate the quoted reserve cannot be realized by sellers.
    else if (ratio < 0.001 && vol < 10_000 && totalReserve >= 10_000) {
      add(24, "Exit-illiquid: daily turnover under 0.1% of liquidity", `24h volume ${fmtUsd(vol)} against ${fmtUsd(totalReserve)} reserve (${(ratio * 100).toFixed(3)}%/day) — the headline liquidity is not realizable at market`, true);
    } else if (ratio < 0.0025 && vol < 10_000 && totalReserve >= 10_000) {
      add(14, "Exit-illiquid: daily turnover under 0.25% of liquidity", `24h volume ${fmtUsd(vol)} against ${fmtUsd(totalReserve)} reserve (${(ratio * 100).toFixed(3)}%/day) — exits move the market severely`);
    } else if (vol < 100 && totalReserve >= 1_000) {
      add(12, "Dead market: negligible 24h volume despite reported liquidity", `24h volume ${fmtUsd(vol)} against ${fmtUsd(totalReserve)} reserve — the exit is largely illusory`, true);
    } else if (ratio < 0.01 && vol < 1_000) {
      add(8, "Near-dead market: 24h volume under 1% of liquidity", `24h volume ${fmtUsd(vol)} vs reserve ${fmtUsd(totalReserve)}`);
    }
  }
  // Trader activity floor (established tokens have hundreds of unique
  // traders/day; abandoned rugs have single digits). Skipped for pools under
  // a week old, which already carry pool-age points.
  if (topPool?.createdAt) {
    const ageDays = (Date.now() - new Date(topPool.createdAt).getTime()) / 86_400_000;
    const traders24 = (topPool.windows.h24.buyers ?? 0) + (topPool.windows.h24.sellers ?? 0);
    if (ageDays > 7 && topPool.windows.h24.buyers !== null && traders24 < 10) {
      add(6, "Fewer than 10 unique traders in 24h on the top pool", `${traders24} unique trader(s) in 24h on a ${ageDays.toFixed(0)}-day-old pool — abandoned market`);
    }
  }
  // Zombie holder base: a large holder count with almost none of them
  // trading — the holders are bagholders of a finished story, not a market.
  // Traders are summed across pools (per-pool uniques; an upper bound, so
  // the ratio is conservative). Established tokens sit above ~0.15%.
  const holderCount = r.holders?.value.count ?? null;
  if (holderCount !== null && holderCount >= 10_000 && pools.length > 0 && pools.some((p) => p.windows.h24.buyers !== null)) {
    const tradersAll = pools.reduce((s, p) => s + (p.windows.h24.buyers ?? 0) + (p.windows.h24.sellers ?? 0), 0);
    const activeRatio = tradersAll / holderCount;
    if (activeRatio < 0.001) {
      add(8, "Zombie holder base: under 0.1% of holders traded in 24h", `${tradersAll} unique trader(s) across pools vs ${holderCount.toLocaleString("en-US")} holders (${(activeRatio * 100).toFixed(3)}%) — a finished market, not an active one`);
    }
  }

  // Holders — pool-vault-aware. Scoring uses the investor-wallet figure when
  // labeling ran; the API distribution (all accounts) is disclosed alongside.
  const conc = r.concentration?.value;
  const apiTop10 = holders?.top10Pct ?? null;
  const investorTop10 = conc?.labelingAvailable ? conc.top10InvestorPct : null;
  const scoredTop10 = investorTop10 ?? apiTop10;
  if (scoredTop10 !== null) {
    const disclosure =
      investorTop10 !== null
        ? `top-10 investor-wallet share ${investorTop10.toFixed(1)}% (pool/program vaults excluded; all-accounts top-10 ${conc?.top10AllPct?.toFixed(1) ?? "n/a"}%, API-reported ${apiTop10?.toFixed(1) ?? "n/a"}%)`
        : `top-10 share ${scoredTop10.toFixed(1)}% (API distribution; includes pool vaults — owner labeling unavailable)`;
    if (scoredTop10 > 85) add(28, "Top 10 investor wallets control >85% of supply", disclosure, true);
    else if (scoredTop10 > 60) add(20, "Top 10 investor wallets control >60% of supply", disclosure, true);
    else if (scoredTop10 > 40) add(12, "Top 10 investor wallets control >40% of supply", disclosure);
    else if (scoredTop10 > 25) add(6, "Top 10 investor wallets control >25% of supply", disclosure);
  }
  // Vault-dominated supply in a dead market: when most of the supply sits in
  // pool/program vaults and almost nobody trades, the reported "liquidity"
  // is mostly the token's own unsold supply parked in pools — the exit
  // depth a seller could actually realize is a fraction of the headline
  // reserve. (Live, traded tokens keep only a small supply share in vaults.)
  if (conc?.labelingAvailable && conc.vaultSharePct !== null && conc.vaultSharePct > 50 && vol !== null && totalReserve !== null && totalReserve > 0) {
    const ratio = vol / totalReserve;
    if (vol < 100 || ratio < 0.01) {
      add(
        12,
        "Majority of supply sits in pool vaults of a near-dead market",
        `${conc.vaultSharePct.toFixed(1)}% of supply is in labeled pool/program vaults while 24h volume is ${fmtUsd(vol)} — reported liquidity is mostly unsold supply, not realizable exit depth`,
        true,
      );
    }
  }
  const largestInvestorPct = conc?.labelingAvailable ? conc.largestInvestorPct : (r.largestAccounts?.value[0]?.pctOfSupply ?? null);
  if (largestInvestorPct !== null && largestInvestorPct !== undefined && largestInvestorPct > 20) {
    add(
      10,
      "Single largest investor wallet holds >20% of supply",
      `${largestInvestorPct.toFixed(1)}%${conc?.largestInvestorWallet ? ` in ${conc.largestInvestorWallet}` : ""}`,
      true,
    );
  }
  if (holders?.count !== null && holders?.count !== undefined && holders.count < 100) {
    add(8, "Fewer than 100 holders", `holder count ${holders.count}`);
  }

  // Authorities & token-program risks (RPC ground truth)
  if (sec) {
    if (sec.mintAuthority && sec.mintAuthority !== "no") add(15, "Mint authority is still active", `mint authority ${sec.mintAuthority} can create new supply`, true);
    if (sec.freezeAuthority && sec.freezeAuthority !== "no") add(10, "Freeze authority is still active", `freeze authority ${sec.freezeAuthority} can freeze accounts`, true);
    if (sec.transferFeePct !== null && sec.transferFeePct > 0) add(10, "Token-2022 transfer fee (sell tax)", `${sec.transferFeePct}% fee on transfers`, true);
    if (sec.permanentDelegate) add(15, "Token-2022 permanent delegate set", `delegate ${sec.permanentDelegate} can move/burn tokens from any account`, true);
    if (sec.hasTransferHook) add(8, "Token-2022 transfer hook present", "custom program runs on every transfer — behavior can change");
    if (sec.defaultAccountFrozen) add(12, "New accounts are frozen by default", "defaultAccountState = frozen", true);
    if (sec.isHoneypot === "yes") add(40, "Flagged as honeypot", "token info reports is_honeypot = yes", true);
    if (sec.gtScore !== null) {
      if (sec.gtScore < 30) add(10, "Low GT trust score", `GT score ${sec.gtScore.toFixed(1)}/100`);
      else if (sec.gtScore < 50) add(5, "Below-average GT trust score", `GT score ${sec.gtScore.toFixed(1)}/100`);
    }
    if (sec.developerHoldingPct !== null) {
      if (sec.developerHoldingPct > 10) add(10, "Developer holds >10% of supply", `${sec.developerHoldingPct.toFixed(2)}%`, true);
      else if (sec.developerHoldingPct > 5) add(5, "Developer holds >5% of supply", `${sec.developerHoldingPct.toFixed(2)}%`);
    }
    if (sec.gtVerified === false) add(3, "Not GT-verified", "token info is unverified");
  }

  // Sellability simulation
  const sell = r.sellability?.value;
  if (sell) {
    if (sell.status === "no-route") {
      add(15, "No Jupiter sell route", "the main Solana aggregator cannot route a sale of this token into SOL", true);
    } else if (sell.status === "simulation-failed") {
      add(25, "Sell simulation reverts", `simulated sale from a real holder failed: ${sell.simulation?.err ?? "unknown error"}`, true);
    }
    if (sell.effectiveTaxPct !== null && sell.effectiveTaxPct > 10) {
      add(15, "High effective sell tax", `quote shortfall beyond price impact ≈ ${sell.effectiveTaxPct.toFixed(1)}%`, true);
    } else if (sell.effectiveTaxPct !== null && sell.effectiveTaxPct > 5) {
      add(8, "Elevated effective sell tax", `quote shortfall beyond price impact ≈ ${sell.effectiveTaxPct.toFixed(1)}%`);
    }
  }

  // Buy/sell pressure
  const pressure = r.pressure?.value;
  if (pressure && pressure.buySharePct !== null) {
    if (pressure.buySharePct < 30 && (pressure.sellVolumeUsd ?? 0) >= 1_000) {
      add(5, "Sell pressure dominates recent trades", `buy share ${pressure.buySharePct.toFixed(1)}% of ${fmtUsd((pressure.buyVolumeUsd ?? 0) + (pressure.sellVolumeUsd ?? 0))} analyzed volume`);
    }
    if (pressure.largestSellSharePct !== null && pressure.largestSellSharePct > 50 && (pressure.sellVolumeUsd ?? 0) >= 1_000) {
      add(4, "One seller dominates recent sell volume", `largest single sell = ${pressure.largestSellSharePct.toFixed(1)}% of analyzed sell volume`);
    }
  }

  // Sniper / funding-cluster signals
  const sniper = r.sniper?.value;
  if (sniper) {
    for (const c of sniper.fundingClusters) {
      if (c.funderIsDeveloper) {
        add(10, "Top holder(s) funded by the developer wallet", `${c.wallets.length} top wallet(s) share developer funder ${c.funder}`, true);
      } else {
        add(8, "Top holders share a common funder", `${c.wallets.length} top wallets were first funded by ${c.funder} — possible coordinated cluster`, true);
      }
    }
    if (sniper.earlyBuyerVolumeSharePct !== null && sniper.earlyBuyerVolumeSharePct > 40) {
      add(6, "First-hour buyers dominate analyzed buy volume", `${sniper.earlyBuyerVolumeSharePct.toFixed(1)}% of buy volume came from wallets that first bought within the pool's first hour`);
    }
  }

  // LP structure — who can pull the liquidity? (main pool by reserve)
  const lpMain = r.lp?.value.main;
  if (lpMain && lpMain.lpMint) {
    const burnedLocked = (lpMain.burnedPct ?? 0) + (lpMain.lockedPct ?? 0);
    if (lpMain.creatorLpPct !== null) {
      if (lpMain.creatorLpPct >= 50) {
        add(18, "Creator holds ≥50% of LP supply (unlocked)", `creator ${lpMain.creatorAddress} holds ${lpMain.creatorLpPct.toFixed(1)}% of LP in the main pool — liquidity can be removed at will`, true);
      } else if (lpMain.creatorLpPct >= 20) {
        add(12, "Creator holds ≥20% of LP supply (unlocked)", `creator holds ${lpMain.creatorLpPct.toFixed(1)}% of LP in the main pool`, true);
      } else if (lpMain.creatorLpPct >= 5) {
        add(6, "Creator holds ≥5% of LP supply", `creator holds ${lpMain.creatorLpPct.toFixed(1)}% of LP in the main pool`);
      }
    }
    // Single-wallet LP dominance counts wallet holders only; program-held LP
    // (staking/farm PDAs) is disclosed in the LP section, not scored here.
    if (lpMain.topFreeLpHolderPct !== null && lpMain.topFreeLpHolderPct >= 50 && (lpMain.creatorLpPct === null || lpMain.topFreeLpHolderPct > lpMain.creatorLpPct)) {
      add(8, "One wallet holds ≥50% of LP supply", `${lpMain.topFreeLpHolderPct.toFixed(1)}% of LP in a single wallet — single-point liquidity-removal risk`);
    }
    if (burnedLocked >= 80) {
      add(-5, "Majority of LP burned or locked", `${burnedLocked.toFixed(1)}% of LP supply is burned (${(lpMain.burnedPct ?? 0).toFixed(1)}%) or in locker programs (${(lpMain.lockedPct ?? 0).toFixed(1)}%) — liquidity removal is largely disabled`);
    } else if (burnedLocked >= 50) {
      add(-3, "Half or more of LP burned or locked", `${burnedLocked.toFixed(1)}% of LP supply is burned or locked`);
    }
  } else if (lpMain?.kind === "pump-fun-curve" && lpMain.curveComplete === false && lpMain.curveProgressPct !== null && lpMain.curveProgressPct >= 80) {
    add(4, "Bonding curve near graduation", `curve at ${lpMain.curveProgressPct.toFixed(1)}% — migration to PumpSwap is imminent; post-migration LP structure is not yet observable`);
  }

  // Price action
  const ohlcv = r.ohlcv?.value ?? [];
  if (ohlcv.length >= 5) {
    const high = Math.max(...ohlcv.map((p) => p.high));
    const last = ohlcv[ohlcv.length - 1].close;
    if (high > 0) {
      const dd = ((high - last) / high) * 100;
      if (dd > 80) add(8, "Price is >80% below its 30d high", `drawdown ${dd.toFixed(1)}%`);
    }
  }

  // Identity / socials presence (existence only — content stays unproven)
  const socials = r.socials?.value;
  if (socials && socials.websites.length === 0 && !socials.twitter && !socials.telegram && !socials.discord) {
    add(4, "No website or socials listed", "token info carries no public links");
  }

  const score = Math.max(0, Math.min(100, items.reduce((s, i) => s + i.points, 0)));
  const sectionsPresent = [
    r.market,
    r.pools,
    r.holders?.value.top10Pct !== null && r.holders?.value.top10Pct !== undefined ? r.holders : null,
    r.security,
    r.ohlcv?.value.length ? r.ohlcv : null,
    r.recentTrades?.value.length ? r.recentTrades : null,
    r.sellability && r.sellability.value.status !== "unknown" ? r.sellability : null,
    r.lp?.value.main?.lpMint || r.lp?.value.main?.kind === "pump-fun-curve" ? r.lp : null,
  ].filter(Boolean).length;
  r.risk = {
    score,
    band: bandFor(score),
    items,
    redFlags,
    confidence: sectionsPresent >= 5 ? "high" : sectionsPresent >= 3 ? "medium" : "low",
  };
}

/* ------------------------------------------------------------------ */
/* Momentum ("early alpha") scoring — accumulation signals only.       */
/* ------------------------------------------------------------------ */

function momentumBand(score: number): MomentumInfo["band"] {
  if (score >= 80) return "explosive";
  if (score >= 60) return "strong";
  if (score >= 40) return "building";
  if (score >= 20) return "mild";
  return "dormant";
}

export function scoreMomentum(r: DueDiligenceReport): MomentumInfo {
  const signals: MomentumSignal[] = [];
  const pools = r.pools?.value ?? [];
  const topPool: PoolInfo | undefined = pools[0];
  const pressure = r.pressure?.value;
  const holders = r.holders?.value;
  const market = r.market?.value;
  const ohlcv = r.ohlcv?.value ?? [];

  const poolSum = pools.length ? pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0) : null;
  const totalReserve =
    poolSum !== null && market?.totalReserveUsd !== null && market?.totalReserveUsd !== undefined
      ? Math.max(poolSum, market.totalReserveUsd)
      : (poolSum ?? market?.totalReserveUsd ?? null);

  // 1) Unique buyer growth (20): hourly buyer rate now vs 24h average rate.
  let buyerGrowth: number | null = null;
  {
    let points = 0;
    let evidence = "buyer-window data unavailable";
    const w = topPool?.windows;
    if (w && w.h1.buyers !== null && w.h24.buyers !== null && w.h24.buyers > 0) {
      const rate1h = w.h1.buyers;
      const rate24 = w.h24.buyers / 24;
      buyerGrowth = rate24 > 0 ? rate1h / rate24 : null;
      if (buyerGrowth !== null) {
        points = buyerGrowth >= 2 ? 20 : buyerGrowth >= 1.5 ? 15 : buyerGrowth >= 1.15 ? 10 : buyerGrowth >= 0.8 ? 5 : 0;
        evidence = `${w.h1.buyers} unique buyers in the last hour vs a 24h average rate of ${rate24.toFixed(1)}/h (growth ×${buyerGrowth.toFixed(2)})`;
      }
    }
    signals.push({ points, maxPoints: 20, label: "Unique buyer growth", evidence });
  }

  // 2) Buy/sell pressure trend (20).
  {
    let points = 0;
    let evidence = "trade pressure data unavailable";
    const buyShare = pressure?.buySharePct ?? null;
    if (buyShare !== null) {
      points = buyShare >= 65 ? 14 : buyShare >= 55 ? 10 : buyShare >= 45 ? 6 : buyShare >= 35 ? 3 : 0;
      evidence = `buy share ${buyShare.toFixed(1)}% of analyzed trade volume (${pressure!.uniqueBuyers} unique buyers vs ${pressure!.uniqueSellers} sellers)`;
      const w = topPool?.windows;
      if (w && w.h1.buys !== null && w.h1.sells !== null && w.h24.buys !== null && w.h24.sells !== null && w.h1.buys + w.h1.sells > 0 && w.h24.buys + w.h24.sells > 0) {
        const share1h = (w.h1.buys / (w.h1.buys + w.h1.sells)) * 100;
        const share24 = (w.h24.buys / (w.h24.buys + w.h24.sells)) * 100;
        if (share1h > share24 + 5) {
          points += 6;
          evidence += `; 1h buy-count share ${share1h.toFixed(0)}% is rising vs 24h ${share24.toFixed(0)}%`;
        } else {
          evidence += `; 1h buy-count share ${share1h.toFixed(0)}% vs 24h ${share24.toFixed(0)}% (not rising)`;
        }
      }
    }
    signals.push({ points: Math.min(20, points), maxPoints: 20, label: "Buy/sell pressure trend", evidence });
  }

  // 3) Liquidity depth vs age (15) — reserve history is not exposed by the
  // API, so depth accumulated per day of pool age is the honest proxy.
  {
    let points = 0;
    let evidence = "liquidity/age data unavailable";
    const created = pools.map((p) => p.createdAt).filter(Boolean).sort()[0] ?? null;
    if (totalReserve !== null && created) {
      const ageDays = Math.max(0.04, (Date.now() - new Date(created).getTime()) / 86_400_000);
      const perDay = totalReserve / ageDays;
      points = totalReserve >= 250_000 ? 15 : perDay >= 10_000 ? 12 : perDay >= 2_000 ? 8 : perDay >= 500 ? 4 : totalReserve >= 10_000 ? 3 : 0;
      evidence = `${fmtUsd(totalReserve)} reserve accumulated over ${ageDays.toFixed(1)} day(s) since the oldest pool (${fmtUsd(perDay)}/day; reserve history is not exposed, so depth-per-age is the proxy)`;
    } else if (totalReserve !== null) {
      points = totalReserve >= 250_000 ? 12 : totalReserve >= 50_000 ? 7 : totalReserve >= 10_000 ? 3 : 0;
      evidence = `${fmtUsd(totalReserve)} total reserve (pool age unavailable)`;
    }
    signals.push({ points, maxPoints: 15, label: "Liquidity depth vs age", evidence });
  }

  // 4) Holder inflow (15): unique 24h buyers relative to holder base.
  {
    let points = 0;
    let evidence = "holder inflow data unavailable";
    const buyers24 = topPool?.windows.h24.buyers ?? null;
    const holderCount = holders?.count ?? null;
    if (buyers24 !== null && holderCount !== null && holderCount > 0) {
      const ratio = buyers24 / holderCount;
      points = ratio >= 0.25 ? 15 : ratio >= 0.1 ? 11 : ratio >= 0.05 ? 7 : ratio >= 0.02 ? 4 : 0;
      evidence = `${buyers24} unique buyers in 24h against ${holderCount} holders (inflow ratio ${(ratio * 100).toFixed(1)}%; a small holder base inflates this ratio — read with the absolute numbers)`;
    }
    signals.push({ points, maxPoints: 15, label: "Holder inflow", evidence });
  }

  // 5) Volume acceleration (15).
  {
    let points = 0;
    let evidence = "volume window data unavailable";
    const w = topPool?.windows;
    if (w && w.h1.volumeUsd !== null && w.h24.volumeUsd !== null && w.h24.volumeUsd > 0) {
      const accel = (w.h1.volumeUsd * 24) / w.h24.volumeUsd;
      points = accel >= 2 ? 15 : accel >= 1.5 ? 11 : accel >= 1.15 ? 7 : accel >= 0.8 ? 4 : 0;
      evidence = `1h volume ${fmtUsd(w.h1.volumeUsd)} annualizes to ×${accel.toFixed(2)} the 24h volume ${fmtUsd(w.h24.volumeUsd)}`;
      if (ohlcv.length >= 8) {
        const lastVol = ohlcv[ohlcv.length - 1].volumeUsd;
        const avg7 = ohlcv.slice(-8, -1).reduce((s, p) => s + p.volumeUsd, 0) / 7;
        if (avg7 > 0) {
          const ratio7 = lastVol / avg7;
          evidence += `; latest daily volume ${fmtUsd(lastVol)} vs prior-7d average ${fmtUsd(avg7)} (×${ratio7.toFixed(2)})`;
          if (ratio7 >= 2 || accel >= 2) {
            evidence = `abnormal volume vs 7d baseline — ${evidence}`;
          }
        }
      }
    }
    signals.push({ points, maxPoints: 15, label: "Volume acceleration", evidence });
  }

  // 6) Early-accumulation pattern (15): price near range low while buyers
  // and buy pressure rise. Pattern description only — not a prediction.
  {
    let points = 0;
    let evidence = "price-range data unavailable";
    if (ohlcv.length >= 5) {
      const high = Math.max(...ohlcv.map((p) => p.high));
      const low = Math.min(...ohlcv.map((p) => p.low));
      const last = ohlcv[ohlcv.length - 1].close;
      const pos = high > low ? (last - low) / (high - low) : null;
      const buyShare = pressure?.buySharePct ?? null;
      if (pos !== null) {
        if (pos <= 0.35) points += 5;
        if (buyerGrowth !== null && buyerGrowth >= 1.15) points += 5;
        if (buyShare !== null && buyShare >= 55) points += 5;
        evidence = `price sits at ${(pos * 100).toFixed(0)}% of its 30d range (0% = range low)${buyerGrowth !== null ? `, buyer growth ×${buyerGrowth.toFixed(2)}` : ""}${buyShare !== null ? `, buy share ${buyShare.toFixed(1)}%` : ""} — ${points >= 15 ? "matches the early-accumulation pattern (rising demand while price is still near its lows)" : points >= 10 ? "partially matches the early-accumulation pattern" : "does not currently match the early-accumulation pattern"}`;
      }
    }
    signals.push({ points, maxPoints: 15, label: "Early-accumulation pattern", evidence });
  }

  const score = Math.min(100, signals.reduce((s, x) => s + x.points, 0));
  const band = momentumBand(score);
  const risk = r.risk.score;
  let combinedRead: string;
  if (score >= 60 && risk >= 60) {
    combinedRead = "Lottery ticket: strong accumulation signals on a structurally dangerous token. Momentum here is real but so is the rug surface — position sizing, not conviction, is what this profile justifies.";
  } else if (risk >= 60 && score >= 40) {
    combinedRead = "Dangerous with a pulse: some accumulation signals are present, but structural rug risk dominates the profile. Treat any momentum as exit liquidity for insiders until the red flags clear.";
  } else if (score >= 60 && risk < 40) {
    combinedRead = "Strongest candidate profile: accumulation signals are strong while structural rug risk is contained. Still signals, not a prediction — verify the memo's proven facts before acting.";
  } else if (score < 60 && risk < 40) {
    combinedRead =
      score >= 40
        ? "Established profile with a pulse: structural rug risk is contained and accumulation signals are moderate. Not an early-alpha spike — an established token showing renewed interest."
        : "Established/quiet profile: low momentum, low structural risk. Nothing here screams early alpha; nothing screams rug either.";
  } else if (score < 40 && risk >= 60) {
    combinedRead = "Avoid profile: weak demand signals and high structural risk. There is no accumulation story to offset the rug surface.";
  } else {
    combinedRead = "Mixed profile: momentum and risk sit in the middle bands. The itemized signals and red flags above — not the headline scores — should drive the decision.";
  }
  return { score, band, signals, combinedRead };
}

/* ------------------------------------------------------------------ */
/* Watch-mode snapshot diffing.                                        */
/* ------------------------------------------------------------------ */

export function snapshotOf(r: DueDiligenceReport): Snapshot {
  const poolSum = r.pools?.value.length ? r.pools.value.reduce((s, p) => s + (p.reserveUsd ?? 0), 0) : null;
  const totalReserve =
    poolSum !== null && r.market?.value.totalReserveUsd != null ? Math.max(poolSum, r.market.value.totalReserveUsd) : (poolSum ?? r.market?.value.totalReserveUsd ?? null);
  const lpMain = r.lp?.value.main;
  return {
    at: r.generatedAt,
    score: r.risk.score,
    band: r.risk.band,
    momentumScore: r.momentum.score,
    totalReserveUsd: totalReserve,
    priceUsd: r.market?.value.priceUsd ?? null,
    lpSupplyUi: lpMain?.lpSupplyUi ?? null,
    creatorLpPct: lpMain?.creatorLpPct ?? null,
    topLpHolderPct: lpMain?.topLpHolderPct ?? null,
    curveProgressPct: lpMain?.curveProgressPct ?? null,
    developerHoldingPct: r.security?.value.developerHoldingPct ?? null,
    holderCount: r.holders?.value.count ?? null,
    top10InvestorPct: r.concentration?.value.top10InvestorPct ?? null,
    sellSharePct: r.pressure?.value.buySharePct != null ? 100 - r.pressure.value.buySharePct : null,
    uniqueSellers: r.pressure?.value.uniqueSellers ?? null,
  };
}

export function diffSnapshots(prev: Snapshot, curr: Snapshot): string[] {
  return diffSnapshotsStructured(prev, curr).map((e) => e.message);
}

/* ------------------------------------------------------------------ */
/* Proven facts vs unproven claims.                                    */
/* ------------------------------------------------------------------ */

function buildFactSeparation(r: DueDiligenceReport): void {
  const proven: string[] = [];
  const unproven: string[] = [];
  const m = r.market?.value;
  const sec = r.security?.value;
  const pools = r.pools?.value ?? [];

  if (m?.totalReserveUsd !== null && m?.totalReserveUsd !== undefined) {
    const poolSum = pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
    const effective = Math.max(m.totalReserveUsd, poolSum);
    proven.push(
      `Liquidity: ${fmtUsd(effective)} total reserve across ${pools.length} indexed pool(s)${poolSum > m.totalReserveUsd ? ` (pool sum; token-level reserve reports ${fmtUsd(m.totalReserveUsd)})` : ""} [${r.market!.source.id}]`,
    );
  }
  if (m?.priceUsd !== null && m?.priceUsd !== undefined) {
    const p = m.priceUsd >= 0.01 ? m.priceUsd.toFixed(6) : m.priceUsd.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
    proven.push(`Price: $${p} at retrieval time [${r.market!.source.id}]`);
  }
  if (sec) {
    proven.push(
      sec.mintAuthority === "no"
        ? `Mint authority: renounced (read from the mint account) [${r.security!.source.id}]`
        : `Mint authority: ACTIVE (${sec.mintAuthority}) [${r.security!.source.id}]`,
    );
    proven.push(
      sec.freezeAuthority === "no"
        ? `Freeze authority: none (read from the mint account) [${r.security!.source.id}]`
        : `Freeze authority: ACTIVE (${sec.freezeAuthority}) [${r.security!.source.id}]`,
    );
    if (sec.tokenProgram) proven.push(`Token program: ${sec.tokenProgram} [${r.security!.source.id}]`);
  }
  const conc = r.concentration?.value;
  if (conc?.labelingAvailable && conc.top10InvestorPct !== null) {
    proven.push(
      `Holder concentration (pool-vault-aware): top 10 investor wallets hold ${conc.top10InvestorPct.toFixed(1)}% of supply; all-accounts top-10 is ${conc.top10AllPct?.toFixed(1) ?? "n/a"}% and labeled vaults hold ${conc.vaultSharePct?.toFixed(1) ?? "n/a"}% among the largest accounts [${r.concentration!.source.id}]`,
    );
  } else if (r.holders?.value.top10Pct !== null && r.holders?.value.top10Pct !== undefined) {
    proven.push(`Holder concentration: top 10 hold ${r.holders.value.top10Pct.toFixed(1)}% of supply (API distribution, includes pool vaults) [${r.holders.source.id}]`);
  }
  const sell = r.sellability?.value;
  if (sell?.status === "sellable") {
    proven.push(
      `Sellability: a simulated sale of ~$10 from a real holder wallet succeeded via Jupiter (${sell.quote?.routeLabels.join(" → ") || "route n/a"}); no transaction was signed or sent [${r.sellability!.source.id}]`,
    );
  } else if (sell?.status === "no-route") {
    proven.push(`Sellability: Jupiter returned no sell route into SOL at check time [${r.sellability!.source.id}]`);
  } else if (sell?.status === "simulation-failed") {
    proven.push(`Sellability: the simulated sale reverted (${sell.simulation?.err ?? "unknown error"}) [${r.sellability!.source.id}]`);
  }
  if (r.walletExposure) {
    const w = r.walletExposure.value;
    proven.push(
      w.holdsToken
        ? `Wallet ${w.wallet} holds ${w.uiBalance} tokens (${w.pctOfSupply?.toFixed(4)}% of supply) [${r.walletExposure.source.id}]`
        : `Wallet ${w.wallet} holds none of this token [${r.walletExposure.source.id}]`,
    );
  }
  const lpMain = r.lp?.value.main;
  if (lpMain?.lpMint && lpMain.lpSupplyUi !== null) {
    proven.push(
      `LP structure (main pool): LP supply ${lpMain.lpSupplyUi.toLocaleString("en-US", { maximumFractionDigits: 2 })}; burned ${(lpMain.burnedPct ?? 0).toFixed(1)}%, locked in known locker programs ${(lpMain.lockedPct ?? 0).toFixed(1)}%, creator-held ${lpMain.creatorLpPct?.toFixed(1) ?? "n/a"}%, largest holder ${lpMain.topLpHolderPct?.toFixed(1) ?? "n/a"}% [${r.lp!.source.id}]`,
    );
  } else if (lpMain?.kind === "pump-fun-curve" && lpMain.curveProgressPct !== null) {
    proven.push(
      `Liquidity sits on a pump.fun bonding curve at ${lpMain.curveProgressPct.toFixed(1)}% of graduation (complete: ${lpMain.curveComplete ? "yes" : "no"}) — no LP token exists to pull [${r.lp!.source.id}]`,
    );
  }

  const socials = r.socials?.value;
  if (socials?.description) {
    unproven.push("Project description / narrative claims in token info — self-reported, not verified by this agent");
  }
  if (socials && (socials.websites.length > 0 || socials.twitter || socials.telegram)) {
    unproven.push("Team identity, roadmap, partnerships, and any promises made on the listed website/socials — link existence is proven, content is not");
  }
  unproven.push("Future price, listings, liquidity additions, or burns — no onchain evidence can prove these");
  unproven.push("Momentum signals describe observed accumulation only; they do not predict future price, and early buyers can be insiders rather than informed demand");
  if (lpMain?.lpMint && (lpMain.lockedPct ?? 0) > 0) {
    unproven.push("LP lock duration/expiry — locker-program holdings are proven, but when they unlock is not read by this agent");
  }
  if (r.sniper?.value.earlyBuyerTrackRecord?.some((t) => t.holdsEstablished.length > 0)) {
    unproven.push("Early-buyer 'smart money' quality — holding established tokens (BONK/WIF/JUP) is a weak proxy, not evidence of informed demand");
  }
  if (sec && sec.isHoneypot === "unknown" && sell?.status !== "sellable") {
    unproven.push(
      sell?.status === "no-route"
        ? "Whether a direct pool swap (bypassing Jupiter) would succeed — only the aggregator route was tested"
        : "Sellability: honeypot status is 'unknown' and no successful sell simulation is on record",
    );
  }

  r.provenFacts = proven;
  r.unprovenClaims = unproven;
}
