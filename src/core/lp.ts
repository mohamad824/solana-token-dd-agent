/**
 * Liquidity-pool (LP) analysis — who can pull the liquidity?
 *
 * For pools whose DEX issues a fungible LP token (Raydium AMM v4, Raydium
 * CPMM, PumpSwap), the pool account is read from Solana RPC and decoded to
 * find the LP mint; then LP supply and the largest LP holders are analyzed:
 * how much LP is burned, how much sits in known locker programs, and how
 * much the token creator still holds unlocked. A creator holding most of
 * the LP can remove liquidity at will — the classic rug move — so this
 * feeds the risk score directly.
 *
 * pump.fun bonding-curve pools have no LP token; curve progress toward
 * graduation is reported instead. Concentrated-liquidity pools (Orca
 * Whirlpool, Raydium CLMM, Meteora DLMM) have no fungible LP token either;
 * that is stated plainly rather than papered over.
 *
 * Pool-state layouts (verified live against mainnet accounts 2026-12-11):
 *  - Raydium AMM v4 (675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8):
 *    coinMint@400, pcMint@432, lpMint@464 (752-byte account).
 *  - Raydium CPMM (CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C):
 *    poolCreator@40, lpMint@136, token0Mint@168, token1Mint@200.
 *  - PumpSwap (pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA):
 *    creator@11, baseMint@43, quoteMint@75, lpMint@107.
 *  - pump.fun curve (6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P):
 *    virtualTokenReserves@8, virtualSolReserves@16, realTokenReserves@24,
 *    realSolReserves@32, tokenTotalSupply@40, complete@48 (u64 LE fields).
 */
import { base58Encode, isOnCurve, SolanaRpc } from "./solana.js";
import type { DataGap, LpInfo, LpPoolAnalysis, PoolInfo, Sourced, SourceRef } from "./types.js";

export const PROGRAM_RAYDIUM_V4 = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
export const PROGRAM_RAYDIUM_CPMM = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";
export const PROGRAM_PUMPSWAP = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
export const PROGRAM_PUMPFUN = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

/** Programs whose PDAs holding LP tokens count as "locked". */
export const LOCKER_PROGRAMS: Record<string, string> = {
  LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn: "Jupiter Lock",
  strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m: "Streamflow",
};

/** Owners that effectively burn LP tokens sent to them. */
export const BURN_OWNERS = new Set(["11111111111111111111111111111111", "1nc1nerator11111111111111111111111111111111"]);

const NO_FUNGIBLE_LP_PROGRAMS: Record<string, string> = {
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Orca Whirlpool (concentrated liquidity — positions are NFTs, no fungible LP token)",
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "Raydium CLMM (concentrated liquidity — positions are NFTs, no fungible LP token)",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "Meteora DLMM (concentrated liquidity — no fungible LP token)",
};

function pubkeyAt(data: Uint8Array, offset: number): string | null {
  if (data.length < offset + 32) return null;
  return base58Encode(data.subarray(offset, offset + 32));
}

function u64At(data: Uint8Array, offset: number): bigint | null {
  if (data.length < offset + 8) return null;
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(data[offset + i]);
  return v;
}

/** Decode a Raydium AMM v4 pool account → LP mint (offset 464). */
export function decodeRaydiumV4LpMint(data: Uint8Array): string | null {
  return pubkeyAt(data, 464);
}

/** Decode a Raydium CPMM pool account → LP mint + pool creator. */
export function decodeCpmm(data: Uint8Array): { lpMint: string | null; creator: string | null } {
  return { lpMint: pubkeyAt(data, 136), creator: pubkeyAt(data, 40) };
}

/** Decode a PumpSwap pool account → LP mint + creator. */
export function decodePumpSwap(data: Uint8Array): { lpMint: string | null; creator: string | null } {
  return { lpMint: pubkeyAt(data, 107), creator: pubkeyAt(data, 11) };
}

export interface PumpCurveState {
  virtualTokenReserves: number;
  virtualSolReserves: number;
  realTokenReserves: number;
  realSolReserves: number;
  complete: boolean;
  /** Graduation progress: share of the curve's real token reserve sold. */
  progressPct: number;
}

