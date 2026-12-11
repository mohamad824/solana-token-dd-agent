/**
 * Solana mainnet read-only RPC client with a multi-endpoint fallback chain.
 *
 * Used for the checks market-data APIs cannot prove on their own:
 *  - mint / freeze authority read directly from the mint account
 *  - Token-2022 extension risks (transfer fees, permanent delegate,
 *    transfer hooks, frozen-by-default accounts)
 *  - largest token accounts (cross-check of holder concentration) plus
 *    owner labeling so pool vaults are not mistaken for investor wallets
 *  - wallet exposure (does a given public wallet hold this token?)
 *  - funding-cluster lookups (earliest inbound funder of a wallet)
 *  - transaction simulation for the sellability check (never sent)
 *
 * Everything here is a read or a simulation. No signing, no transactions.
 *
 * Endpoint chain: SOLANA_RPC_URL (when set) first, then public endpoints.
 * Calls rotate to the next endpoint on 429 / 5xx / network failure with
 * backoff, so a throttled public endpoint degrades gracefully instead of
 * failing the whole section.
 */
import type { LargestAccount, Sourced, SourceRef, WalletExposure } from "./types.js";

export class RpcError extends Error {
  constructor(
    message: string,
    readonly method: string,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

export interface MintInfo {
  decimals: number | null;
  supplyRaw: string | null;
  supplyUi: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  tokenProgram: "spl-token" | "token-2022" | null;
  transferFeePct: number | null;
  permanentDelegate: string | null;
  hasTransferHook: boolean | null;
  defaultAccountFrozen: boolean | null;
}

export interface AccountOwnerInfo {
  /** Token account address. */
  address: string;
  /** Wallet/program that owns the token account (parsed info.owner). */
  owner: string | null;
  /** Program that owns the account itself (token program id). */
  programOwner: string | null;
}

export interface SignatureInfo {
  signature: string;
  blockTime: number | null;
  err: unknown;
}

export interface SimulationResult {
  /** null when the simulation succeeded. */
  err: string | null;
  logs: string[];
  unitsConsumed: number | null;
}

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const DEFAULT_RPC_ENDPOINTS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
  "https://solana.api.onfinality.io/public",
];

export function rpcEndpointChain(explicitUrl?: string): string[] {
  const chain: string[] = [];
  const push = (u?: string) => {
    if (u && !chain.includes(u)) chain.push(u);
  };
  push(explicitUrl ?? process.env.SOLANA_RPC_URL);
  for (const u of DEFAULT_RPC_ENDPOINTS) push(u);
  return chain;
}

/* ------------------------------------------------------------------ */
/* ed25519 on-curve check (PDA detection).                             */
/* A token account whose owner is off-curve is owned by a program      */
/* (pool vault / custodian PDA), not by a normal investor wallet.      */
/* ------------------------------------------------------------------ */

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Decode(s: string): Uint8Array | null {
  if (s.length === 0) return null;
  const bytes: number[] = [0];
  for (const ch of s) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    let carry = idx;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  // Leading '1's encode leading zero bytes.
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  if (bytes.length === 1 && bytes[0] === 0) return new Uint8Array(zeros); // all-'1' string = zero bytes
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

/** Encode bytes as base58 (for pubkeys decoded from account data). */
export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  if (zeros === bytes.length) return "1".repeat(bytes.length);
  const digits: number[] = [0];
  for (const b of bytes) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

const ED_P = (1n << 255n) - 19n;
const ED_D = (() => {
  // d = -121665 / 121666 (mod p)
  const inv = modPow(121666n, ED_P - 2n, ED_P);
  return (ED_P - ((121665n * inv) % ED_P)) % ED_P;
})();

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

/** True when the 32-byte value decompresses to a valid ed25519 point. */
export function isOnCurve(pubkey: string): boolean {
  const bytes = base58Decode(pubkey);
  if (!bytes || bytes.length !== 32) return false;
  // y-coordinate: little-endian with the sign bit of x in the top bit.
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    const b = i === 31 ? bytes[i] & 0x7f : bytes[i];
    y = (y << 8n) | BigInt(b);
  }
  if (y >= ED_P) return false;
  // x^2 = (y^2 - 1) / (d*y^2 + 1); a point exists iff x^2 is a quadratic residue.
  const y2 = (y * y) % ED_P;
  const num = (y2 + ED_P - 1n) % ED_P;
  const den = (ED_D * y2 + 1n) % ED_P;
  if (den === 0n) return false;
  const x2 = (num * modPow(den, ED_P - 2n, ED_P)) % ED_P;
  if (x2 === 0n) return true;
  // Legendre symbol: x2^((p-1)/2) == 1  <=>  residue exists.
  return modPow(x2, (ED_P - 1n) / 2n, ED_P) === 1n;
}

/* ------------------------------------------------------------------ */

type FetchFn = typeof fetch;

export class SolanaRpc {
  private sourceCounter = 100; // keep RPC citations visually distinct (S101+)
  private readonly sampleBodies: Map<string, unknown> | null;
  private readonly endpoints: string[];
  private readonly fetchFn: FetchFn;
  /** Index of the last endpoint that answered; tried first on the next call. */
  private stickyIndex = 0;

