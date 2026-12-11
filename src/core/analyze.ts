/**
 * Due-diligence orchestration + risk scoring.
 *
 * Data collection is failure-tolerant: each section is fetched independently,
 * and a failed section becomes an explicit data gap in the report — never a
 * fabricated number. The risk score is a transparent sum of itemized points;
 * every point cites the sourced figure that earned it.
 */
import { MarketDataProvider, ProviderError } from "./coingecko.js";
import { RpcError, SolanaRpc } from "./solana.js";
import type {
  DataGap,
  DueDiligenceReport,
  RiskItem,
  SecurityInfo,
  Sourced,
  SourceRef,
} from "./types.js";

export interface AnalyzeOptions {
  wallet?: string;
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

  const [ohlcv, trades, largest, comparables, walletExposure] = await Promise.all([
    attempt(() => provider.getOhlcv(tokenAddress, topPool), "Price history (OHLCV)", gaps),
    attempt(() => provider.getRecentTrades(tokenAddress, topPool), "Recent trades", gaps),
    attempt(() => rpc.getLargestAccounts(tokenAddress, supplyUi), "Largest token accounts (RPC)", gaps),
    identity.coingeckoCoinId
      ? attempt(() => provider.getComparables(identity.coingeckoCoinId as string), "Category comparables", gaps)
      : Promise.resolve(null),
    options.wallet
      ? attempt(() => rpc.getWalletExposure(options.wallet as string, tokenAddress, supplyUi, tokenRes.value.market.priceUsd), "Wallet exposure", gaps)
      : Promise.resolve(null),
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
    risk: { score: 0, band: "low", items: [], redFlags: [], confidence: "low" },
    provenFacts: [],
    unprovenClaims: [],
    dataGaps: gaps,
    sources,
  };

  scoreRisk(report);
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

function scoreRisk(r: DueDiligenceReport): void {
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
  }

  // Holders
  const top10 = holders?.top10Pct ?? null;
  if (top10 !== null) {
    if (top10 > 60) add(20, "Top 10 holders control >60% of supply", `top-10 share ${top10.toFixed(1)}%`, true);
    else if (top10 > 40) add(12, "Top 10 holders control >40% of supply", `top-10 share ${top10.toFixed(1)}%`);
    else if (top10 > 25) add(6, "Top 10 holders control >25% of supply", `top-10 share ${top10.toFixed(1)}%`);
  }
  const largest = r.largestAccounts?.value ?? [];
  const largestPct = largest[0]?.pctOfSupply ?? null;
  if (largestPct !== null && largestPct > 20) {
    add(10, "Single largest account holds >20% of supply", `${largestPct.toFixed(1)}% in ${largest[0].address}`, true);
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

  const score = Math.min(100, items.reduce((s, i) => s + i.points, 0));
  const sectionsPresent = [
    r.market,
    r.pools,
    r.holders?.value.top10Pct !== null && r.holders?.value.top10Pct !== undefined ? r.holders : null,
    r.security,
    r.ohlcv?.value.length ? r.ohlcv : null,
    r.recentTrades?.value.length ? r.recentTrades : null,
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
  if (r.holders?.value.top10Pct !== null && r.holders?.value.top10Pct !== undefined) {
    proven.push(`Holder concentration: top 10 hold ${r.holders.value.top10Pct.toFixed(1)}% of supply [${r.holders.source.id}]`);
  }
  if (r.walletExposure) {
    const w = r.walletExposure.value;
    proven.push(
      w.holdsToken
        ? `Wallet ${w.wallet} holds ${w.uiBalance} tokens (${w.pctOfSupply?.toFixed(4)}% of supply) [${r.walletExposure.source.id}]`
        : `Wallet ${w.wallet} holds none of this token [${r.walletExposure.source.id}]`,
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
  if (sec && sec.isHoneypot === "unknown") {
    unproven.push("Sellability: honeypot status is 'unknown' — this agent did not execute a test sell");
  }

  r.provenFacts = proven;
  r.unprovenClaims = unproven;
}
