/**
 * Shared types for the Solana token due-diligence agent.
 *
 * Core design rule: every figure that reaches a memo is wrapped in a
 * `Sourced<T>` — the value, where it came from, and when it was retrieved.
 * Nothing is printed without provenance, and missing data is represented
 * explicitly (`null` + a `DataGap`) instead of being invented.
 */

import type { DataQualityInfo } from "./quality.js";
import type { LiquidityStressInfo } from "./stress.js";
import type { WalletIntelInfo } from "./wallet-intel.js";

export type { DataQualityInfo, LiquidityStressInfo, WalletIntelInfo };

export interface SourceRef {
  /** Short citation id used in memos, e.g. "S3". */
  id: string;
  /** Human-readable provider, e.g. "CoinGecko API" or "Solana RPC". */
  provider: string;
  /** Endpoint path or RPC method, e.g. "GET /onchain/networks/solana/tokens/{address}/info". */
  endpoint: string;
  /** ISO-8601 retrieval timestamp (UTC). */
  retrievedAt: string;
  /** True when the value came from bundled sample fixtures, not a live call. */
  sample?: boolean;
}

export interface Sourced<T> {
  value: T;
  source: SourceRef;
}

export interface DataGap {
  section: string;
  reason: string;
}

export type ProviderMode = "coingecko" | "geckoterminal-mirror" | "sample";

export interface TokenIdentity {
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
}

export interface MarketFigures {
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  totalReserveUsd: number | null;
  volume24hUsd: number | null;
  totalSupply: number | null;
}

export interface PoolWindow {
  volumeUsd: number | null;
  buys: number | null;
  sells: number | null;
  buyers: number | null;
  sellers: number | null;
  priceChangePct: number | null;
}

export interface PoolInfo {
  address: string;
  name: string;
  dexId: string | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  priceChange24hPct: number | null;
  txns24h: { buys: number | null; sells: number | null; buyers: number | null; sellers: number | null };
  /** Multi-window activity (h1/h6/h24) for momentum + pressure signals. */
  windows: { h1: PoolWindow; h6: PoolWindow; h24: PoolWindow };
  createdAt: string | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
}

export interface HolderDistribution {
  count: number | null;
  top10Pct: number | null;
  pct11to20: number | null;
  pct21to40: number | null;
  restPct: number | null;
  lastUpdated: string | null;
}

export interface LargestAccount {
  address: string;
  uiAmount: number | null;
  /** Share of total supply in percent, computed from sourced supply. */
  pctOfSupply: number | null;
}

export type AccountKind = "pool-vault" | "program-vault" | "investor" | "unknown";

export interface LabeledAccount extends LargestAccount {
  /** Wallet/program owning this token account (null when not retrieved). */
  owner: string | null;
  kind: AccountKind;
  /** Why the account was labeled this way (cited evidence, in words). */
  labelReason: string;
}

export interface ConcentrationInfo {
  /** Top-10 share across all largest accounts (includes pool vaults). */
  top10AllPct: number | null;
  /** Top-10 share counting investor wallets only (pool/program vaults excluded). */
  top10InvestorPct: number | null;
  /** Largest single investor wallet share. */
  largestInvestorPct: number | null;
  largestInvestorWallet: string | null;
  /** Share of supply held in labeled pool/program vaults among largest accounts. */
  vaultSharePct: number | null;
  labeledAccounts: LabeledAccount[];
  /** True when owner labeling actually ran (false = figures fall back to API distribution). */
  labelingAvailable: boolean;
}

export interface SellabilityInfo {
  status: "sellable" | "no-route" | "simulation-failed" | "unknown";
  sellAmountUi: number | null;
  simulatedSeller: string | null;
  quote: { inAmountRaw: string; outAmountSol: number; routeLabels: string[]; slippageBps: number } | null;
  simulation: { ok: boolean; err: string | null; unitsConsumed: number | null; logTail: string[] } | null;
  impliedPriceUsd: number | null;
  marketPriceUsd: number | null;
  /** Total shortfall of the quote vs market price, percent. */
  shortfallPct: number | null;
  priceImpactPct: number | null;
  /** Shortfall not explained by quoted price impact — an estimate of sell tax/fees. */
  effectiveTaxPct: number | null;
  note: string;
}