/** Initial real token reserve on a fresh pump.fun curve (793.1M tokens × 10^6). */
export const PUMP_CURVE_INITIAL_REAL_TOKENS = 793_100_000_000_000;

export function decodePumpCurve(data: Uint8Array): PumpCurveState | null {
  const vt = u64At(data, 8);
  const vs = u64At(data, 16);
  const rt = u64At(data, 24);
  const rs = u64At(data, 32);
  if (vt === null || vs === null || rt === null || rs === null || data.length < 49) return null;
  const realTok = Number(rt);
  const progressPct = Math.max(0, Math.min(100, (1 - realTok / PUMP_CURVE_INITIAL_REAL_TOKENS) * 100));
  return {
    virtualTokenReserves: Number(vt),
    virtualSolReserves: Number(vs) / 1e9,
    realTokenReserves: realTok,
    realSolReserves: Number(rs) / 1e9,
    complete: data[48] !== 0,
    progressPct,
  };
}

export interface LpHolderRow {
  account: string;
  owner: string | null;
  /** Program owning the owner account itself (locker detection). */
  ownerProgram: string | null;
  pctOfLpSupply: number;
}

export interface LpStats {
  topLpHolderPct: number | null;
  topLpHolder: string | null;
  /** Largest wallet (non-program) holder share — the scoring input. */
  topFreeLpHolderPct: number | null;
  burnedPct: number;
  lockedPct: number;
  programHeldPct: number;
  creatorLpPct: number;
}

const SYSTEM_PROGRAM = "11111111111111111111111111111111";

/**
 * Classify LP holders (per owner wallet, aggregated) into burned / creator /
 * locked / program-held / free and compute the headline shares. Precedence:
 * burn > creator > locker > other program. Program-held LP (staking/farm
 * PDAs) is disclosed but cannot be pulled by a wallet at will, so scoring
 * uses the top free holder. Pure function — unit-tested.
 */
export function computeLpStats(rows: LpHolderRow[], creatorAddress: string | null): LpStats {
  const byOwner = new Map<string, { pct: number; ownerProgram: string | null }>();
  for (const r of rows) {
    if (!r.owner) continue;
    const prev = byOwner.get(r.owner);
    byOwner.set(r.owner, { pct: (prev?.pct ?? 0) + r.pctOfLpSupply, ownerProgram: prev?.ownerProgram ?? r.ownerProgram });
  }
  let burned = 0;
  let locked = 0;
  let programHeld = 0;
  let creator = 0;
  let top: { owner: string; pct: number } | null = null;
  let topFree: number | null = null;
  for (const [owner, v] of byOwner) {
    const isCreator = !!creatorAddress && owner === creatorAddress;
    let bucket: "burned" | "creator" | "locked" | "program" | "free" = "free";
    if (BURN_OWNERS.has(owner)) bucket = "burned";
    else if (isCreator) bucket = "creator";
    else if (v.ownerProgram && LOCKER_PROGRAMS[v.ownerProgram]) bucket = "locked";
    else if (v.ownerProgram && v.ownerProgram !== SYSTEM_PROGRAM) bucket = "program";
    if (bucket === "burned") burned += v.pct;
    else if (bucket === "locked") locked += v.pct;
    else if (bucket === "program") programHeld += v.pct;
    if (isCreator) creator += v.pct;
    if (!top || v.pct > top.pct) top = { owner, pct: v.pct };
    if (bucket === "free" || bucket === "creator") topFree = Math.max(topFree ?? 0, v.pct);
  }
  return {
    topLpHolderPct: top?.pct ?? null,
    topLpHolder: top?.owner ?? null,
    topFreeLpHolderPct: topFree,
    burnedPct: burned,
    lockedPct: locked,
    programHeldPct: programHeld,
    creatorLpPct: creator,
  };
}

function errReason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Analyze LP structure for the token's top pools (by reserve). At most two
 * pools are deep-analyzed to bound RPC cost; the highest-reserve analyzable
 * pool becomes `main` and drives scoring.
 */
