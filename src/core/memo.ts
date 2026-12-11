/**
 * Markdown memo renderer. Every figure carries a [S#] citation that resolves
 * to the Sources section (provider + endpoint + retrieval timestamp).
 */
import type { DueDiligenceReport } from "./types.js";

function usd(n: number | null | undefined): string {
  if (n === null || n === undefined) return "n/a";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

function price(n: number | null | undefined): string {
  if (n === null || n === undefined) return "n/a";
  if (n >= 1) return `$${n.toFixed(4)}`;
  if (n >= 0.01) return `$${n.toFixed(6)}`;
  // Tiny memecoin prices: fixed-point with trailing zeros trimmed, never e-notation.
  return `$${n.toFixed(12).replace(/0+$/, "").replace(/\.$/, "")}`;
}

function pct(n: number | null | undefined, digits = 1): string {
  return n === null || n === undefined ? "n/a" : `${n.toFixed(digits)}%`;
}

function num(n: number | null | undefined): string {
  if (n === null || n === undefined) return "n/a";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

const BAND_LABEL: Record<DueDiligenceReport["risk"]["band"], string> = {
  low: "LOW RISK",
  moderate: "MODERATE RISK",
  elevated: "ELEVATED RISK",
  high: "HIGH RISK",
  extreme: "EXTREME RISK",
};

export function renderMemo(r: DueDiligenceReport): string {
  const t = r.token.value;
  const m = r.market?.value;
  const sec = r.security?.value;
  const lines: string[] = [];

  lines.push(`# Token Due-Diligence Memo — ${t.name ?? "Unknown"} (${t.symbol ?? "?"})`);
  lines.push("");
  lines.push(`- **Token:** \`${t.address}\` (Solana)`);
  lines.push(`- **Generated:** ${r.generatedAt}`);
  lines.push(`- **Data mode:** ${r.providerMode === "coingecko" ? "CoinGecko API (live)" : r.providerMode === "sample" ? "SAMPLE fixtures (recorded responses — not live)" : "GeckoTerminal public mirror of CoinGecko onchain data (keyless, live)"}`);
  lines.push(`- **Verdict:** **${BAND_LABEL[r.risk.band]}** — risk score **${r.risk.score}/100**, confidence ${r.risk.confidence}`);
  lines.push("");
  lines.push(
    "> Every figure below carries a [S#] citation. The Sources section at the end maps each citation to its provider, endpoint, and retrieval time. Figures that could not be retrieved are listed under Data gaps — they are never estimated.",
  );
  lines.push("");

  /* Verdict */
  lines.push("## Verdict");
  lines.push("");
  if (r.risk.redFlags.length > 0) {
    lines.push("Red flags:");
    for (const f of r.risk.redFlags) lines.push(`- 🚩 ${f}`);
  } else {
    lines.push("No red flags triggered by the scoring rules. That is not a safety guarantee — read the full memo.");
  }
  lines.push("");
  lines.push("Risk score breakdown (points add up to the score; each line cites its evidence):");
  lines.push("");
  if (r.risk.items.length === 0) lines.push("- No risk points accrued.");
  for (const i of r.risk.items) lines.push(`- **+${i.points}** ${i.label} — ${i.evidence}`);
  lines.push("");

  /* Key figures */
  lines.push("## Key figures");
  lines.push("");
  lines.push("| Figure | Value | Source |");
  lines.push("|---|---|---|");
  if (m) {
    const s = `[${r.market!.source.id}]`;
    lines.push(`| Price | ${price(m.priceUsd)} | ${s} |`);
    lines.push(`| Market cap | ${usd(m.marketCapUsd)} | ${s} |`);
    lines.push(`| FDV | ${usd(m.fdvUsd)} | ${s} |`);
    lines.push(`| Total liquidity (reserve) | ${usd(m.totalReserveUsd)} | ${s} |`);
    lines.push(`| 24h volume | ${usd(m.volume24hUsd)} | ${s} |`);
    lines.push(`| Total supply | ${num(m.totalSupply)} | ${s} |`);
  }
  if (r.holders) {
    const h = r.holders.value;
    const s = `[${r.holders.source.id}]`;
    lines.push(`| Holders | ${num(h.count)} | ${s} |`);
    lines.push(`| Top-10 holder share | ${pct(h.top10Pct)} | ${s} |`);
  }
  if (sec?.gtScore !== null && sec?.gtScore !== undefined) {
    // GT score comes from token info (same source as holders), not the RPC mint read.
    lines.push(`| GT trust score | ${sec.gtScore.toFixed(1)}/100 | [${(r.holders ?? r.security)!.source.id}] |`);
  }
  lines.push("");

  /* Liquidity & pools */
  lines.push("## Liquidity & pools");
  lines.push("");
  if (r.pools && r.pools.value.length > 0) {
    lines.push(`| Pool | DEX | Reserve | 24h volume | 24h Δ | Buys/Sells 24h | Created |`);
    lines.push(`|---|---|---|---|---|---|---|`);
    for (const p of r.pools.value.slice(0, 8)) {
      lines.push(
        `| ${p.name} | ${p.dexId ?? "n/a"} | ${usd(p.reserveUsd)} | ${usd(p.volume24hUsd)} | ${pct(p.priceChange24hPct)} | ${p.txns24h.buys ?? "n/a"}/${p.txns24h.sells ?? "n/a"} | ${p.createdAt?.slice(0, 10) ?? "n/a"} |`,
      );
    }
    lines.push("");
    lines.push(`Pool data: [${r.pools.source.id}]. Pool addresses: ${r.pools.value.slice(0, 3).map((p) => `\`${p.address}\``).join(", ")}`);
  } else if (r.pools) {
    lines.push("No indexed pools found for this token. Without a pool there is no DEX market to buy or sell into.");
  } else {
    lines.push("_Pool data unavailable — see Data gaps._");
  }
  lines.push("");

  /* Holders */
  lines.push("## Holders & concentration");
  lines.push("");
  if (r.holders) {
    const h = r.holders.value;
    const s = `[${r.holders.source.id}]`;
    lines.push(`- Holder count: **${num(h.count)}** ${s}`);
    lines.push(`- Top 10: **${pct(h.top10Pct)}** · 11–20: ${pct(h.pct11to20)} · 21–40: ${pct(h.pct21to40)} · rest: ${pct(h.restPct)} ${s}`);
    if (h.lastUpdated) lines.push(`- Distribution last updated: ${h.lastUpdated} ${s}`);
  } else {
    lines.push("_Holder distribution unavailable — see Data gaps._");
  }
  if (r.largestAccounts && r.largestAccounts.value.length > 0) {
    lines.push("");
    lines.push(`Largest token accounts (Solana RPC cross-check [${r.largestAccounts.source.id}]):`);
    lines.push("");
    lines.push("| Account | Balance | % of supply |");
    lines.push("|---|---|---|");
    for (const a of r.largestAccounts.value.slice(0, 10)) {
      lines.push(`| \`${a.address}\` | ${num(a.uiAmount)} | ${pct(a.pctOfSupply, 2)} |`);
    }
  }
  lines.push("");

  /* Security */
  lines.push("## Security & authorities");
  lines.push("");
  if (sec) {
    const s = `[${r.security!.source.id}]`;
    const auth = (v: string | null) => (v === null ? "unknown" : v === "no" ? "✅ renounced / none" : `🚩 ACTIVE — \`${v}\``);
    lines.push(`- Mint authority: ${auth(sec.mintAuthority)} ${s}`);
    lines.push(`- Freeze authority: ${auth(sec.freezeAuthority)} ${s}`);
    lines.push(`- Token program: ${sec.tokenProgram ?? "unknown"} ${s}`);
    if (sec.transferFeePct !== null) lines.push(`- Transfer fee (sell tax): **${sec.transferFeePct}%** ${s}`);
    if (sec.permanentDelegate) lines.push(`- 🚩 Permanent delegate: \`${sec.permanentDelegate}\` ${s}`);
    if (sec.hasTransferHook !== null) lines.push(`- Transfer hook: ${sec.hasTransferHook ? "present" : "none"} ${s}`);
    if (sec.defaultAccountFrozen !== null) lines.push(`- Accounts frozen by default: ${sec.defaultAccountFrozen ? "🚩 yes" : "no"} ${s}`);
    lines.push(`- Honeypot flag: ${sec.isHoneypot ?? "unknown"} ${r.holders ? `[${r.holders.source.id}]` : s}`);
    const infoSrc = r.holders ? `[${r.holders.source.id}]` : s;
    if (sec.gtScoreDetails) {
      lines.push(`- GT score details: ${Object.entries(sec.gtScoreDetails).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(" · ")} ${infoSrc}`);
    }
    if (sec.developerAddress) lines.push(`- Developer address: \`${sec.developerAddress}\` (holds ${pct(sec.developerHoldingPct, 2)}) ${infoSrc}`);
  } else {
    lines.push("_Security data unavailable — see Data gaps._");
  }
  lines.push("");

  /* Price history */
  lines.push("## Price history (30d)");
  lines.push("");
  if (r.ohlcv && r.ohlcv.value.length > 0) {
    const pts = r.ohlcv.value;
    const high = Math.max(...pts.map((p) => p.high));
    const low = Math.min(...pts.map((p) => p.low));
    const last = pts[pts.length - 1];
    const first = pts[0];
    const change = first.close > 0 ? ((last.close - first.close) / first.close) * 100 : null;
    const s = `[${r.ohlcv.source.id}]`;
    lines.push(`- Period: ${new Date(first.t * 1000).toISOString().slice(0, 10)} → ${new Date(last.t * 1000).toISOString().slice(0, 10)} (${pts.length} daily candles) ${s}`);
    lines.push(`- High ${price(high)} · Low ${price(low)} · Last close ${price(last.close)} · Change over period ${pct(change)} ${s}`);
  } else {
    lines.push("_Price history unavailable — see Data gaps._");
  }
  lines.push("");

  /* Activity */
  lines.push("## Recent activity");
  lines.push("");
  if (r.recentTrades && r.recentTrades.value.length > 0) {
    const trades = r.recentTrades.value;
    const buys = trades.filter((x) => x.kind === "buy").length;
    const sells = trades.filter((x) => x.kind === "sell").length;
    const s = `[${r.recentTrades.source.id}]`;
    lines.push(`- Last ${trades.length} indexed trades: ${buys} buys / ${sells} sells ${s}`);
    lines.push(`- Most recent trade: ${trades[0].blockTimestamp} (${trades[0].kind}, ${usd(trades[0].volumeUsd)}) — tx \`${trades[0].txHash}\` ${s}`);
  } else {
    lines.push("_Trade data unavailable — see Data gaps._");
  }
  lines.push("");

  /* Comparables */
  lines.push("## Category comparables");
  lines.push("");
  if (r.comparables && r.comparables.value.length > 0) {
    lines.push("| Coin | Market cap | Price | 24h Δ |");
    lines.push("|---|---|---|---|");
    for (const c of r.comparables.value) {
      lines.push(`| ${c.name} (${c.symbol.toUpperCase()}) | ${usd(c.marketCapUsd)} | ${price(c.priceUsd)} | ${pct(c.priceChange24hPct)} |`);
    }
    lines.push("");
    lines.push(`Source: [${r.comparables.source.id}]`);
  } else {
    lines.push("_No comparables available — see Data gaps._");
  }
  lines.push("");

  /* Wallet exposure */
  if (r.walletExposure) {
    const w = r.walletExposure.value;
    lines.push("## Wallet exposure");
    lines.push("");
    lines.push(
      w.holdsToken
        ? `Wallet \`${w.wallet}\` holds **${num(w.uiBalance)}** tokens = **${pct(w.pctOfSupply, 4)}** of supply (${usd(w.valueUsd)} at the retrieved price) [${r.walletExposure.source.id}]. Read-only check; nothing was signed.`
        : `Wallet \`${w.wallet}\` holds **none** of this token [${r.walletExposure.source.id}]. Read-only check; nothing was signed.`,
    );
    lines.push("");
  }

  /* Proven vs unproven */
  lines.push("## Proven facts vs unproven claims");
  lines.push("");
  lines.push("**Proven** (each backed by a cited source above):");
  for (const f of r.provenFacts) lines.push(`- ${f}`);
  lines.push("");
  lines.push("**Unproven** (treat as marketing until independently verified):");
  for (const f of r.unprovenClaims) lines.push(`- ${f}`);
  lines.push("");

  /* Data gaps */
  if (r.dataGaps.length > 0) {
    lines.push("## Data gaps");
    lines.push("");
    for (const g of r.dataGaps) lines.push(`- **${g.section}:** ${g.reason}`);
    lines.push("");
  }

  /* Sources */
  lines.push("## Sources");
  lines.push("");
  for (const s of r.sources) {
    lines.push(`- **[${s.id}]** ${s.provider} — \`${s.endpoint}\` — retrieved ${s.retrievedAt}${s.sample ? " (sample fixture)" : ""}`);
  }
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("Data by [CoinGecko](https://www.coingecko.com) · Solana RPC reads are public mainnet data. This memo is research tooling, not financial advice. Verify before you trade.");
  return lines.join("\n");
}