  constructor(url?: string, sampleBodies?: Map<string, unknown>, fetchFn?: FetchFn) {
    this.sampleBodies = sampleBodies ?? null;
    this.endpoints = rpcEndpointChain(url);
    this.fetchFn = fetchFn ?? fetch;
  }

  /** Endpoint URLs in the order they will be tried (for tests/diagnostics). */
  endpointChain(): string[] {
    return [...this.endpoints];
  }

  private nextSource(method: string, endpointHost?: string): SourceRef {
    this.sourceCounter += 1;
    return {
      id: `S${this.sourceCounter}`,
      provider: this.sampleBodies ? "Bundled sample fixture (recorded RPC response)" : "Solana mainnet RPC",
      endpoint: endpointHost ? `${method} @ ${endpointHost}` : method,
      retrievedAt: new Date().toISOString(),
      ...(this.sampleBodies ? { sample: true } : {}),
    };
  }

  private static hostOf(url: string): string {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  private async call<T>(method: string, params: unknown[], fixtureKey: string): Promise<Sourced<T>> {
    if (this.sampleBodies) {
      const source = this.nextSource(method);
      const body = this.sampleBodies.get(fixtureKey) as { result?: T; error?: { message?: string } } | undefined;
      if (!body) throw new RpcError(`No sample fixture for ${fixtureKey}`, method);
      if (body.error) throw new RpcError(body.error.message ?? "RPC error", method);
      return { value: body.result as T, source };
    }

    const order = this.endpoints.map((_, i) => (this.stickyIndex + i) % this.endpoints.length);
    let lastError: RpcError | null = null;
    // Two rounds over the chain: public endpoints throttle per-method in
    // short windows, so a second round after a pause often succeeds.
    for (let round = 0; round < 2; round++) {
      if (round > 0) await new Promise((r) => setTimeout(r, 4_000));
      for (let attempt = 0; attempt < order.length; attempt++) {
        const idx = order[attempt];
        const url = this.endpoints[idx];
        const host = SolanaRpc.hostOf(url);
        if (attempt > 0) await new Promise((r) => setTimeout(r, 350 * attempt));
        let res: Response;
        try {
          res = await this.fetchFn(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            signal: AbortSignal.timeout(20_000),
          });
        } catch (err) {
          lastError = new RpcError(`Network error calling ${method} @ ${host}: ${(err as Error).message}`, method);
          continue;
        }
        // 403 from public endpoints usually means "method blocked on free tier" — rotate.
        if (res.status === 429 || res.status === 403 || res.status >= 500) {
          lastError = new RpcError(
            `${method} failed @ ${host}: ${res.status === 429 ? "rate limited (HTTP 429)" : `HTTP ${res.status}`}`,
            method,
          );
          continue;
        }
        if (!res.ok) throw new RpcError(`${method} failed @ ${host}: HTTP ${res.status}`, method);
        const body = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
        if (body.error) {
          const code = body.error.code ?? 0;
          const msg = body.error.message ?? "RPC error";
          // Throttling / transient node errors rotate; deterministic errors do not.
          if (code === 429 || code === -32029 || code === -32602 || /too many requests|rate limit|request blocked/i.test(msg)) {
            lastError = new RpcError(`${method} failed @ ${host}: rate limited (${msg})`, method);
            continue;
          }
          throw new RpcError(`${method} failed @ ${host}: ${msg}`, method);
        }
        this.stickyIndex = idx;
        return { value: body.result as T, source: this.nextSource(method, host) };
      }
    }
    throw lastError ?? new RpcError(`${method} failed on all ${order.length} RPC endpoints`, method);
  }

