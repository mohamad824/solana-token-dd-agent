/**
 * Wallet intelligence (v2, P2).
 *
 * Builds a temporal funding graph and coordination signals from data the
 * pipeline already collected (funding clusters, trades feed, labeled
 * accounts). Pure functions — no RPC here; coverage expansion (top-20)
 * happens in analyze.ts via the funding-wallet limit.
 *
 * Hard rule: shared funding is a coordination *signal*, never proof of
 * common ownership. Exchange/program classification requires evidence:
 * off-curve owners are program PDAs; a wallet is only called an exchange
 * when a sourced label is supplied by the caller. This module hardcodes
 * no exchange address list from memory.
 */
import { isOnCurve } from "./solana.js";
import type { TradeInfo } from "./types.js";

export type WalletClass =
  | "developer"
  | "program-or-pda"
  | "exchange-labeled"
  | "ordinary-or-unknown";

export interface WalletClassification {
  wallet: string;
  kind: WalletClass;
  reason: string;
}

export interface FundingEdge {
  funder: string;
  wallet: string;
  /** ISO timestamp of the funding transaction when known. */
  at: string | null;
  funderIsDeveloper: boolean;
}

export interface CoordinatedBurst {
  side: "buy" | "sell";
  wallets: string[];
  windowStart: string;
  windowEnd: string;
  totalVolumeUsd: number | null;
}

export interface WalletIntelInfo {
  /** Wallets whose funding was checked (coverage of this analysis). */
  walletsChecked: number;
  edges: FundingEdge[];
  classifications: WalletClassification[];
  /** Wallets funded directly by the developer wallet. */
  developerLinkedWallets: string[];
  coordinatedBursts: CoordinatedBurst[];
  caveat: string;
}

export const WALLET_INTEL_CAVEAT =
  "Shared funding and synchronized trading are coordination signals, not proof of common ownership. " +
  "Exchanges, launchpads, and popular funding services fund many unrelated wallets; treat clusters as " +
  "leads for manual review, never as an identity verdict.";

export function classifyWallet(
  wallet: string,
  opts: { developerAddress?: string | null; exchangeLabels?: Map<string, string> } = {},
): WalletClassification {
  if (opts.developerAddress && wallet === opts.developerAddress) {
    return { wallet, kind: "developer", reason: "matches the token developer address from token info" };
  }
  const label = opts.exchangeLabels?.get(wallet);
  if (label) {
    return { wallet, kind: "exchange-labeled", reason: `labeled by caller-supplied source: ${label}` };
  }
  if (!isOnCurve(wallet)) {
    return { wallet, kind: "program-or-pda", reason: "address is off-curve (program-derived account, not a normal wallet)" };
  }
  return {
    wallet,
    kind: "ordinary-or-unknown",
    reason: "on-curve wallet with no sourced exchange/program label available — not assumed to be an exchange",
  };
}

/**
 * Detect coordinated bursts: at least `minWallets` distinct wallets
 * trading the same side inside any `windowMinutes` window. Sliding
 * window over time-sorted trades; overlapping detections are merged by
 * keeping the largest wallet set per side/window start.
 */
export function detectCoordinatedBursts(
  trades: TradeInfo[],
  opts: { windowMinutes?: number; minWallets?: number } = {},
): CoordinatedBurst[] {
  const windowMs = (opts.windowMinutes ?? 10) * 60_000;
  const minWallets = opts.minWallets ?? 3;
  const bursts: CoordinatedBurst[] = [];
  for (const side of ["buy", "sell"] as const) {
    const sideTrades = trades
      .filter((t) => t.kind === side && t.fromAddress)
      .map((t) => ({ t, ms: new Date(t.blockTimestamp).getTime() }))
      .filter((x) => Number.isFinite(x.ms))
      .sort((a, b) => a.ms - b.ms);
    let best: CoordinatedBurst | null = null;
    for (let i = 0; i < sideTrades.length; i++) {
      const start = sideTrades[i].ms;
      const inWindow = sideTrades.filter((x) => x.ms >= start && x.ms <= start + windowMs);
      const wallets = [...new Set(inWindow.map((x) => x.t.fromAddress as string))];
      if (wallets.length >= minWallets && (best === null || wallets.length > best.wallets.length)) {
        const vols = inWindow.map((x) => x.t.volumeUsd).filter((v): v is number => v !== null);
        best = {
          side,
          wallets,
          windowStart: new Date(start).toISOString(),
          windowEnd: new Date(start + windowMs).toISOString(),
          totalVolumeUsd: vols.length ? vols.reduce((s, v) => s + v, 0) : null,
        };
      }
    }
    if (best) bursts.push(best);
  }
  return bursts;
}

export interface WalletIntelInputs {
  fundingClusters: Array<{ funder: string; wallets: string[]; funderIsDeveloper: boolean }>;
  /** Optional funder -> wallet funding timestamps (ISO), keyed `funder|wallet`. */
  edgeTimes?: Map<string, string>;
  walletsChecked: number;
  developerAddress: string | null;
  trades: TradeInfo[];
  exchangeLabels?: Map<string, string>;
}

export function buildWalletIntel(inputs: WalletIntelInputs): WalletIntelInfo {
  const edges: FundingEdge[] = [];
  const walletSet = new Set<string>();
  for (const c of inputs.fundingClusters) {
    walletSet.add(c.funder);
    for (const w of c.wallets) {
      walletSet.add(w);
      edges.push({
        funder: c.funder,
        wallet: w,
        at: inputs.edgeTimes?.get(`${c.funder}|${w}`) ?? null,
        funderIsDeveloper: c.funderIsDeveloper,
      });
    }
  }
  if (inputs.developerAddress) walletSet.add(inputs.developerAddress);
  const classifications = [...walletSet].map((w) =>
    classifyWallet(w, { developerAddress: inputs.developerAddress, exchangeLabels: inputs.exchangeLabels }),
  );
  const developerLinkedWallets = [
    ...new Set(edges.filter((e) => e.funderIsDeveloper).map((e) => e.wallet)),
  ];
  return {
    walletsChecked: inputs.walletsChecked,
    edges,
    classifications,
    developerLinkedWallets,
    coordinatedBursts: detectCoordinatedBursts(inputs.trades),
    caveat: WALLET_INTEL_CAVEAT,
  };
}
