/**
 * The chain access port used by the verifier, and its Solana JSON-RPC
 * implementation.
 *
 * Keeping this behind a small interface is what makes the defence rules
 * testable: the automated tests inject a fake chain whose transactions are
 * fixtures (correct payment, wrong amount, wrong reference, ...), while the
 * server uses the real devnet RPC.
 */

export interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown | null;
  memo: string | null;
  blockTime: number | null;
  confirmationStatus: string | null;
}

export interface ParsedTokenAmount {
  amount: string;
  decimals: number;
  uiAmountString?: string | null;
}

export interface ParsedTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: ParsedTokenAmount;
}

export interface ParsedInstruction {
  program?: string;
  programId?: string;
  parsed?: unknown;
  accounts?: string[];
  data?: string;
}

export interface ParsedAccountKey {
  pubkey: string;
  signer: boolean;
  writable: boolean;
  source?: string;
}

export interface ParsedTransaction {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown | null;
    fee?: number;
    preTokenBalances?: ParsedTokenBalance[] | null;
    postTokenBalances?: ParsedTokenBalance[] | null;
    innerInstructions?: Array<{ index: number; instructions: ParsedInstruction[] }> | null;
    loadedAddresses?: { writable: string[]; readonly: string[] } | null;
    logMessages?: string[] | null;
  } | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: ParsedAccountKey[];
      instructions: ParsedInstruction[];
    };
  };
}

export interface SignatureStatusEntry {
  slot: number;
  confirmations: number | null;
  err: unknown | null;
  confirmationStatus: string | null;
}

/** Everything the verifier needs from a cluster. */
export interface ChainClient {
  getSignaturesForAddress(
    address: string,
    options?: { limit?: number; commitment?: 'confirmed' | 'finalized' },
  ): Promise<SignatureInfo[]>;
  getParsedTransaction(signature: string): Promise<ParsedTransaction | null>;
}

export class RpcError extends Error {
  readonly method: string;
  readonly code: number | null;

  constructor(method: string, message: string, code: number | null = null) {
    super(`${method}: ${message}`);
    this.name = 'RpcError';
    this.method = method;
    this.code = code;
  }
}

interface JsonRpcResponse<T> {
  jsonrpc: '2.0';
  id: number;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
}

/** Minimal JSON-RPC client (no SDK dependency) with a hard timeout. */
export class SolanaRpcClient implements ChainClient {
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private nextId = 1;

  constructor(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 20_000) {
    this.url = url;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  private async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const body = JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params });
    let res: Response;
    try {
      res = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new RpcError(method, `network error: ${(err as Error).message}`);
    }
    if (!res.ok) throw new RpcError(method, `HTTP ${res.status}`);
    const json = (await res.json()) as JsonRpcResponse<T>;
    if (json.error) throw new RpcError(method, json.error.message, json.error.code);
    if (json.result === undefined) throw new RpcError(method, 'empty result');
    return json.result;
  }

  async getSignaturesForAddress(
    address: string,
    options: { limit?: number; commitment?: 'confirmed' | 'finalized' } = {},
  ): Promise<SignatureInfo[]> {
    return this.call<SignatureInfo[]>('getSignaturesForAddress', [
      address,
      { limit: options.limit ?? 25, commitment: options.commitment ?? 'confirmed' },
    ]);
  }

  async getParsedTransaction(signature: string): Promise<ParsedTransaction | null> {
    return this.call<ParsedTransaction | null>('getTransaction', [
      signature,
      { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 },
    ]);
  }

  async getSignatureStatuses(signatures: string[]): Promise<Array<SignatureStatusEntry | null>> {
    const res = await this.call<{ context: { slot: number }; value: Array<SignatureStatusEntry | null> }>(
      'getSignatureStatuses',
      [signatures, { searchTransactionHistory: true }],
    );
    return res.value;
  }

  async getLatestBlockhash(commitment: 'confirmed' | 'finalized' = 'confirmed') {
    return this.call<{ context: { slot: number }; value: { blockhash: string; lastValidBlockHeight: number } }>(
      'getLatestBlockhash',
      [{ commitment }],
    );
  }
}
