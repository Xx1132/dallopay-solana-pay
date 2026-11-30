import type { AppConfig } from '../src/config.js';
import type { ChainClient, ParsedTransaction, SignatureInfo } from '../src/chain.js';
import { OrderStore } from '../src/store.js';
import { PaymentService } from '../src/service.js';

/** Fixtures + fakes used by the automated tests (no network, no devnet). */

export const MERCHANT = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
export const PAYER = '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1';
export const USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
export const OTHER_MINT = 'So11111111111111111111111111111111111111112';
export const REFERENCE = '3yZe7d5Z4cC5j8QpTrQZ8cV7kGxD6aM2N3p8Vq1xJ9Ke';
export const OTHER_REFERENCE = 'HGPcUJ3o1o7cY4dQZ2jJcN4aXk8wV3x9mPz6Tf2bR5sD';
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

export interface TxFixture {
  signature: string;
  slot?: number;
  blockTime?: number | null;
  /** Include this reference key in the transaction's account keys (default REFERENCE). */
  reference?: string | null;
  recipientOwner?: string;
  mint?: string;
  /** Amount in base units, as a string. */
  amount?: string;
  payer?: string;
  memo?: string | null;
  err?: unknown | null;
  /** Emit a transfer instruction (default true). */
  withTransfer?: boolean;
  /**
   * Mimic the jsonParsed shape produced when a Solana Pay reference key is
   * appended to transferChecked: the RPC reports `multisigAuthority` + `signers`
   * instead of `authority` (seen on the real devnet run).
   */
  referenceAsMultisigAccount?: boolean;
}

/**
 * Build a `getTransaction` (jsonParsed) response that looks like a Solana Pay
 * transfer: memo → transferChecked (with reference appended as a read-only
 * account), plus the token balance tables the verifier resolves owners from.
 */
export function makeParsedTx(fixture: TxFixture): ParsedTransaction {
  const {
    signature,
    slot = 1000,
    blockTime = 1_700_000_000,
    reference = REFERENCE,
    recipientOwner = MERCHANT,
    mint = USDC_MINT,
    amount = '100000',
    payer = PAYER,
    memo = 'DalloPay:DP-20261130-ABCD',
    err = null,
    withTransfer = true,
    referenceAsMultisigAccount = false,
  } = fixture;

  const destination = 'DuALTokEnAccoUnt1111111111111111111111111';
  const accountKeys = [
    { pubkey: payer, signer: true, writable: true, source: 'transaction' },
    { pubkey: destination, signer: false, writable: true, source: 'transaction' },
    { pubkey: TOKEN_PROGRAM, signer: false, writable: false, source: 'transaction' },
  ];
  if (reference) {
    accountKeys.push({ pubkey: reference, signer: false, writable: false, source: 'transaction' });
  }

  const instructions: ParsedTransaction['transaction']['message']['instructions'] = [];
  if (memo !== null) {
    instructions.push({ program: 'spl-memo', programId: MEMO_PROGRAM, parsed: memo });
  }
  if (withTransfer) {
    instructions.push({
      program: 'spl-token',
      programId: TOKEN_PROGRAM,
      parsed: {
        type: 'transferChecked',
        info: referenceAsMultisigAccount
          ? {
              source: 'DuALSourceAccoUnt111111111111111111111111',
              mint,
              destination,
              multisigAuthority: payer,
              signers: [reference ?? REFERENCE],
              tokenAmount: { amount, decimals: 6, uiAmount: Number(amount) / 1e6, uiAmountString: String(Number(amount) / 1e6) },
            }
          : {
              source: 'DuALSourceAccoUnt111111111111111111111111',
              mint,
              destination,
              authority: payer,
              tokenAmount: { amount, decimals: 6, uiAmount: Number(amount) / 1e6, uiAmountString: String(Number(amount) / 1e6) },
            },
      },
    });
  }

  return {
    slot,
    blockTime,
    meta: {
      err,
      fee: 5000,
      preTokenBalances: [{ accountIndex: 1, mint, owner: recipientOwner, uiTokenAmount: { amount: '0', decimals: 6 } }],
      postTokenBalances: [{ accountIndex: 1, mint, owner: recipientOwner, uiTokenAmount: { amount, decimals: 6 } }],
      innerInstructions: [],
      logMessages: ['Program log: Instruction: TransferChecked'],
    },
    transaction: { signatures: [signature], message: { accountKeys, instructions } },
  };
}

export class FakeChain implements ChainClient {
  signatures: SignatureInfo[] = [];
  transactions = new Map<string, ParsedTransaction>();
  calls = 0;

  addTransaction(fixture: TxFixture, options: { failed?: boolean } = {}): void {
    const tx = makeParsedTx(fixture);
    this.transactions.set(fixture.signature, tx);
    this.signatures.push({
      signature: fixture.signature,
      slot: tx.slot,
      err: options.failed ? { InstructionError: [0, { Custom: 1 }] } : null,
      memo: null,
      blockTime: tx.blockTime,
      confirmationStatus: 'confirmed',
    });
  }

  addFailedSignature(signature: string, slot: number): void {
    this.signatures.push({
      signature,
      slot,
      err: { InstructionError: [0, { Custom: 1 }] },
      memo: null,
      blockTime: 1_700_000_000,
      confirmationStatus: 'confirmed',
    });
  }

  async getSignaturesForAddress(_address: string, options: { limit?: number } = {}): Promise<SignatureInfo[]> {
    this.calls += 1;
    return this.signatures.slice(0, options.limit ?? 50);
  }

  async getParsedTransaction(signature: string): Promise<ParsedTransaction | null> {
    return this.transactions.get(signature) ?? null;
  }
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    cluster: 'devnet',
    rpcUrl: 'https://api.devnet.solana.com',
    tokenMint: USDC_MINT,
    tokenSymbol: 'USDC',
    tokenDecimals: 6,
    merchantWallet: MERCHANT,
    label: 'DalloPay',
    dataDir: '/tmp/dallopay-test-unused',
    publicBaseUrl: null,
    maxOrderAmount: 5,
    ...overrides,
  };
}

export function testService(chain: ChainClient, overrides: Partial<AppConfig> = {}) {
  const dataDir = `/tmp/dallopay-test-${Math.random().toString(36).slice(2)}`;
  const store = new OrderStore(dataDir);
  const config = testConfig({ dataDir, ...overrides });
  const service = new PaymentService({ store, chain, config });
  return { service, store, config };
}