  async getMintInfo(mint: string, fixtureKey = "rpcMint"): Promise<Sourced<MintInfo>> {
    const { value, source } = await this.call<{ value: { owner?: string; data?: { parsed?: { type?: string; info?: Record<string, unknown> } } } | null }>(
      "getAccountInfo",
      [mint, { encoding: "jsonParsed" }],
      fixtureKey,
    );
    if (!value.value) throw new RpcError(`Mint account ${mint} not found on Solana mainnet`, "getAccountInfo");
    const owner = value.value.owner;
    const info = value.value.data?.parsed?.info ?? {};
    const decimals = typeof info.decimals === "number" ? info.decimals : null;
    const supplyRaw = typeof info.supply === "string" ? info.supply : null;
    const supplyUi = supplyRaw !== null && decimals !== null ? Number(supplyRaw) / 10 ** decimals : null;

    let transferFeePct: number | null = null;
    let permanentDelegate: string | null = null;
    let hasTransferHook: boolean | null = null;
    let defaultAccountFrozen: boolean | null = null;
    const extensions = Array.isArray(info.extensions) ? (info.extensions as Array<{ extension?: string; state?: Record<string, unknown> }>) : [];
    for (const ext of extensions) {
      const state = ext.state ?? {};
      if (ext.extension === "transferFeeConfig") {
        const newer = (state.newerTransferFee ?? {}) as Record<string, unknown>;
        const older = (state.olderTransferFee ?? {}) as Record<string, unknown>;
        const bps = typeof newer.transferFeeBasisPoints === "number" ? newer.transferFeeBasisPoints : typeof older.transferFeeBasisPoints === "number" ? older.transferFeeBasisPoints : null;
        transferFeePct = bps !== null ? bps / 100 : null;
      } else if (ext.extension === "permanentDelegate") {
        permanentDelegate = typeof state.delegate === "string" ? state.delegate : null;
      } else if (ext.extension === "transferHook") {
        hasTransferHook = typeof state.programId === "string" && state.programId !== "11111111111111111111111111111111";
      } else if (ext.extension === "defaultAccountState") {
        defaultAccountFrozen = state.accountState === "frozen";
      }
    }
    if (owner === TOKEN_2022_PROGRAM && extensions.length === 0) {
      hasTransferHook = false;
      defaultAccountFrozen = false;
    }

    return {
      source,
      value: {
        decimals,
        supplyRaw,
        supplyUi,
        mintAuthority: typeof info.mintAuthority === "string" ? info.mintAuthority : null,
        freezeAuthority: typeof info.freezeAuthority === "string" ? info.freezeAuthority : null,
        tokenProgram: owner === TOKEN_2022_PROGRAM ? "token-2022" : owner === TOKEN_PROGRAM ? "spl-token" : null,
        transferFeePct,
        permanentDelegate,
        hasTransferHook,
        defaultAccountFrozen,
      },
    };
  }

  async getLargestAccounts(mint: string, supplyUi: number | null, fixtureKey = "rpcLargest"): Promise<Sourced<LargestAccount[]>> {
    const { value, source } = await this.call<{ value: Array<{ address: string; amount: string; decimals: number; uiAmount: number | null }> }>(
      "getTokenLargestAccounts",
      [mint],
      fixtureKey,
    );
    return {
      source,
      value: value.value.map((a) => ({
        address: a.address,
        uiAmount: a.uiAmount,
        pctOfSupply: a.uiAmount !== null && supplyUi ? (a.uiAmount / supplyUi) * 100 : null,
      })),
    };
  }

