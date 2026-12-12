/**
 * Compare mode — side-by-side read of two due-diligence reports.
 *
 * Pure presentation over two existing reports: no new scoring, no new
 * data. The relative verdict names which token is lower-risk and which
 * carries stronger momentum signals, and explicitly refuses to turn
 * that into a buy recommendation — different risk/momentum profiles
 * are different bets, and the scores are heuristics over sourced
 * figures, not predictions.
 */
import type { DueDiligenceReport } from "./types.js";

export interface CompareSummary {
  label: string;
  address: string;
  riskScore: number;
  riskBand: string;
  momentumScore: number;
  momentumBand: string;
  sellability: string;
  liquidityUsd: number | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  holderCount: number | null;
  top10InvestorPct: number | null;
  lp: string;
  dataQuality: string;
  provisional: boolean;
  redFlags: number;
}

export interface CompareResult {
  a: CompareSummary;
  b: CompareSummary;
  /** Relative, honest read. Never a buy recommendation. */
  verdict: string;
  disclaimer: string;
}

function usd(n: number | null): string {
  if (n === null) return "n/a";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

function pct(n: number | null): string {
  return n === null ? "n/a" : `${n.toFixed(1)}%`;
}

export function summarizeForCompare(report: DueDiligenceReport): CompareSummary {
  const t = report.token.value;
  const label = t.symbol ? `${t.name ?? t.symbol} (${t.symbol})` : (t.name ?? t.address);
  const main = report.lp?.value.main ?? null;
  const lp = !main
    ? "n/a"
    : main.lpMint
      ? `burned ${pct(main.burnedPct)} · locked ${pct(main.lockedPct)} · creator ${pct(main.creatorLpPct)}`
      : main.kind;
  const dq = report.dataQuality;
  return {
    label,
    address: t.address,
    riskScore: report.risk.score,
    riskBand: report.risk.band,
    momentumScore: report.momentum.score,
    momentumBand: report.momentum.band,
    sellability: report.sellability?.value.status ?? "n/a",
    liquidityUsd: report.market?.value.totalReserveUsd ?? null,
    priceUsd: report.market?.value.priceUsd ?? null,
    fdvUsd: report.market?.value.fdvUsd ?? null,
    holderCount: report.holders?.value.count ?? null,
    top10InvestorPct: report.concentration?.value.top10InvestorPct ?? null,
    lp,
    dataQuality: dq ? `${dq.completenessPct}% complete${dq.provisional ? " · PROVISIONAL" : ""}` : "n/a",
    provisional: dq?.provisional ?? false,
    redFlags: report.risk.redFlags.length,
  };
}

export function compareReports(a: DueDiligenceReport, b: DueDiligenceReport): CompareResult {
  const sa = summarizeForCompare(a);
  const sb = summarizeForCompare(b);
  const lowerRisk = sa.riskScore === sb.riskScore ? null : sa.riskScore < sb.riskScore ? sa : sb;
  const higherMomentum =
    sa.momentumScore === sb.momentumScore ? null : sa.momentumScore > sb.momentumScore ? sa : sb;
  const parts: string[] = [];
  if (lowerRisk) parts.push(`${lowerRisk.label} carries the lower structural risk (${Math.min(sa.riskScore, sb.riskScore)} vs ${Math.max(sa.riskScore, sb.riskScore)})`);
  else parts.push(`both score the same structural risk (${sa.riskScore})`);
  if (higherMomentum)
    parts.push(`${higherMomentum.label} shows stronger momentum signals (${Math.max(sa.momentumScore, sb.momentumScore)} vs ${Math.min(sa.momentumScore, sb.momentumScore)})`);
  else parts.push(`momentum signals are equal (${sa.momentumScore})`);
  if (sa.provisional || sb.provisional)
    parts.push(
      `note: ${[sa.provisional ? sa.label : null, sb.provisional ? sb.label : null].filter(Boolean).join(" and ")} verdict is PROVISIONAL (critical data missing), so this comparison is unsettled on that side`,
    );
  const verdict = `${parts.join("; ")}. Different risk/momentum profiles are different bets — this is a structural comparison, not a recommendation to buy either token.`;
  return {
    a: sa,
    b: sb,
    verdict,
    disclaimer:
      "Scores are heuristics over sourced figures (see each token's full memo for citations). Momentum is an accumulation signal, not a price prediction. Research tooling, not financial advice.",
  };
}

export function renderCompare(result: CompareResult): string {
  const { a, b } = result;
  const rows: Array<[string, string, string]> = [
    ["Risk score", `${a.riskScore}/100 (${a.riskBand})`, `${b.riskScore}/100 (${b.riskBand})`],
    ["Momentum score", `${a.momentumScore}/100 (${a.momentumBand})`, `${b.momentumScore}/100 (${b.momentumBand})`],
    ["Sellability (simulated)", a.sellability, b.sellability],
    ["Liquidity (total reserve)", usd(a.liquidityUsd), usd(b.liquidityUsd)],
    ["Price", a.priceUsd === null ? "n/a" : `$${a.priceUsd}`, b.priceUsd === null ? "n/a" : `$${b.priceUsd}`],
    ["FDV", usd(a.fdvUsd), usd(b.fdvUsd)],
    ["Holders", a.holderCount === null ? "n/a" : a.holderCount.toLocaleString("en-US"), b.holderCount === null ? "n/a" : b.holderCount.toLocaleString("en-US")],
    ["Top-10 investor share", pct(a.top10InvestorPct), pct(b.top10InvestorPct)],
    ["LP (main pool)", a.lp, b.lp],
    ["Red flags", String(a.redFlags), String(b.redFlags)],
    ["Data quality", a.dataQuality, b.dataQuality],
  ];
  const lines = [
    `# Compare: ${a.label} vs ${b.label}`,
    "",
    `| Metric | ${a.label} | ${b.label} |`,
    "|---|---|---|",
    ...rows.map(([m, va, vb]) => `| ${m} | ${va} | ${vb} |`),
    "",
    `Addresses: \`${a.address}\` vs \`${b.address}\``,
    "",
    `**Relative read:** ${result.verdict}`,
    "",
    `_${result.disclaimer}_`,
  ];
  return lines.join("\n");
}