export async function analyzeLp(
  rpc: SolanaRpc,
  pools: PoolInfo[],
  developerAddress: string | null,
  collect: (s: SourceRef) => void,
  gaps: DataGap[],
): Promise<Sourced<LpInfo> | null> {
  if (pools.length === 0) return null;
  const analyses: LpPoolAnalysis[] = [];
  let lastSource: SourceRef | null = null;

  for (const pool of pools.slice(0, 2)) {
    const base: LpPoolAnalysis = {
      poolAddress: pool.address,
      dexId: pool.dexId,
      programId: null,
      kind: "unknown",
      lpMint: null,
      lpSupplyUi: null,
      topLpHolderPct: null,
      topLpHolder: null,
      burnedPct: null,
      lockedPct: null,
      programHeldPct: null,
      topFreeLpHolderPct: null,
      creatorLpPct: null,
      creatorAddress: null,
      curveProgressPct: null,
      curveComplete: null,
      note: "",
    };
    let account: Sourced<{ owner: string | null; data: Uint8Array }>;
    try {
      account = await rpc.getAccountData(pool.address);
      collect(account.source);
      lastSource = account.source;
    } catch (err) {
      gaps.push({ section: `LP analysis (pool ${pool.address})`, reason: errReason(err) });
      analyses.push({ ...base, note: "pool account could not be read" });
      continue;
    }
    const programId = account.value.owner;
    base.programId = programId;
    const data = account.value.data;

    if (programId === PROGRAM_PUMPFUN) {
      const curve = decodePumpCurve(data);
      base.kind = "pump-fun-curve";
      if (curve) {
        base.curveProgressPct = curve.progressPct;
        base.curveComplete = curve.complete;
        base.note = curve.complete
          ? "bonding curve complete — token graduated (liquidity migrated to PumpSwap)"
          : `bonding curve at ${curve.progressPct.toFixed(1)}% of graduation (${curve.realSolReserves.toFixed(2)} SOL raised on-curve); no LP token exists yet — liquidity cannot be pulled by an LP holder, but the curve can still be dumped into`;
      } else {
        base.note = "pump.fun pool account could not be decoded as a bonding curve";
      }
      analyses.push(base);
      continue;
    }

    let lpMint: string | null = null;
    let poolCreator: string | null = null;
    if (programId === PROGRAM_RAYDIUM_V4) {
      base.kind = "raydium-v4";
      lpMint = decodeRaydiumV4LpMint(data);
    } else if (programId === PROGRAM_RAYDIUM_CPMM) {
      base.kind = "raydium-cpmm";
      ({ lpMint, creator: poolCreator } = decodeCpmm(data));
    } else if (programId === PROGRAM_PUMPSWAP) {
      base.kind = "pumpswap";
      ({ lpMint, creator: poolCreator } = decodePumpSwap(data));
    } else if (programId && NO_FUNGIBLE_LP_PROGRAMS[programId]) {
      base.kind = "no-fungible-lp";
      base.note = NO_FUNGIBLE_LP_PROGRAMS[programId] + "; LP-holder analysis does not apply (liquidity withdrawal is per-position)";
      analyses.push(base);
      continue;
    } else {
      base.note = `pool program ${programId ?? "unknown"} is not a DEX layout this agent decodes yet — LP structure not analyzed`;
      analyses.push(base);
      continue;
    }

    if (!lpMint) {
      base.note = "LP mint could not be decoded from the pool account";
      analyses.push(base);
      continue;
    }
    base.lpMint = lpMint;
    const creator = poolCreator ?? developerAddress;
    base.creatorAddress = creator;

    try {
      const mintInfo = await rpc.getMintInfo(lpMint, "rpcLpMint");
      collect(mintInfo.source);
      lastSource = mintInfo.source;
      base.lpSupplyUi = mintInfo.value.supplyUi;
      const supplyUi = mintInfo.value.supplyUi;
      const decimals = mintInfo.value.decimals;

      let largest: Sourced<Array<{ address: string; uiAmount: number | null; pctOfSupply: number | null }>> | null = null;
      let viaGpa = false;
      try {
        largest = await rpc.getLargestAccounts(lpMint, supplyUi, "rpcLpLargest");
      } catch {
        const gpa = await rpc.getLargestAccountsViaGpa(lpMint, supplyUi, decimals, "rpcLpLargestGpa");
        collect(gpa.source);
        largest = { value: gpa.value.accounts, source: gpa.source };
        viaGpa = true;
      }
      collect(largest.source);
      lastSource = largest.source;

      const owners = await rpc.getAccountOwners(
        largest.value.map((a) => a.address),
        "rpcLpOwners",
      );
      collect(owners.source);
      const ownerAddrs = [...new Set(owners.value.map((o) => o.owner).filter((o): o is string => Boolean(o)))];
      const programs = ownerAddrs.length
        ? await rpc.getAccountProgramOwners(ownerAddrs, "rpcLpOwnerPrograms")
        : null;
      if (programs) collect(programs.source);
      const programByOwner = new Map((programs?.value ?? []).map((p) => [p.address, p.programOwner]));
      const ownerByAccount = new Map(owners.value.map((o) => [o.address, o.owner]));

      const rows: LpHolderRow[] = largest.value.map((a) => {
        const owner = ownerByAccount.get(a.address) ?? null;
        return {
          account: a.address,
          owner,
          ownerProgram: owner ? (programByOwner.get(owner) ?? null) : null,
          pctOfLpSupply: a.pctOfSupply ?? 0,
        };
      });
      const stats = computeLpStats(rows, creator);
      base.topLpHolderPct = stats.topLpHolderPct;
      base.topLpHolder = stats.topLpHolder;
      base.topFreeLpHolderPct = stats.topFreeLpHolderPct;
      base.burnedPct = stats.burnedPct;
      base.lockedPct = stats.lockedPct;
      base.programHeldPct = stats.programHeldPct;
      base.creatorLpPct = stats.creatorLpPct;

      // Creator may hold LP outside the largest-accounts window; verify directly.
      if (creator && stats.creatorLpPct === 0) {
        try {
          const exposure = await rpc.getWalletExposure(creator, lpMint, supplyUi, null, "rpcCreatorLp");
          collect(exposure.source);
          if (exposure.value.pctOfSupply !== null) base.creatorLpPct = exposure.value.pctOfSupply;
        } catch (err) {
          gaps.push({ section: "Creator LP balance check", reason: errReason(err) });
        }
      }

      const lockerNames = [
        ...new Set(rows.map((r) => (r.ownerProgram ? LOCKER_PROGRAMS[r.ownerProgram] : undefined)).filter(Boolean)),
      ];
      base.note =
        `LP mint ${lpMint}; holders classified from the ${rows.length} largest LP accounts${viaGpa ? " (via getProgramAccounts fallback — getTokenLargestAccounts is throttled on public RPCs)" : ""}` +
        (lockerNames.length ? `; locker program(s) detected: ${lockerNames.join(", ")}` : "; no known locker-program holdings among the largest LP accounts") +
        (creator
          ? `; creator = ${creator}${poolCreator ? " (pool creator from pool state)" : " (token developer address)"}`
          : "; creator wallet unknown, so creator LP share could not be attributed");
      analyses.push(base);
    } catch (err) {
      gaps.push({ section: `LP holder analysis (pool ${pool.address})`, reason: errReason(err) });
      base.note = "LP mint decoded, but LP supply/holder reads failed";
      analyses.push(base);
    }
  }

  const main =
    analyses.find((a) => a.lpMint && a.lpSupplyUi !== null) ?? analyses.find((a) => a.kind === "pump-fun-curve") ?? analyses[0] ?? null;
  const info: LpInfo = {
    pools: analyses,
    main,
    note:
      "LP analysis covers the top pool(s) by reserve. Burned = LP held by burn addresses; locked = LP held by known locker-program PDAs (Jupiter Lock, Streamflow); other program-held LP is counted in the top-holder figure but not as locked.",
  };
  return lastSource ? { value: info, source: lastSource } : null;
}