  /**
   * Largest accounts via getProgramAccounts (memcmp on the mint field).
   * Public RPCs throttle getTokenLargestAccounts hard; GPA with a data slice
   * (owner + amount only) is the fallback that keeps LP-holder analysis live.
   * Returns accounts sorted by balance descending, capped at 20, plus the
   * total holder-account count observed.
   */
  async getLargestAccountsViaGpa(
    mint: string,
    supplyUi: number | null,
    decimals: number | null,
    fixtureKey = "rpcLargestGpa",
  ): Promise<Sourced<{ accounts: LargestAccount[]; totalAccounts: number }>> {
    const { value, source } = await this.call<Array<{ pubkey: string; account: { data: [string, string] } }>>(
      "getProgramAccounts",
      [
        TOKEN_PROGRAM,
        {
          encoding: "base64",
          dataSlice: { offset: 32, length: 40 },
          filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: mint } }],
        },
      ],
      fixtureKey,
    );
    const rows = value.map((r) => {
      const data = Buffer.from(r.account.data[0], "base64");
      const amountRaw = data.length >= 40 ? data.readBigUInt64LE(32) : 0n;
      const uiAmount = decimals !== null ? Number(amountRaw) / 10 ** decimals : null;
      return {
        address: r.pubkey,
        uiAmount,
        pctOfSupply: uiAmount !== null && supplyUi ? (uiAmount / supplyUi) * 100 : null,
        amountRaw,
      };
    });
    rows.sort((a, b) => (b.amountRaw > a.amountRaw ? 1 : b.amountRaw < a.amountRaw ? -1 : 0));
    return {
      source,
      value: {
        accounts: rows.slice(0, 20).map(({ address, uiAmount, pctOfSupply }) => ({ address, uiAmount, pctOfSupply })),
        totalAccounts: rows.length,
      },
    };
  }

  /** Raw account data (base64) + owning program — pool-state decoding. */
  async getAccountData(address: string, fixtureKey?: string): Promise<Sourced<{ owner: string | null; data: Uint8Array }>> {
    const { value, source } = await this.call<{ value: { owner?: string; data?: [string, string] } | null }>(
      "getAccountInfo",
      [address, { encoding: "base64" }],
      fixtureKey ?? `rpcAccountData:${address}`,
    );
    if (!value.value) throw new RpcError(`Account ${address} not found on Solana mainnet`, "getAccountInfo");
    return {
      source,
      value: {
        owner: value.value.owner ?? null,
        data: value.value.data ? Buffer.from(value.value.data[0], "base64") : new Uint8Array(),
      },
    };
  }

  /** Program that owns each account (e.g. is this PDA a locker-program account?). */
  async getAccountProgramOwners(addresses: string[], fixtureKey = "rpcAccountPrograms"): Promise<Sourced<Array<{ address: string; programOwner: string | null }>>> {
    const { value, source } = await this.call<{ value: Array<{ owner?: string } | null> }>(
      "getMultipleAccounts",
      [addresses, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }],
      fixtureKey,
    );
    return { source, value: addresses.map((address, i) => ({ address, programOwner: value.value[i]?.owner ?? null })) };
  }

  /** Mints a wallet holds with a positive balance (both token programs). */
  async getWalletTokenMints(wallet: string): Promise<Sourced<string[]>> {
    const mints = new Set<string>();
    let lastSource: SourceRef | null = null;
    for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
      const { value, source } = await this.call<{
        value: Array<{ account: { data: { parsed: { info: { mint?: string; tokenAmount: { uiAmount: number | null } } } } } }>;
      }>("getTokenAccountsByOwner", [wallet, { programId }, { encoding: "jsonParsed" }], `rpcWalletMints:${wallet}`);
      lastSource = source;
      for (const acc of value.value) {
        const info = acc.account.data.parsed.info;
        if (info.mint && (info.tokenAmount.uiAmount ?? 0) > 0) mints.add(info.mint);
      }
    }
    return { source: lastSource as SourceRef, value: [...mints] };
  }

  /** Owner wallet of each token account (for pool-vault labeling). */
  async getAccountOwners(addresses: string[], fixtureKey = "rpcOwners"): Promise<Sourced<AccountOwnerInfo[]>> {
    const { value, source } = await this.call<{
      value: Array<{ owner?: string; data?: { parsed?: { info?: { owner?: string } } } } | null>;
    }>("getMultipleAccounts", [addresses, { encoding: "jsonParsed" }], fixtureKey);
    return {
      source,
      value: addresses.map((address, i) => {
        const acc = value.value[i];
        return {
          address,
          owner: acc?.data?.parsed?.info?.owner ?? null,
          programOwner: acc?.owner ?? null,
        };
      }),
    };
  }

  /** Read-only: does `wallet` hold `mint`, how much, what share of supply? */
  async getWalletExposure(wallet: string, mint: string, supplyUi: number | null, priceUsd: number | null, fixtureKey = "rpcWallet"): Promise<Sourced<WalletExposure>> {
    const { value, source } = await this.call<{
      value: Array<{ account: { data: { parsed: { info: { tokenAmount: { uiAmount: number | null } } } } } }>;
    }>(
      "getTokenAccountsByOwner",
      [wallet, { mint }, { encoding: "jsonParsed" }],
      fixtureKey,
    );
    let balance = 0;
    let found = false;
    for (const acc of value.value) {
      const ui = acc.account.data.parsed.info.tokenAmount.uiAmount;
      if (ui !== null) {
        balance += ui;
        found = true;
      }
    }
    return {
      source,
      value: {
        wallet,
        holdsToken: found && balance > 0,
        uiBalance: found ? balance : 0,
        pctOfSupply: supplyUi ? (balance / supplyUi) * 100 : null,
        valueUsd: priceUsd !== null ? balance * priceUsd : null,
      },
    };
  }

  async getSignatures(address: string, limit = 1000): Promise<Sourced<SignatureInfo[]>> {
    const { value, source } = await this.call<Array<{ signature: string; blockTime: number | null; err: unknown }>>(
      "getSignaturesForAddress",
      [address, { limit }],
      `rpcSignatures:${address}`,
    );
    return { source, value: value.map((s) => ({ signature: s.signature, blockTime: s.blockTime, err: s.err })) };
  }

  /** Parsed transaction with pre/post SOL balances (funding-cluster analysis). */
  async getTransaction(signature: string): Promise<Sourced<ParsedTx | null>> {
    const { value, source } = await this.call<ParsedTx | null>(
      "getTransaction",
      [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
      `rpcTx:${signature}`,
    );
    return { source, value };
  }

  /** Simulate a base64 transaction. Never signs, never sends. */
  async simulateTransaction(txBase64: string): Promise<Sourced<SimulationResult>> {
    const { value, source } = await this.call<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>(
      "simulateTransaction",
      [txBase64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }],
      "rpcSimulate",
    );
    const err = value.value.err;
    return {
      source,
      value: {
        err: err === null || err === undefined ? null : typeof err === "string" ? err : JSON.stringify(err),
        logs: value.value.logs ?? [],
        unitsConsumed: typeof value.value.unitsConsumed === "number" ? value.value.unitsConsumed : null,
      },
    };
  }
}

