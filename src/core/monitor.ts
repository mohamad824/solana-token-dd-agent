/**
 * Monitoring alerts (v2, P5).
 *
 * Structured, configurable alert events over watch-mode snapshots.
 * Defaults reproduce the pre-v2 watch thresholds (liquidity drop >20%,
 * LP supply drop >10%, creator LP share fall ≥10pts, top LP holder fall
 * ≥15pts, momentum crossing into strong) and add developer-holding,
 * holder-count outflow, concentration rise, and sell-pressure spike
 * checks when the snapshot carries those fields. Missing fields skip
 * their check — absence of data never fabricates an alert or an all-clear.
 */
import type { Snapshot } from "./types.js";

export interface AlertConfig {
  liquidityDropPct: number;
  lpSupplyDropPct: number;
  creatorLpFallPts: number;
  topLpHolderFallPts: number;
  holderCountDropPct: number;
  top10InvestorRisePts: number;
  sellShareSpikePts: number;
  developerHoldingFallPts: number;
}

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  liquidityDropPct: 20,
  lpSupplyDropPct: 10,
  creatorLpFallPts: 10,
  topLpHolderFallPts: 15,
  holderCountDropPct: 5,
  top10InvestorRisePts: 10,
  sellShareSpikePts: 25,
  developerHoldingFallPts: 2,
};

