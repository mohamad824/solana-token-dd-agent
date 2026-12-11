/**
 * Shared types for the Solana token due-diligence agent.
 *
 * Core design rule: every figure that reaches a memo is wrapped in a
 * `Sourced<T>` — the value, where it came from, and when it was retrieved.
 * Nothing is printed without provenance, and missing data is represented
 * explicitly (`null` + a `DataGap`) instead of being invented.
 */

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
}