export interface ParsedTx {
  blockTime: number | null;
  meta: {
    fee: number;
    preBalances: number[];
    postBalances: number[];
    err: unknown;
  } | null;
  transaction: {
    message: {
      accountKeys: Array<{ pubkey: string; signer?: boolean; writable?: boolean } | string>;
    };
  };
}

/**
 * Identify the wallet that funded `wallet` in its earliest known transaction:
 * the account (other than the wallet itself) whose SOL balance dropped most,
 * ignoring the network fee when the wallet paid it itself. Returns null when
 * the transaction does not show an inbound funder.
 */
export function funderFromTx(tx: ParsedTx | null, wallet: string): string | null {
  if (!tx?.meta) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  const wi = keys.indexOf(wallet);
  if (wi < 0) return null;
  const walletDelta = (tx.meta.postBalances[wi] ?? 0) - (tx.meta.preBalances[wi] ?? 0);
  if (walletDelta <= 0) return null; // no inbound SOL in this tx
  let best: { key: string; delta: number } | null = null;
  for (let i = 0; i < keys.length; i++) {
    if (i === wi) continue;
    const delta = (tx.meta.postBalances[i] ?? 0) - (tx.meta.preBalances[i] ?? 0);
    if (delta < 0 && (best === null || delta < best.delta)) best = { key: keys[i], delta };
  }
  return best?.key ?? null;
}
