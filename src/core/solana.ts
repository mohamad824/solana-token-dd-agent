/**
 * Solana mainnet read-only RPC client.
 *
 * Used for the checks market-data APIs cannot prove on their own:
 *  - mint / freeze authority read directly from the mint account
 *  - Token-2022 extension risks (transfer fees, permanent delegate,
 *    transfer hooks, frozen-by-default accounts)
 *  - largest token accounts (cross-check of holder concentration)
 *  - wallet exposure (does a given public wallet hold this token?)
 *
 * Everything here is a read. No signing, no transactions.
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

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export class SolanaRpc {
  private sourceCounter = 100; // keep RPC citations visually distinct (S101+)
  private readonly sampleBodies: Map<string, unknown> | null;

  constructor(
    private readonly url: string = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    sampleBodies?: Map<string, unknown>,
  ) {
    this.sampleBodies = sampleBodies ?? null;
  }

  private nextSource(method: string): SourceRef {
    this.sourceCounter += 1;
    return {
      id: `S${this.sourceCounter}`,
      provider: this.sampleBodies ? "Bundled sample fixture (recorded RPC response)" : "Solana mainnet RPC",
      endpoint: method,
      retrievedAt: new Date().toISOString(),
      ...(this.sampleBodies ? { sample: true } : {}),
    };
  }

  private async call<T>(method: string, params: unknown[], fixtureKey: string): Promise<Sourced<T>> {
    const source = this.nextSource(method);
    if (this.sampleBodies) {
      const body = this.sampleBodies.get(fixtureKey) as { result?: T; error?: { message?: string } } | undefined;
      if (!body) throw new RpcError(`No sample fixture for ${fixtureKey}`, method);
      if (body.error) throw new RpcError(body.error.message ?? "RPC error", method);
      return { value: body.result as T, source };
    }
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new RpcError(`Network error calling ${method}: ${(err as Error).message}`, method);
    }
    if (!res.ok) {
      const hint = res.status === 429 ? "rate limited by the public RPC — set SOLANA_RPC_URL to your own endpoint" : `HTTP ${res.status}`;
      throw new RpcError(`${method} failed: ${hint}`, method);
    }
    const body = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
    if (body.error) {
      const hint = body.error.code === 429 ? "rate limited by the public RPC — set SOLANA_RPC_URL to your own endpoint" : (body.error.message ?? "RPC error");
      throw new RpcError(`${method} failed: ${hint}`, method);
    }
    return { value: body.result as T, source };
  }

  async getMintInfo(mint: string): Promise<Sourced<MintInfo>> {
    const { value, source } = await this.call<{ value: { owner?: string; data?: { parsed?: { type?: string; info?: Record<string, unknown> } } } | null }>(
      "getAccountInfo",
      [mint, { encoding: "jsonParsed" }],
      "rpcMint",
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

  async getLargestAccounts(mint: string, supplyUi: number | null): Promise<Sourced<LargestAccount[]>> {
    const { value, source } = await this.call<{ value: Array<{ address: string; amount: string; decimals: number; uiAmount: number | null }> }>(
      "getTokenLargestAccounts",
      [mint],
      "rpcLargest",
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

  /** Read-only: does `wallet` hold `mint`, how much, what share of supply? */
  async getWalletExposure(wallet: string, mint: string, supplyUi: number | null, priceUsd: number | null): Promise<Sourced<WalletExposure>> {
    const { value, source } = await this.call<{
      value: Array<{ account: { data: { parsed: { info: { tokenAmount: { uiAmount: number | null } } } } } }>;
    }>(
      "getTokenAccountsByOwner",
      [wallet, { mint }, { encoding: "jsonParsed" }],
      "rpcWallet",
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
}