export interface PressureInfo {
  /** Trades analyzed (recent indexed trades of the top pool). */
  tradesAnalyzed: number;
  windowFrom: string | null;
  windowTo: string | null;
  buyCount: number;
  sellCount: number;
  buyVolumeUsd: number | null;
  sellVolumeUsd: number | null;
  /** Buy share of analyzed volume, percent. */
  buySharePct: number | null;
  uniqueBuyers: number;
  uniqueSellers: number;
  /** Largest single sell as share of total sell volume, percent. */
  largestSellSharePct: number | null;
}

export interface SniperInfo {
  /** Share of analyzed buy volume from wallets whose first buy fell in the pool's first hour. */
  earlyBuyerVolumeSharePct: number | null;
  earlyBuyerCount: number | null;
  /** Why the early-buyer figure is unavailable, when it is. */
  earlyBuyerGap: string | null;
  fundingClusters: Array<{
    funder: string;
    wallets: string[];
    funderIsDeveloper: boolean;
  }>;
  walletsChecked: number;
  fundingNote: string;
  /**
   * Weak smart-money proxy: for up to 3 first-hour buyer wallets, whether the
   * wallet also holds established tokens (BONK/WIF/JUP). Holding established
   * tokens is not proof of skill or intent — confidence is labeled low.
   */
  earlyBuyerTrackRecord: Array<{
    wallet: string;
    holdsEstablished: string[];
  }> | null;
  earlyBuyerTrackRecordNote: string;
}

export type LpPoolKind = "raydium-v4" | "raydium-cpmm" | "pumpswap" | "pump-fun-curve" | "no-fungible-lp" | "unknown";

export interface LpPoolAnalysis {
  poolAddress: string;
  dexId: string | null;
  /** Program that owns the pool account (read from chain). */
  programId: string | null;
  kind: LpPoolKind;
  lpMint: string | null;
  lpSupplyUi: number | null;
  /** Largest single LP holder share of LP supply (any holder kind). */
  topLpHolderPct: number | null;
  topLpHolder: string | null;
  /** LP share held by burn addresses. */
  burnedPct: number | null;
  /** LP share held by known locker-program PDAs. */
  lockedPct: number | null;
  /** LP share held by other program PDAs (staking/farm programs etc.). */
  programHeldPct: number | null;
  /** Largest wallet (non-program) LP holder share — the scoring input. */
  topFreeLpHolderPct: number | null;
  /** LP share held by the token creator / pool creator wallet. */
  creatorLpPct: number | null;
  creatorAddress: string | null;
  /** pump.fun bonding-curve progress toward graduation, percent. */
  curveProgressPct: number | null;
  curveComplete: boolean | null;
  note: string;
}

export interface LpInfo {
  pools: LpPoolAnalysis[];
  /** Highest-reserve pool that could be analyzed (drives scoring). */
  main: LpPoolAnalysis | null;
  note: string;
}

export interface DiscoveryCandidate {
  tokenAddress: string;
  tokenName: string;
  poolAddress: string;
  dexId: string | null;
  reserveUsd: number | null;
  poolCreatedAt: string | null;
  source: "new" | "trending" | "megafilter";
}

export interface DiscoveryEntry {
  candidate: DiscoveryCandidate;
  tokenName: string | null;
  tokenSymbol: string | null;
  ageHours: number | null;
  liquidityUsd: number | null;
  riskScore: number;
  riskBand: DueDiligenceReport["risk"]["band"];
  momentumScore: number;
  momentumBand: MomentumInfo["band"];
  sellability: SellabilityInfo["status"] | "unknown";
  /** One-line reason: top momentum signal or top red flag. */
  reason: string;
  report: DueDiligenceReport;
}

export interface DiscoveryResult {
  generatedAt: string;
  providerMode: ProviderMode;
  candidatesConsidered: number;
  /** Sellable + risk below threshold, ranked by momentum descending. */
  shortlist: DiscoveryEntry[];
  /** Everything else (high risk / no sell route / analysis failed), shown so nothing is hidden. */
  flagged: DiscoveryEntry[];
  failures: Array<{ tokenAddress: string; reason: string }>;
  sources: SourceRef[];
  dataGaps: DataGap[];
}

