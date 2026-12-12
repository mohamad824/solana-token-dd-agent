/**
 * Market-data provider.
 *
 * Primary: the CoinGecko API onchain endpoints (https://docs.coingecko.com).
 * When no COINGECKO_API_KEY is configured, the same queries run against the
 * GeckoTerminal public API — CoinGecko's onchain data service, whose data
 * powers the CoinGecko /onchain endpoints — and every figure is labeled with
 * that provenance so a judge can always tell which surface answered.
 *
 * Endpoint mapping (CoinGecko <-> GeckoTerminal mirror):
 *   /onchain/networks/solana/tokens/{a}            <-> /networks/solana/tokens/{a}
 *   /onchain/networks/solana/tokens/{a}/info       <-> /networks/solana/tokens/{a}/info
 *   /onchain/networks/solana/tokens/{a}/pools      <-> /networks/solana/tokens/{a}/pools
 *   /onchain/networks/solana/tokens/{a}/ohlcv/day  <-> /networks/solana/pools/{topPool}/ohlcv/day
 *   /onchain/networks/solana/tokens/{a}/trades     <-> /networks/solana/pools/{topPool}/trades
 *   /onchain/search/pools?query=                   <-> /search/pools?query=
 * Category comparables use the classic CoinGecko API (/coins/{id}, /coins/markets)
 * and therefore require a key; without one they are reported as a data gap.
 */
import type {
  Comparable,
  DiscoveryCandidate,
  HolderDistribution,
  MarketFigures,
  OhlcvPoint,
  PoolInfo,
  ProviderMode,
  SecurityInfo,
  Sourced,
  SourceRef,
  TokenIdentity,
  TradeInfo,
} from "./types.js";

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly endpoint: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

interface Envelope<T> {
  data: T;
  included?: Array<{ id: string; type: string; attributes?: Record<string, unknown> }>;
}

type Attrs = Record<string, unknown>;

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

export interface ProviderConfig {
  apiKey?: string;
  plan?: "demo" | "pro";
  /** Fixture map for sample mode: endpoint-key -> parsed JSON body. */
  sampleFixtures?: Map<string, unknown>;
}

export class MarketDataProvider {
  readonly mode: ProviderMode;
  readonly plan: "demo" | "pro" | null;
  private readonly base: string;
  private readonly headers: Record<string, string>;
  private readonly providerLabel: string;
  private readonly fixtures: Map<string, unknown> | null;
  private sourceCounter = 0;

  constructor(config: ProviderConfig = {}) {
    if (config.sampleFixtures) {
      this.mode = "sample";
      this.plan = null;
      this.base = "";
      this.headers = {};
      this.providerLabel = "Bundled sample fixture (recorded API response)";
      this.fixtures = config.sampleFixtures;
    } else if (config.apiKey) {
      const plan = config.plan ?? "demo";
      this.mode = "coingecko";
      this.plan = plan;
      this.base = plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
      this.headers = plan === "pro" ? { "x-cg-pro-api-key": config.apiKey } : { "x-cg-demo-api-key": config.apiKey };
      this.providerLabel = `CoinGecko API (${plan})`;
      this.fixtures = null;
    } else {
      this.mode = "geckoterminal-mirror";
      this.plan = null;
      this.base = "https://api.geckoterminal.com/api/v2";
      this.headers = {};
      this.providerLabel = "GeckoTerminal public API (CoinGecko onchain mirror, keyless)";
      this.fixtures = null;
    }
  }

  private nextSource(endpoint: string): SourceRef {
    this.sourceCounter += 1;
    return {
      id: `S${this.sourceCounter}`,
      provider: this.providerLabel,
      endpoint,
      retrievedAt: new Date().toISOString(),
      ...(this.mode === "sample" ? { sample: true } : {}),
    };
  }

  /** Path prefix differs between CoinGecko (/onchain/...) and the mirror. */
  private path(cgPath: string, mirrorPath: string): string {
    return this.mode === "geckoterminal-mirror" ? mirrorPath : cgPath;
  }

