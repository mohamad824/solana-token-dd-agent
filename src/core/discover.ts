/**
 * Token Discovery Engine — the agent acting on its own.
 *
 * Pulls new + trending Solana pools (plus the Analyst+ megafilter feed when a pro-plan key is configured) from CoinGecko onchain data, takes a
 * bounded candidate set, runs the full dual-score due-diligence pipeline on
 * each candidate (paced + cached to respect rate limits), and ranks the
 * survivors: momentum descending among tokens that are sellable and below
 * the risk threshold. Everything filtered out is still shown in a separate
 * "flagged" section with its scores — discovery never hides a token it
 * looked at, and every figure in the shortlist comes from the same cited
 * pipeline as a single-token memo.
 */
import type { MarketDataProvider } from "./coingecko.js";
import type {
  DataGap,
  DiscoveryCandidate,
  DiscoveryEntry,
  DiscoveryResult,
  DueDiligenceReport,
  SourceRef,
} from "./types.js";

export interface DiscoverOptions {
  /** Max candidates to analyze (default 12). */
  limit?: number;
  /** Minimum pool reserve in USD for a candidate (default 1000). */
  minLiquidityUsd?: number;
  /** Shortlist requires risk score below this (default 60). */
  maxRisk?: number;
  /** Delay between candidate analyses, ms (default 1500; 0 in tests). */
  paceMs?: number;
  /** Progress callback (CLI prints to stderr). */
  onProgress?: (msg: string) => void;
}

export type AnalyzeFn = (tokenAddress: string) => Promise<DueDiligenceReport>;

/** Merge new+trending candidates: dedupe by token (deepest pool wins), filter, cap. */
export function selectCandidates(
  candidates: DiscoveryCandidate[],
  limit: number,
  minLiquidityUsd: number,
): DiscoveryCandidate[] {
  const byToken = new Map<string, DiscoveryCandidate>();
  for (const c of candidates) {
    if ((c.reserveUsd ?? 0) < minLiquidityUsd) continue;
    const prev = byToken.get(c.tokenAddress);
    if (!prev || (c.reserveUsd ?? 0) > (prev.reserveUsd ?? 0)) byToken.set(c.tokenAddress, c);
  }
  return [...byToken.values()].sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0)).slice(0, limit);
}

function oneLineReason(report: DueDiligenceReport, shortlisted: boolean): string {
  if (!shortlisted) {
    if (report.sellability?.value.status === "no-route") return "no Jupiter sell route";
    if (report.sellability?.value.status === "simulation-failed") return "sell simulation reverted";
    return report.risk.redFlags[0]?.split(" — ")[0] ?? `risk ${report.risk.score}/100 above threshold`;
  }
  const top = [...report.momentum.signals].sort((a, b) => b.points - a.points)[0];
  return top && top.points > 0 ? `${top.label}: ${top.evidence}` : report.momentum.combinedRead;
}

export function toEntry(candidate: DiscoveryCandidate, report: DueDiligenceReport, maxRisk: number): DiscoveryEntry {
  const poolSum = report.pools?.value.length ? report.pools.value.reduce((s, p) => s + (p.reserveUsd ?? 0), 0) : null;
  const liquidityUsd =
    poolSum !== null && report.market?.value.totalReserveUsd != null
      ? Math.max(poolSum, report.market.value.totalReserveUsd)
      : (poolSum ?? report.market?.value.totalReserveUsd ?? candidate.reserveUsd);
  const oldestPool = (report.pools?.value ?? []).map((p) => p.createdAt).filter(Boolean).sort()[0] ?? candidate.poolCreatedAt;
  const ageHours = oldestPool ? (Date.now() - new Date(oldestPool).getTime()) / 3_600_000 : null;
  const sellability = report.sellability?.value.status ?? "unknown";
  const shortlisted = report.risk.score < maxRisk && sellability === "sellable";
  return {
    candidate,
    tokenName: report.token.value.name,
    tokenSymbol: report.token.value.symbol,
    ageHours,
    liquidityUsd,
    riskScore: report.risk.score,
    riskBand: report.risk.band,
    momentumScore: report.momentum.score,
    momentumBand: report.momentum.band,
    sellability,
    reason: oneLineReason(report, shortlisted),
    report,
  };
}