export interface MomentumSignal {
  points: number;
  maxPoints: number;
  label: string;
  evidence: string;
}

export interface MomentumInfo {
  score: number;
  band: "dormant" | "mild" | "building" | "strong" | "explosive";
  signals: MomentumSignal[];
  /** Human-readable combined read of momentum vs risk. */
  combinedRead: string;
}

export interface SecurityInfo {
  /** "no" = renounced/none; otherwise the authority address; null = unknown. */
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isHoneypot: string | null;
  gtScore: number | null;
  gtScoreDetails: Record<string, number> | null;
  gtVerified: boolean | null;
  developerAddress: string | null;
  developerHoldingPct: number | null;
  /** Token-2022 extension risks read from Solana RPC. */
  transferFeePct: number | null;
  permanentDelegate: string | null;
  hasTransferHook: boolean | null;
  defaultAccountFrozen: boolean | null;
  tokenProgram: "spl-token" | "token-2022" | null;
}

export interface OhlcvPoint {
  /** Unix seconds. */
  t: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface TradeInfo {
  blockTimestamp: string;
  kind: "buy" | "sell" | string;
  volumeUsd: number | null;
  txHash: string;
  fromAddress: string | null;
}

export interface Comparable {
  name: string;
  symbol: string;
  marketCapUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
}

export interface WalletExposure {
  wallet: string;
  holdsToken: boolean;
  uiBalance: number | null;
  pctOfSupply: number | null;
  valueUsd: number | null;
}

export interface RiskItem {
  points: number;
  label: string;
  evidence: string;
}

export interface DueDiligenceReport {
  generatedAt: string;
  providerMode: ProviderMode;
  network: "solana";
  token: Sourced<TokenIdentity>;
  market: Sourced<MarketFigures> | null;
  pools: Sourced<PoolInfo[]> | null;
  holders: Sourced<HolderDistribution> | null;
  largestAccounts: Sourced<LargestAccount[]> | null;
  security: Sourced<SecurityInfo> | null;
  ohlcv: Sourced<OhlcvPoint[]> | null;
  recentTrades: Sourced<TradeInfo[]> | null;
  comparables: Sourced<Comparable[]> | null;
  socials: Sourced<{ websites: string[]; twitter: string | null; telegram: string | null; discord: string | null; description: string | null }> | null;
  walletExposure: Sourced<WalletExposure> | null;
  concentration: Sourced<ConcentrationInfo> | null;
  sellability: Sourced<SellabilityInfo> | null;
  pressure: Sourced<PressureInfo> | null;
  sniper: Sourced<SniperInfo> | null;
  lp: Sourced<LpInfo> | null;
  momentum: MomentumInfo;
  risk: {
    score: number;
    band: "low" | "moderate" | "elevated" | "high" | "extreme";
    items: RiskItem[];
    redFlags: string[];
    confidence: "high" | "medium" | "low";
  };
  provenFacts: string[];
  unprovenClaims: string[];
  dataGaps: DataGap[];
  sources: SourceRef[];
  /** v2 (P6): completeness/freshness + provisional flag. Always set by runDueDiligence. */
  dataQuality?: DataQualityInfo;
  /** v2 (P2): funding graph + coordination signals from collected data. */
  walletIntel?: Sourced<WalletIntelInfo> | null;
  /** v2 (P3): opt-in liquidity stress test; null/absent when not requested. */
  liquidityStress?: Sourced<LiquidityStressInfo> | null;
}

/** Watch-mode snapshot (v2 fields optional/additive). */
export interface Snapshot {
  at: string;
  score: number;
  band: string;
  momentumScore: number;
  totalReserveUsd: number | null;
  priceUsd: number | null;
  lpSupplyUi: number | null;
  creatorLpPct: number | null;
  topLpHolderPct: number | null;
  curveProgressPct: number | null;
  /** v2 (P5): developer holding share of supply, percent. */
  developerHoldingPct?: number | null;
  holderCount?: number | null;
  top10InvestorPct?: number | null;
  /** Sell share of analyzed trade volume, percent. */
  sellSharePct?: number | null;
  uniqueSellers?: number | null;
}