  private async get<T>(cgPath: string, mirrorPath: string, fixtureKey: string): Promise<Sourced<T>> {
    const endpoint = this.path(cgPath, mirrorPath);
    // Sample fixtures were recorded from the mirror endpoints; label them as such.
    const source = this.nextSource(this.fixtures ? `GET ${mirrorPath} (recorded)` : `GET ${endpoint}`);
    if (this.fixtures) {
      const body = this.fixtures.get(fixtureKey);
      if (body === undefined) throw new ProviderError(`No sample fixture for ${fixtureKey}`, null, endpoint);
      return { value: body as T, source };
    }
    let res: Response;
    try {
      res = await fetch(`${this.base}${endpoint}`, {
        headers: { accept: "application/json", ...this.headers },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429) {
        // One polite retry after a short backoff; a second 429 surfaces as a data gap.
        await new Promise((r) => setTimeout(r, 3_000));
        res = await fetch(`${this.base}${endpoint}`, {
          headers: { accept: "application/json", ...this.headers },
          signal: AbortSignal.timeout(20_000),
        });
      }
    } catch (err) {
      throw new ProviderError(`Network error calling ${endpoint}: ${(err as Error).message}`, null, endpoint);
    }
    if (!res.ok) {
      const hint =
        res.status === 429
          ? "rate limited — wait a minute or use your own API key"
          : res.status === 404
            ? "not found — the token may have no indexed pools yet"
            : res.status === 401
              ? "unauthorized — check COINGECKO_API_KEY / COINGECKO_API_PLAN"
              : `HTTP ${res.status}`;
      throw new ProviderError(`${endpoint} failed: ${hint}`, res.status, endpoint);
    }
    return { value: (await res.json()) as T, source };
  }

  async getToken(address: string): Promise<Sourced<{ identity: TokenIdentity; market: MarketFigures }>> {
    const { value, source } = await this.get<Envelope<{ attributes: Attrs }>>(
      `/onchain/networks/solana/tokens/${address}`,
      `/networks/solana/tokens/${address}`,
      "token",
    );
    const a = value.data.attributes;
    return {
      source,
      value: {
        identity: {
          address,
          name: str(a.name),
          symbol: str(a.symbol),
          decimals: num(a.decimals),
          imageUrl: str(a.image_url),
          coingeckoCoinId: str(a.coingecko_coin_id),
        },
        market: {
          priceUsd: num(a.price_usd),
          fdvUsd: num(a.fdv_usd),
          marketCapUsd: num(a.market_cap_usd),
          totalReserveUsd: num(a.total_reserve_in_usd),
          volume24hUsd: num((a.volume_usd as Attrs | undefined)?.h24),
          totalSupply: num(a.normalized_total_supply) ?? num(a.total_supply),
        },
      },
    };
  }

  async getTokenInfo(
    address: string,
  ): Promise<
    Sourced<{
      holders: HolderDistribution;
      security: Pick<
        SecurityInfo,
        "mintAuthority" | "freezeAuthority" | "isHoneypot" | "gtScore" | "gtScoreDetails" | "gtVerified" | "developerAddress" | "developerHoldingPct"
      >;
      socials: { websites: string[]; twitter: string | null; telegram: string | null; discord: string | null; description: string | null };
      categories: string[];
    }>
  > {
    const { value, source } = await this.get<Envelope<{ attributes: Attrs }>>(
      `/onchain/networks/solana/tokens/${address}/info`,
      `/networks/solana/tokens/${address}/info`,
      "tokenInfo",
    );
    const a = value.data.attributes;
    const holders = (a.holders ?? {}) as Attrs;
    const dist = (holders.distribution_percentage ?? {}) as Attrs;
    const websites = Array.isArray(a.websites) ? (a.websites as unknown[]).filter((w): w is string => typeof w === "string") : [];
    return {
      source,
      value: {
        holders: {
          count: num(holders.count),
          top10Pct: num(dist.top_10),
          pct11to20: num(dist["11_20"]),
          pct21to40: num(dist["21_40"]),
          restPct: num(dist.rest),
          lastUpdated: str(holders.last_updated),
        },
        security: {
          mintAuthority: str(a.mint_authority),
          freezeAuthority: str(a.freeze_authority),
          isHoneypot: str(a.is_honeypot),
          gtScore: num(a.gt_score),
          gtScoreDetails:
            a.gt_score_details && typeof a.gt_score_details === "object"
              ? Object.fromEntries(
                  Object.entries(a.gt_score_details as Attrs).map(([k, v]) => [k, num(v) ?? 0]),
                )
              : null,
          gtVerified: typeof a.gt_verified === "boolean" ? a.gt_verified : null,
          developerAddress: str(a.developer_address),
          developerHoldingPct: num(a.developer_holding_percentage),
        },
        socials: {
          websites,
          twitter: str(a.twitter_handle),
          telegram: str(a.telegram_handle),
          discord: str(a.discord_url),
          description: str(a.description),
        },
        categories: Array.isArray(a.categories) ? (a.categories as unknown[]).filter((c): c is string => typeof c === "string") : [],
      },
    };
  }

  async getTokenPools(address: string): Promise<Sourced<PoolInfo[]>> {
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs; relationships?: Record<string, { data?: { id?: string } }> }>>>(
      `/onchain/networks/solana/tokens/${address}/pools?page=1`,
      `/networks/solana/tokens/${address}/pools?page=1`,
      "pools",
    );
    const pools = value.data.map((p) => {
      const a = p.attributes;
      const txnsAll = (a.transactions ?? {}) as Attrs;
      const volAll = (a.volume_usd ?? {}) as Attrs;
      const pcAll = (a.price_change_percentage ?? {}) as Attrs;
      const rel = p.relationships ?? {};
      const stripNet = (id?: string) => (id ? id.replace(/^solana_/, "") : null);
      const win = (k: "h1" | "h6" | "h24") => {
        const t = (txnsAll[k] ?? {}) as Attrs;
        return {
          volumeUsd: num(volAll[k]),
          buys: num(t.buys),
          sells: num(t.sells),
          buyers: num(t.buyers),
          sellers: num(t.sellers),
          priceChangePct: num(pcAll[k]),
        };
      };
      const h24 = win("h24");
      return {
        address: str(a.address) ?? "",
        name: str(a.name) ?? "",
        dexId: rel.dex?.data?.id ?? null,
        reserveUsd: num(a.reserve_in_usd),
        volume24hUsd: h24.volumeUsd,
        fdvUsd: num(a.fdv_usd),
        marketCapUsd: num(a.market_cap_usd),
        priceChange24hPct: h24.priceChangePct,
        txns24h: { buys: h24.buys, sells: h24.sells, buyers: h24.buyers, sellers: h24.sellers },
        windows: { h1: win("h1"), h6: win("h6"), h24 },
        createdAt: str(a.pool_created_at),
        baseTokenAddress: stripNet(rel.base_token?.data?.id),
        quoteTokenAddress: stripNet(rel.quote_token?.data?.id),
      } satisfies PoolInfo;
    });
    pools.sort((x, y) => (y.reserveUsd ?? 0) - (x.reserveUsd ?? 0));
    return { value: pools, source };
  }