/** Rank entries into shortlist (momentum desc) + flagged (risk desc). */
export function rankEntries(entries: DiscoveryEntry[], maxRisk: number): { shortlist: DiscoveryEntry[]; flagged: DiscoveryEntry[] } {
  const shortlist = entries
    .filter((e) => e.riskScore < maxRisk && e.sellability === "sellable")
    .sort((a, b) => b.momentumScore - a.momentumScore);
  const flagged = entries
    .filter((e) => !(e.riskScore < maxRisk && e.sellability === "sellable"))
    .sort((a, b) => b.riskScore - a.riskScore);
  return { shortlist, flagged };
}

export async function runDiscovery(
  provider: MarketDataProvider,
  analyze: AnalyzeFn,
  options: DiscoverOptions = {},
  sampleCandidates?: DiscoveryCandidate[],
): Promise<DiscoveryResult> {
  const limit = options.limit ?? 12;
  const minLiquidityUsd = options.minLiquidityUsd ?? 1_000;
  const maxRisk = options.maxRisk ?? 60;
  const paceMs = options.paceMs ?? 1_500;
  const gaps: DataGap[] = [];
  const sources: SourceRef[] = [];

  let raw: DiscoveryCandidate[] = [];
  if (sampleCandidates) {
    raw = sampleCandidates;
  } else {
    const megafilterPromise =
      provider.mode === "coingecko" && provider.plan === "pro"
        ? provider.getMegafilterPools(minLiquidityUsd).catch((err: unknown) => {
            gaps.push({ section: "Megafilter feed (Analyst+)", reason: err instanceof Error ? err.message : String(err) });
            return null;
          })
        : Promise.resolve(null);
    const [newPools, trending, megafilter] = await Promise.all([
      provider.getNewPools().catch((err: unknown) => {
        gaps.push({ section: "New pools feed", reason: err instanceof Error ? err.message : String(err) });
        return null;
      }),
      provider.getTrendingPools().catch((err: unknown) => {
        gaps.push({ section: "Trending pools feed", reason: err instanceof Error ? err.message : String(err) });
        return null;
      }),
      megafilterPromise,
    ]);
    if (newPools) {
      sources.push(newPools.source);
      raw.push(...newPools.value);
    }
    if (trending) {
      sources.push(trending.source);
      raw.push(...trending.value);
    }
    if (megafilter) {
      sources.push(megafilter.source);
      raw.push(...megafilter.value);
    }
  }

  const candidates = selectCandidates(raw, limit, minLiquidityUsd);
  options.onProgress?.(
    `Discovery: ${raw.length} pools scanned, ${candidates.length} candidates ≥ $${minLiquidityUsd} liquidity (limit ${limit}). Analyzing each with the full dual-score pipeline…`,
  );

  const entries: DiscoveryEntry[] = [];
  const failures: DiscoveryResult["failures"] = [];
  const cache = new Map<string, DueDiligenceReport>();
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    try {
      let report = cache.get(c.tokenAddress);
      if (!report) {
        report = await analyze(c.tokenAddress);
        cache.set(c.tokenAddress, report);
      }
      const entry = toEntry(c, report, maxRisk);
      entries.push(entry);
      options.onProgress?.(
        `  [${i + 1}/${candidates.length}] ${entry.tokenSymbol ?? c.tokenName} — risk ${entry.riskScore} (${entry.riskBand}), momentum ${entry.momentumScore}, sellability ${entry.sellability}`,
      );
    } catch (err) {
      failures.push({ tokenAddress: c.tokenAddress, reason: err instanceof Error ? err.message : String(err) });
      options.onProgress?.(`  [${i + 1}/${candidates.length}] ${c.tokenAddress} — analysis failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (paceMs > 0 && i < candidates.length - 1) await new Promise((r) => setTimeout(r, paceMs));
  }

  const { shortlist, flagged } = rankEntries(entries, maxRisk);
  return {
    generatedAt: new Date().toISOString(),
    providerMode: provider.mode,
    candidatesConsidered: candidates.length,
    shortlist,
    flagged,
    failures,
    sources,
    dataGaps: gaps,
  };
}

function usd(n: number | null): string {
  if (n === null) return "n/a";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

function age(h: number | null): string {
  if (h === null) return "n/a";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

function entryRow(e: DiscoveryEntry, rank: number): string {
  const name = `${e.tokenName ?? e.candidate.tokenName} (${e.tokenSymbol ?? "?"})`;
  return `| ${rank} | ${name} | ${age(e.ageHours)} | ${usd(e.liquidityUsd)} | ${e.riskScore}/100 (${e.riskBand}) | ${e.momentumScore}/100 (${e.momentumBand}) | ${e.sellability} | ${e.reason} |`;
}

/** Render the discovery shortlist as a markdown report. */
export function renderDiscovery(d: DiscoveryResult): string {
  const lines: string[] = [];
  lines.push("# Token Discovery — Early Alpha & Rug Detection");
  lines.push("");
  lines.push(`- **Generated:** ${d.generatedAt}`);
  lines.push(
    `- **Data mode:** ${d.providerMode === "coingecko" ? "CoinGecko API (live)" : d.providerMode === "sample" ? "SAMPLE fixtures (recorded — not live)" : "GeckoTerminal public mirror of CoinGecko onchain data (keyless, live)"}`,
  );
  lines.push(`- **Candidates analyzed:** ${d.candidatesConsidered} (new + trending Solana pools, deduplicated, liquidity-filtered)`);
  lines.push(
    "- **Ranking:** momentum descending among tokens that are sellable (simulated sale succeeded) and below the risk threshold. Momentum = observed accumulation signals, not a price prediction. Run `dd <address>` for the full cited memo on any token below.",
  );
  lines.push("");
  lines.push("## Shortlist — sellable, risk below threshold, ranked by momentum");
  lines.push("");
  if (d.shortlist.length === 0) {
    lines.push("_No candidate passed the sellable + risk filters in this run. See the flagged section — on a fresh-launch feed that is the honest result._");
  } else {
    lines.push("| # | Token | Age | Liquidity | Risk | Momentum | Sellability | Why it ranks here |");
    lines.push("|---|---|---|---|---|---|---|---|");
    d.shortlist.forEach((e, i) => lines.push(entryRow(e, i + 1)));
    lines.push("");
    lines.push("Addresses: " + d.shortlist.map((e) => `${e.tokenSymbol ?? "?"} \`${e.candidate.tokenAddress}\``).join(" · "));
  }
  lines.push("");
  lines.push("## Flagged — analyzed but excluded (nothing hidden)");
  lines.push("");
  if (d.flagged.length === 0) {
    lines.push("_None._");
  } else {
    lines.push("| # | Token | Age | Liquidity | Risk | Momentum | Sellability | Why excluded |");
    lines.push("|---|---|---|---|---|---|---|---|");
    d.flagged.forEach((e, i) => lines.push(entryRow(e, i + 1)));
    lines.push("");
    lines.push("Addresses: " + d.flagged.map((e) => `${e.tokenSymbol ?? "?"} \`${e.candidate.tokenAddress}\``).join(" · "));
  }
  if (d.failures.length > 0) {
    lines.push("");
    lines.push("## Analysis failures");
    lines.push("");
    for (const f of d.failures) lines.push(`- \`${f.tokenAddress}\`: ${f.reason}`);
  }
  if (d.dataGaps.length > 0) {
    lines.push("");
    lines.push("## Data gaps");
    lines.push("");
    for (const g of d.dataGaps) lines.push(`- **${g.section}:** ${g.reason}`);
  }
  lines.push("");
  lines.push("## Sources");
  lines.push("");
  for (const s of d.sources) {
    lines.push(`- **[${s.id}]** ${s.provider} — \`${s.endpoint}\` — retrieved ${s.retrievedAt}${s.sample ? " (sample fixture)" : ""}`);
  }
  lines.push("- Per-token figures come from the same cited due-diligence pipeline as `dd <address>`; run it for the full source list behind any row.");
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("Data by [CoinGecko](https://www.coingecko.com). Research tooling, not financial advice. Verify before you trade.");
  return lines.join("\n");
}