export interface AlertEvent {
  at: string;
  kind: string;
  message: string;
  values: Record<string, number | string | null>;
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

export function diffSnapshotsStructured(
  prev: Snapshot,
  curr: Snapshot,
  config: AlertConfig = DEFAULT_ALERT_CONFIG,
): AlertEvent[] {
  const events: AlertEvent[] = [];
  const push = (kind: string, message: string, values: AlertEvent["values"]) =>
    events.push({ at: curr.at, kind, message, values });

  if (prev.band !== curr.band) {
    push("risk-band-change", `RISK BAND CHANGED: ${prev.band} (${prev.score}) -> ${curr.band} (${curr.score})`, {
      prevBand: prev.band,
      currBand: curr.band,
      prevScore: prev.score,
      currScore: curr.score,
    });
  } else if (curr.score - prev.score >= 10) {
    push("risk-score-rise", `Risk score rose ${prev.score} -> ${curr.score} (same band)`, {
      prevScore: prev.score,
      currScore: curr.score,
    });
  }
  if (prev.totalReserveUsd && curr.totalReserveUsd !== null && prev.totalReserveUsd > 0) {
    const dropPct = ((prev.totalReserveUsd - curr.totalReserveUsd) / prev.totalReserveUsd) * 100;
    if (dropPct > config.liquidityDropPct) {
      push(
        "liquidity-drop",
        `LIQUIDITY DROP: ${fmtUsd(prev.totalReserveUsd)} -> ${fmtUsd(curr.totalReserveUsd)} (-${dropPct.toFixed(1)}%)`,
        { prevUsd: prev.totalReserveUsd, currUsd: curr.totalReserveUsd, dropPct },
      );
    }
  }
  if (prev.momentumScore < 60 && curr.momentumScore >= 60) {
    push("momentum-strong", `Momentum crossed into strong: ${prev.momentumScore} -> ${curr.momentumScore}`, {
      prev: prev.momentumScore,
      curr: curr.momentumScore,
    });
  }
  if (prev.lpSupplyUi && curr.lpSupplyUi !== null && prev.lpSupplyUi > 0) {
    const dropPct = ((prev.lpSupplyUi - curr.lpSupplyUi) / prev.lpSupplyUi) * 100;
    if (dropPct > config.lpSupplyDropPct) {
      push(
        "lp-supply-drop",
        `LP SUPPLY DROP: ${prev.lpSupplyUi.toFixed(2)} -> ${curr.lpSupplyUi.toFixed(2)} (-${dropPct.toFixed(1)}%) — LP burned or withdrawn since last cycle`,
        { prev: prev.lpSupplyUi, curr: curr.lpSupplyUi, dropPct },
      );
    }
  }
  if (prev.creatorLpPct !== null && curr.creatorLpPct !== null && prev.creatorLpPct - curr.creatorLpPct >= config.creatorLpFallPts) {
    push(
      "creator-lp-fall",
      `CREATOR LP SHARE FELL: ${prev.creatorLpPct.toFixed(1)}% -> ${curr.creatorLpPct.toFixed(1)}% — creator is exiting LP (liquidity withdrawal in progress?)`,
      { prevPct: prev.creatorLpPct, currPct: curr.creatorLpPct },
    );
  }
  if (prev.topLpHolderPct !== null && curr.topLpHolderPct !== null && prev.topLpHolderPct - curr.topLpHolderPct >= config.topLpHolderFallPts) {
    push(
      "top-lp-holder-fall",
      `TOP LP HOLDER SHARE FELL: ${prev.topLpHolderPct.toFixed(1)}% -> ${curr.topLpHolderPct.toFixed(1)}% — large LP position moved`,
      { prevPct: prev.topLpHolderPct, currPct: curr.topLpHolderPct },
    );
  }
  if (prev.curveProgressPct !== null && prev.curveProgressPct < 100 && curr.curveProgressPct === null) {
    push(
      "bonding-curve-gone",
      `BONDING CURVE GONE: curve was at ${prev.curveProgressPct.toFixed(1)}% — token likely graduated/migrated or the curve pool disappeared`,
      { prevPct: prev.curveProgressPct },
    );
  }
  // v2 additions — only when both snapshots carry the field.
  if (
    prev.developerHoldingPct != null &&
    curr.developerHoldingPct != null &&
    prev.developerHoldingPct - curr.developerHoldingPct >= config.developerHoldingFallPts
  ) {
    push(
      "developer-holding-fall",
      `DEVELOPER HOLDING FELL: ${prev.developerHoldingPct.toFixed(2)}% -> ${curr.developerHoldingPct.toFixed(2)}% of supply — developer wallet is reducing (sell or transfer; destination not proven by this check)`,
      { prevPct: prev.developerHoldingPct, currPct: curr.developerHoldingPct },
    );
  }
  if (prev.holderCount != null && curr.holderCount != null && prev.holderCount > 0) {
    const dropPct = ((prev.holderCount - curr.holderCount) / prev.holderCount) * 100;
    if (dropPct > config.holderCountDropPct) {
      push("holder-outflow", `HOLDER COUNT DROP: ${prev.holderCount} -> ${curr.holderCount} (-${dropPct.toFixed(1)}%) — abnormal holder outflow`, {
        prev: prev.holderCount,
        curr: curr.holderCount,
        dropPct,
      });
    }
  }
  if (
    prev.top10InvestorPct != null &&
    curr.top10InvestorPct != null &&
    curr.top10InvestorPct - prev.top10InvestorPct >= config.top10InvestorRisePts
  ) {
    push(
      "concentration-rise",
      `TOP-10 INVESTOR SHARE ROSE: ${prev.top10InvestorPct.toFixed(1)}% -> ${curr.top10InvestorPct.toFixed(1)}% — supply concentrating into fewer wallets`,
      { prevPct: prev.top10InvestorPct, currPct: curr.top10InvestorPct },
    );
  }
  if (prev.sellSharePct != null && curr.sellSharePct != null && curr.sellSharePct - prev.sellSharePct >= config.sellShareSpikePts) {
    push(
      "sell-pressure-spike",
      `SELL PRESSURE SPIKE: sell share of analyzed volume ${prev.sellSharePct.toFixed(1)}% -> ${curr.sellSharePct.toFixed(1)}%${curr.uniqueSellers != null ? ` (${curr.uniqueSellers} unique sellers in window)` : ""}`,
      { prevPct: prev.sellSharePct, currPct: curr.sellSharePct, uniqueSellers: curr.uniqueSellers ?? null },
    );
  }
  return events;
}

/** One JSONL line for the historical event log. */
export function alertEventLine(event: AlertEvent, tokenAddress: string): string {
  return JSON.stringify({ type: "alert", token: tokenAddress, ...event });
}

export function statusEventLine(snapshot: Snapshot, tokenAddress: string): string {
  return JSON.stringify({ type: "status", token: tokenAddress, ...snapshot });
}