  async getOhlcv(address: string, topPoolAddress: string | null): Promise<Sourced<OhlcvPoint[]>> {
    const { value, source } = await this.get<Envelope<{ attributes: { ohlcv_list?: unknown[] } }>>(
      `/onchain/networks/solana/tokens/${address}/ohlcv/day?limit=30`,
      `/networks/solana/pools/${topPoolAddress ?? ""}/ohlcv/day?limit=30`,
      "ohlcv",
    );
    const list = value.data.attributes.ohlcv_list ?? [];
    const points: OhlcvPoint[] = [];
    for (const row of list) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const [t, o, h, l, c, v] = row as number[];
      points.push({ t, open: o, high: h, low: l, close: c, volumeUsd: v });
    }
    points.sort((a, b) => a.t - b.t);
    return { value: points, source };
  }

  async getRecentTrades(address: string, topPoolAddress: string | null): Promise<Sourced<TradeInfo[]>> {
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs }>>>(
      `/onchain/networks/solana/tokens/${address}/trades`,
      `/networks/solana/pools/${topPoolAddress ?? ""}/trades`,
      "trades",
    );
    const trades = value.data.slice(0, 50).map((t) => {
      const a = t.attributes;
      const fromAmt = num(a.from_token_amount);
      const fromPrice = num(a.price_from_in_usd);
      return {
        blockTimestamp: str(a.block_timestamp) ?? "",
        kind: str(a.kind) ?? "unknown",
        volumeUsd: fromAmt !== null && fromPrice !== null ? fromAmt * fromPrice : num(a.volume_in_usd),
        txHash: str(a.tx_hash) ?? "",
        fromAddress: str(a.tx_from_address),
      } satisfies TradeInfo;
    });
    return { value: trades, source };
  }

  /**
   * Top holders from the CoinGecko API (key mode). The keyless mirror does not
   * expose this endpoint; the Solana RPC largest-accounts read is the fallback.
   */
  async getTopHolders(address: string, supplyUi: number | null): Promise<Sourced<import("./types.js").LargestAccount[]>> {
    if (this.mode !== "coingecko") {
      throw new ProviderError("top_holders requires a CoinGecko API key", null, "GET /onchain/networks/solana/tokens/{address}/top_holders");
    }
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs }>>>(
      `/onchain/networks/solana/tokens/${address}/top_holders`,
      "",
      "topHolders",
    );
    return {
      source,
      value: value.data.map((h) => {
        const a = h.attributes;
        const ui = num(a.amount) ?? num(a.ui_amount) ?? num(a.balance);
        return {
          address: str(a.address) ?? str(a.owner) ?? "",
          uiAmount: ui,
          pctOfSupply: num(a.percentage) ?? (ui !== null && supplyUi ? (ui / supplyUi) * 100 : null),
        };
      }),
    };
  }

  /** Resolve a ticker/name query to candidate token addresses via pool search. */
  async searchToken(query: string): Promise<Sourced<Array<{ address: string; name: string; reserveUsd: number | null }>>> {
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs; relationships?: Record<string, { data?: { id?: string } }> }>>>(
      `/onchain/search/pools?query=${encodeURIComponent(query)}`,
      `/search/pools?query=${encodeURIComponent(query)}`,
      "search",
    );
    const seen = new Map<string, { address: string; name: string; reserveUsd: number | null }>();
    for (const p of value.data) {
      const baseId = p.relationships?.base_token?.data?.id;
      if (!baseId) continue;
      const address = baseId.replace(/^solana_/, "");
      const reserveUsd = num(p.attributes.reserve_in_usd);
      const prev = seen.get(address);
      if (!prev || (reserveUsd ?? 0) > (prev.reserveUsd ?? 0)) {
        seen.set(address, { address, name: str(p.attributes.name) ?? "", reserveUsd });
      }
    }
    return { value: [...seen.values()].sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0)), source };
  }

  private solPriceCache: { value: number | null; source: SourceRef; at: number } | null = null;

  /** SOL/USD price (wrapped SOL token price) — used to value Jupiter sell quotes. Cached 60s (discovery runs analyze many tokens). */
  async getSolPriceUsd(): Promise<Sourced<number | null>> {
    if (this.solPriceCache && Date.now() - this.solPriceCache.at < 60_000 && this.mode !== "sample") {
      return { value: this.solPriceCache.value, source: this.solPriceCache.source };
    }
    const WSOL = "So11111111111111111111111111111111111111112";
    const { value, source } = await this.get<Envelope<{ attributes: Attrs }>>(
      `/onchain/networks/solana/tokens/${WSOL}`,
      `/networks/solana/tokens/${WSOL}`,
      "solToken",
    );
    const price = num(value.data.attributes.price_usd);
    this.solPriceCache = { value: price, source, at: Date.now() };
    return { value: price, source };
  }

  /** Quote-side mints that are never the discovery candidate themselves. */
  private static readonly QUOTE_MINTS = new Set([
    "So11111111111111111111111111111111111111112", // WSOL
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  ]);

  private parseDiscoveryPools(
    value: Envelope<Array<{ attributes: Attrs; relationships?: Record<string, { data?: { id?: string } }> }>>,
    source: "new" | "trending" | "megafilter",
  ): DiscoveryCandidate[] {
    const stripNet = (id?: string) => (id ? id.replace(/^solana_/, "") : null);
    const out: DiscoveryCandidate[] = [];
    for (const p of value.data) {
      const rel = p.relationships ?? {};
      const base = stripNet(rel.base_token?.data?.id);
      const quote = stripNet(rel.quote_token?.data?.id);
      const tokenAddress = base && !MarketDataProvider.QUOTE_MINTS.has(base) ? base : quote;
      if (!tokenAddress) continue;
      out.push({
        tokenAddress,
        tokenName: str(p.attributes.name) ?? "",
        poolAddress: str(p.attributes.address) ?? "",
        dexId: rel.dex?.data?.id ?? null,
        reserveUsd: num(p.attributes.reserve_in_usd),
        poolCreatedAt: str(p.attributes.pool_created_at),
        source,
      });
    }
    return out;
  }

  /** Newly created Solana pools (discovery feed). */
  async getNewPools(): Promise<Sourced<DiscoveryCandidate[]>> {
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs; relationships?: Record<string, { data?: { id?: string } }> }>>>(
      `/onchain/networks/solana/new_pools?page=1`,
      `/networks/solana/new_pools?page=1`,
      "newPools",
    );
    return { value: this.parseDiscoveryPools(value, "new"), source };
  }

  /** Trending Solana pools (discovery feed). */
  async getTrendingPools(): Promise<Sourced<DiscoveryCandidate[]>> {
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs; relationships?: Record<string, { data?: { id?: string } }> }>>>(
      `/onchain/networks/solana/trending_pools?page=1`,
      `/networks/solana/trending_pools?page=1`,
      "trendingPools",
    );
    return { value: this.parseDiscoveryPools(value, "trending"), source };
  }

  /**
   * Analyst+ megafilter discovery feed: Solana pools screened server-side
   * by reserve/volume (docs.coingecko.com/reference/pools-megafilter).
   * Only available with a pro-plan key (the hackathon Analyst key);
   * callers must treat absence as a labeled gap, never a fabricated feed.
   */
  async getMegafilterPools(minReserveUsd: number): Promise<Sourced<DiscoveryCandidate[]>> {
    if (this.mode !== "coingecko" || this.plan !== "pro") {
      throw new ProviderError("megafilter requires an Analyst+ (pro-plan) CoinGecko key", null, "GET /onchain/pools/megafilter");
    }
    const qs = new URLSearchParams({
      networks: "solana",
      include: "base_token,quote_token,dex",
      sort: "h6_trending",
      reserve_in_usd_min: String(Math.max(0, Math.floor(minReserveUsd))),
      h24_volume_usd_min: "1000",
      page: "1",
    });
    const { value, source } = await this.get<Envelope<Array<{ attributes: Attrs; relationships?: Record<string, { data?: { id?: string } }> }>>>(
      `/onchain/pools/megafilter?${qs.toString()}`,
      "",
      "megafilterPools",
    );
    return { value: this.parseDiscoveryPools(value, "megafilter"), source };
  }

  /**
   * Category comparables via the classic CoinGecko API: resolve the coin's
   * categories, then list the largest coins in the first category.
   * Requires a CoinGecko API key.
   */
  async getComparables(coingeckoCoinId: string): Promise<Sourced<Comparable[]>> {
    if (this.mode !== "coingecko") {
      throw new ProviderError("requires a CoinGecko API key (classic /coins endpoints)", null, "GET /coins/{id}");
    }
    const coin = await this.get<{ categories?: string[] }>(`/coins/${coingeckoCoinId}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, "", "coin");
    const categoryName = coin.value.categories?.[0];
    if (!categoryName) return { value: [], source: coin.source };
    const list = await this.get<Array<{ category_id: string; name: string }>>(`/coins/categories/list`, "", "categoriesList");
    const cat = list.value.find((c) => c.name.toLowerCase() === categoryName.toLowerCase());
    if (!cat) return { value: [], source: list.source };
    const markets = await this.get<Array<Attrs>>(
      `/coins/markets?vs_currency=usd&category=${encodeURIComponent(cat.category_id)}&order=market_cap_desc&per_page=10&page=1`,
      "",
      "markets",
    );
    return {
      source: markets.source,
      value: markets.value
        .filter((m) => str(m.id) !== coingeckoCoinId)
        .slice(0, 5)
        .map((m) => ({
          name: str(m.name) ?? "",
          symbol: str(m.symbol) ?? "",
          marketCapUsd: num(m.market_cap),
          priceUsd: num(m.current_price),
          priceChange24hPct: num(m.price_change_percentage_24h),
        })),
    };
  }
}

export function providerFromEnv(sampleFixtures?: Map<string, unknown>): MarketDataProvider {
  if (sampleFixtures) return new MarketDataProvider({ sampleFixtures });
  const apiKey = process.env.COINGECKO_API_KEY?.trim() || undefined;
  const plan = process.env.COINGECKO_API_PLAN === "pro" ? "pro" : "demo";
  return new MarketDataProvider({ apiKey, plan });
}
