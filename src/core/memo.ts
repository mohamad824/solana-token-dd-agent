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
  lines.push(`- **Verdict:** **${BAND_LABEL[r.risk.band]}** — risk score **${r.risk.score}/100**, confidence ${r.risk.confidence}${r.dataQuality?.provisional ? " — ⚠️ PROVISIONAL (critical data missing, see Data quality)" : ""}`);
  if (r.dataQuality) {
    lines.push(`- **Data completeness:** ${r.dataQuality.completenessPct}% of sections present${r.dataQuality.provisional ? `; missing critical: ${r.dataQuality.missingCritical.join(", ")}` : ""}`);
  }
  lines.push(`- **Momentum:** **${r.momentum.score}/100 (${r.momentum.band.toUpperCase()})** — accumulation signals only, not a price prediction`);
  lines.push(`- **Combined read:** ${r.momentum.combinedRead}`);
  lines.push("");
  lines.push(
    "> Every figure below carries a [S#] citation. The Sources section at the end maps each citation to its provider, endpoint, and retrieval time. Figures that could not be retrieved are listed under Data gaps — they are never estimated. Momentum signals describe observed accumulation; they do not imply future price.",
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
  for (const i of r.risk.items) lines.push(`- **${i.points >= 0 ? "+" : ""}${i.points}** ${i.label} — ${i.evidence}`);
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
    lines.push(`| Top-10 holder share (API, all accounts) | ${pct(h.top10Pct)} | ${s} |`);
  }
  if (r.concentration?.value.labelingAvailable) {
    const c = r.concentration.value;
    const s = `[${r.concentration.source.id}]`;
    lines.push(`| Top-10 investor-wallet share (excl. vaults) | ${pct(c.top10InvestorPct)} | ${s} |`);
    lines.push(`| Vault share among largest accounts | ${pct(c.vaultSharePct)} | ${s} |`);
  }
  if (r.sellability) {
    const sell = r.sellability.value;
    const s = `[${r.sellability.source.id}]`;
    lines.push(`| Sellability (simulated) | ${sell.status} | ${s} |`);
    if (sell.effectiveTaxPct !== null) lines.push(`| Effective sell tax (est.) | ${pct(sell.effectiveTaxPct)} | ${s} |`);
  }
  if (r.lp?.value.main) {
    const lp = r.lp.value.main;
    const s = `[${r.lp.source.id}]`;
    if (lp.lpMint) {
      lines.push(`| LP burned / locked | ${pct(lp.burnedPct)} / ${pct(lp.lockedPct)} | ${s} |`);
      lines.push(`| Creator LP share | ${pct(lp.creatorLpPct)} | ${s} |`);
    } else if (lp.kind === "pump-fun-curve") {
      lines.push(`| Bonding-curve progress | ${pct(lp.curveProgressPct)} | ${s} |`);
    }
  }
  lines.push(`| Momentum score | ${r.momentum.score}/100 (${r.momentum.band}) | see Momentum section |`);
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
  if (r.concentration && r.concentration.value.labeledAccounts.length > 0) {
    const c = r.concentration.value;
    lines.push("");
    lines.push(
      c.labelingAvailable
        ? `Largest token accounts, labeled by owner (Solana RPC [${r.concentration.source.id}]): top-10 all accounts **${pct(c.top10AllPct)}** · top-10 investor wallets **${pct(c.top10InvestorPct)}** · labeled vaults **${pct(c.vaultSharePct)}**. Concentration on a pool vault is normal market structure, not manipulation; concentration in investor wallets is the rug-relevant figure, and the risk score uses it.`
        : `Largest token accounts (Solana RPC [${r.concentration.source.id}]); owner labeling unavailable, so vaults cannot be separated from investor wallets here.`,
    );
    lines.push("");
    lines.push("| Account | Kind | Balance | % of supply | Owner |");
    lines.push("|---|---|---|---|---|");
    for (const a of c.labeledAccounts.slice(0, 10)) {
      lines.push(`| \`${a.address}\` | ${a.kind} | ${num(a.uiAmount)} | ${pct(a.pctOfSupply, 2)} | ${a.owner ? `\`${a.owner}\`` : "n/a"} |`);
    }
  } else if (r.largestAccounts && r.largestAccounts.value.length > 0) {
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

  /* LP structure */
  lines.push("## LP structure — who can pull the liquidity?");
  lines.push("");
  if (r.lp && r.lp.value.pools.length > 0) {
    const s = `[${r.lp.source.id}]`;
    for (const lp of r.lp.value.pools) {
      const isMain = r.lp.value.main?.poolAddress === lp.poolAddress;
      lines.push(`**Pool \`${lp.poolAddress}\`** (${lp.dexId ?? "unknown DEX"}${isMain ? ", main pool — drives scoring" : ""}) ${s}`);
      if (lp.lpMint) {
        lines.push(`- LP mint: \`${lp.lpMint}\` · LP supply: ${num(lp.lpSupplyUi)} ${s}`);
        lines.push(`- Burned: **${pct(lp.burnedPct)}** · Locked (known locker programs): **${pct(lp.lockedPct)}** · Creator-held: **${pct(lp.creatorLpPct)}** ${s}`);
        lines.push(`- Largest LP holder: ${pct(lp.topLpHolderPct)}${lp.topLpHolder ? ` (\`${lp.topLpHolder}\`)` : ""} ${s}`);
      } else if (lp.kind === "pump-fun-curve") {
        lines.push(`- Bonding curve progress: **${pct(lp.curveProgressPct)}** · complete: ${lp.curveComplete ? "yes" : "no"} ${s}`);
      }
      lines.push(`- ${lp.note}`);
      lines.push("");
    }
    lines.push(`_${r.lp.value.note}_`);
  } else {
    lines.push("_LP analysis unavailable — see Data gaps._");
  }
  lines.push("");

  /* Sellability */
  lines.push("## Sellability (simulated sale)");
  lines.push("");
  if (r.sellability) {
    const sell = r.sellability.value;
    const s = `[${r.sellability.source.id}]`;
    const statusLabel =
      sell.status === "sellable"
        ? "✅ SELLABLE — simulated sale succeeded"
        : sell.status === "no-route"
          ? "🚩 NO SELL ROUTE via Jupiter"
          : sell.status === "simulation-failed"
            ? "🚩 SELL SIMULATION REVERTED"
            : "⚠️ INCONCLUSIVE";
    lines.push(`- **Status:** ${statusLabel} ${s}`);
    if (sell.sellAmountUi !== null) {
      const usdSize = sell.marketPriceUsd !== null ? sell.sellAmountUi * sell.marketPriceUsd : null;
      lines.push(`- Simulated sale size: ~${num(sell.sellAmountUi)} tokens${usdSize !== null ? ` (≈${usd(usdSize)} at the retrieved price; sized at ~$10 or half the simulated seller's balance, whichever is smaller)` : ""} ${s}`);
    }
    if (sell.simulatedSeller) lines.push(`- Simulated seller (real holder wallet): \`${sell.simulatedSeller}\` ${s}`);
    if (sell.quote) {
      lines.push(`- Jupiter quote: ${sell.quote.inAmountRaw} raw units → ${sell.quote.outAmountSol.toFixed(6)} SOL via ${sell.quote.routeLabels.join(" → ") || "n/a"} (slippage tolerance ${sell.quote.slippageBps / 100}%) ${s}`);
    }
    if (sell.impliedPriceUsd !== null) lines.push(`- Implied sell price: ${price(sell.impliedPriceUsd)} vs market ${price(sell.marketPriceUsd)} ${s}`);
    if (sell.priceImpactPct !== null) lines.push(`- Quoted price impact: ${pct(sell.priceImpactPct, 3)} ${s}`);
    if (sell.shortfallPct !== null) lines.push(`- Total shortfall vs market price: ${pct(sell.shortfallPct)} ${s}`);
    if (sell.effectiveTaxPct !== null) lines.push(`- Effective sell tax estimate (shortfall beyond price impact): **${pct(sell.effectiveTaxPct)}** ${s}`);
    if (sell.simulation) {
      lines.push(`- Simulation: ${sell.simulation.ok ? "succeeded" : `failed — ${sell.simulation.err ?? "unknown error"}`}${sell.simulation.unitsConsumed !== null ? ` (${num(sell.simulation.unitsConsumed)} compute units)` : ""} ${s}`);
    }
    lines.push(`- ${sell.note}`);
    lines.push("- Method: Jupiter quote → swap transaction built for the simulated seller → Solana RPC `simulateTransaction`. Nothing was signed or sent.");
  } else {
    lines.push("_Sellability check unavailable — see Data gaps._");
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

  /* Activity + pressure */
  lines.push("## Recent activity & buy/sell pressure");
  lines.push("");
  if (r.recentTrades && r.recentTrades.value.length > 0) {
    const trades = r.recentTrades.value;
    const s = `[${r.recentTrades.source.id}]`;
    lines.push(`- Most recent trade: ${trades[0].blockTimestamp} (${trades[0].kind}, ${usd(trades[0].volumeUsd)}) — tx \`${trades[0].txHash}\` ${s}`);
  }
  if (r.pressure) {
    const p = r.pressure.value;
    const s = `[${r.pressure.source.id}]`;
    lines.push(`- Analyzed window: last ${p.tradesAnalyzed} indexed trades (${p.windowFrom ?? "n/a"} → ${p.windowTo ?? "n/a"}) ${s}`);
    lines.push(`- Buys ${p.buyCount} (${usd(p.buyVolumeUsd)}) vs sells ${p.sellCount} (${usd(p.sellVolumeUsd)}) — buy share **${pct(p.buySharePct)}** of analyzed volume ${s}`);
    lines.push(`- Unique buyers ${p.uniqueBuyers} vs unique sellers ${p.uniqueSellers} ${s}`);
    if (p.largestSellSharePct !== null) lines.push(`- Largest single sell: ${pct(p.largestSellSharePct)} of analyzed sell volume ${s}`);
  } else {
    lines.push("_Trade pressure data unavailable — see Data gaps._");
  }
  lines.push("");

  /* Sniper / insider signals */
  lines.push("## Early-buyer & funding-cluster signals");
  lines.push("");
  if (r.sniper) {
    const sn = r.sniper.value;
    const s = `[${r.sniper.source.id}]`;
    if (sn.earlyBuyerVolumeSharePct !== null) {
      lines.push(`- First-hour buyers (${sn.earlyBuyerCount ?? "n/a"} wallets) account for **${pct(sn.earlyBuyerVolumeSharePct)}** of analyzed buy volume ${s}`);
    } else {
      lines.push(`- Early-buyer share unavailable: ${sn.earlyBuyerGap ?? "insufficient trade history"} ${s}`);
    }
    lines.push(`- Funding clusters checked across ${sn.walletsChecked} top investor wallet(s) ${s}`);
    if (sn.fundingClusters.length > 0) {
      for (const c of sn.fundingClusters) {
        lines.push(`- 🚩 ${c.wallets.length} top wallet(s) share earliest funder \`${c.funder}\`${c.funderIsDeveloper ? " — this funder is the token's developer wallet" : ""} ${s}`);
      }
    } else {
      lines.push(`- No shared-funder cluster found among the checked wallets ${s}`);
    }
    lines.push(`- ${sn.fundingNote}`);
    if (sn.earlyBuyerTrackRecord && sn.earlyBuyerTrackRecord.length > 0) {
      lines.push(`- Early-buyer track record (weak smart-money proxy, confidence low) ${s}:`);
      for (const t of sn.earlyBuyerTrackRecord) {
        lines.push(
          `  - \`${t.wallet}\` ${t.holdsEstablished.length > 0 ? `also holds established token(s): ${t.holdsEstablished.join(", ")}` : "holds none of BONK/WIF/JUP"}`,
        );
      }
    }
    lines.push(`- ${sn.earlyBuyerTrackRecordNote}`);
  } else {
    lines.push("_Sniper/funding signals unavailable — see Data gaps._");
  }
  lines.push("");

  /* v2 (P3): liquidity stress test */
  if (r.liquidityStress) {
    const st = r.liquidityStress.value;
    const s = `[${r.liquidityStress.source.id}]`;
    lines.push("## Liquidity stress test (simulated sell sizes)");
    lines.push("");
    lines.push("| Target sell | Status | Route | Price impact | Implied price | Shortfall vs market | Output |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const row of st.rows) {
      lines.push(
        `| $${row.targetUsd.toLocaleString("en-US")} | ${row.status} | ${row.routeLabels.join(" → ") || "—"} | ${pct(row.priceImpactPct, 3)} | ${price(row.impliedPriceUsd)} | ${pct(row.shortfallPct, 2)} | ${row.outAmountUsd !== null ? usd(row.outAmountUsd) : "n/a"} |`,
      );
    }
    lines.push("");
    lines.push(`- Route reliability: ${st.routeReliability}${st.rows.some((r) => r.status === "quoted" || r.status === "no-route") ? ` ${s}` : ""}`);
    lines.push(`- ⚠️ ${st.note}`);
    lines.push("");
  }

  /* v2 (P2): wallet intelligence */
  if (r.walletIntel) {
    const wi = r.walletIntel.value;
    const s = `[${r.walletIntel.source.id}]`;
    lines.push("## Wallet intelligence (funding graph & coordination)");
    lines.push("");
    lines.push(`- Funding checked across ${wi.walletsChecked} top investor wallet(s); ${wi.edges.length} shared-funder edge(s) found ${s}`);
    for (const e of wi.edges) {
      lines.push(`- \`${e.funder}\` → \`${e.wallet}\`${e.funderIsDeveloper ? " (funder is the developer wallet)" : ""}${e.at ? ` at ${e.at}` : ""} ${s}`);
    }
    if (wi.developerLinkedWallets.length > 0) {
      lines.push(`- Developer-linked wallet(s): ${wi.developerLinkedWallets.map((w) => `\`${w}\``).join(", ")} ${s}`);
    }
    for (const c of wi.classifications) {
      if (c.kind !== "ordinary-or-unknown") lines.push(`- \`${c.wallet}\`: ${c.kind} — ${c.reason} ${s}`);
    }
    for (const b of wi.coordinatedBursts) {
      lines.push(
        `- Coordinated ${b.side} burst signal: ${b.wallets.length} distinct wallets ${b.side === "buy" ? "bought" : "sold"} within ${b.windowStart} → ${b.windowEnd}${b.totalVolumeUsd !== null ? ` (${usd(b.totalVolumeUsd)} analyzed volume)` : ""} ${s}`,
      );
    }
    if (wi.coordinatedBursts.length === 0) lines.push(`- No coordinated buy/sell burst (≥3 wallets, same side, 10-minute window) in the analyzed trades ${s}`);
    lines.push(`- ⚠️ ${wi.caveat}`);
    lines.push("");
  }

  /* Momentum */
  lines.push("## Momentum signals (early alpha)");
  lines.push("");
  lines.push(`Momentum score: **${r.momentum.score}/100 (${r.momentum.band.toUpperCase()})**. Signals, not predictions — momentum describes observed accumulation and does not imply future price.`);
  lines.push("");
  lines.push("| Signal | Points | Evidence |");
  lines.push("|---|---|---|");
  for (const sig of r.momentum.signals) {
    lines.push(`| ${sig.label} | ${sig.points}/${sig.maxPoints} | ${sig.evidence} |`);
  }
  lines.push("");
  lines.push(`**Combined read (momentum ${r.momentum.score} × risk ${r.risk.score}):** ${r.momentum.combinedRead}`);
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

  /* v2 (P6): data quality */
  if (r.dataQuality) {
    const q = r.dataQuality;
    lines.push("## Data quality");
    lines.push("");
    lines.push(`- Completeness: **${q.completenessPct}%** (${q.sections.filter((x) => x.present).length}/${q.sections.length} sections)${q.provisional ? " — ⚠️ PROVISIONAL verdict" : ""}`);
    lines.push(`- ${q.note}`);
    const missing = q.sections.filter((x) => !x.present);
    if (missing.length > 0) lines.push(`- Missing sections: ${missing.map((x) => `${x.section}${x.critical ? " (critical)" : ""}`).join(", ")}`);
    lines.push("");
  }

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
