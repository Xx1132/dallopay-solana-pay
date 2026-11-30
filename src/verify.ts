/**
 * On-chain verification — the only path that can turn an order into PAID.
 *
 * Flow (matches the Solana Pay transfer-request spec):
 *   1. The seller put a single-use `reference` public key into the payment URL.
 *   2. The payer's wallet includes that key in the transaction's account keys.
 *   3. The server asks the cluster which transactions mention the reference
 *      (`getSignaturesForAddress`) — no client-supplied signature is trusted.
 *   4. Each candidate transaction is parsed and must contain an SPL token
 *      transfer where
 *        - the destination token account is owned by the merchant (recipient),
 *        - the mint is the requested token,
 *        - the amount in base units equals the order amount exactly,
 *        - the reference key is present in the transaction,
 *        - the transaction did not fail.
 *   5. Only a transaction that passes all five checks may produce a receipt.
 *
 * Anything else is recorded as a rejected attempt and the order stays PENDING.
 */

import type { ChainClient, ParsedInstruction, ParsedTransaction } from './chain.js';
import type { CheckResult, Order, PaymentProof, RejectReason, RejectedAttempt } from './types.js';

const TOKEN_PROGRAM_IDS = new Set([
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // SPL Token
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', // Token-2022
]);

const MEMO_PROGRAM_IDS = new Set([
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', // Memo v2
  'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', // Memo v1
]);

interface TokenTransfer {
  source: string | null;
  destination: string;
  amountBaseUnits: bigint;
  mint: string | null;
  authority: string | null;
}

interface ParsedInfo {
  source?: string;
  destination?: string;
  mint?: string;
  authority?: string;
  amount?: string;
  tokenAmount?: { amount?: string; decimals?: number };
  [key: string]: unknown;
}

export type Verdict =
  | { ok: true; payment: PaymentProof }
  | { ok: false; reason: RejectReason; detail: string };

function instructionInfo(ix: ParsedInstruction): { type: string; info: ParsedInfo } | null {
  const parsed = ix.parsed;
  if (parsed && typeof parsed === 'object' && 'type' in parsed) {
    const obj = parsed as { type?: unknown; info?: unknown };
    if (typeof obj.type === 'string') {
      return { type: obj.type, info: (obj.info as ParsedInfo) ?? {} };
    }
  }
  return null;
}

function isTokenProgram(ix: ParsedInstruction): boolean {
  const programId = ix.programId ?? '';
  if (TOKEN_PROGRAM_IDS.has(programId)) return true;
  return ix.program === 'spl-token' || ix.program === 'spl-token-2022';
}

function allInstructions(tx: ParsedTransaction): ParsedInstruction[] {
  const top = tx.transaction?.message?.instructions ?? [];
  const inner = (tx.meta?.innerInstructions ?? []).flatMap((group) => group.instructions ?? []);
  return [...top, ...inner];
}

function collectTokenTransfers(tx: ParsedTransaction): TokenTransfer[] {
  const transfers: TokenTransfer[] = [];
  for (const ix of allInstructions(tx)) {
    if (!isTokenProgram(ix)) continue;
    const parsed = instructionInfo(ix);
    if (!parsed) continue;
    if (parsed.type !== 'transfer' && parsed.type !== 'transferChecked') continue;
    const { info } = parsed;
    if (typeof info.destination !== 'string') continue;
    const rawAmount = info.tokenAmount?.amount ?? info.amount;
    if (typeof rawAmount !== 'string' || !/^\d+$/.test(rawAmount)) continue;
    // A Solana Pay payer appends the reference key to the transfer instruction
    // as a read-only account. SPL Token ignores extra accounts when the owner is
    // a direct signer, but the RPC's jsonParsed view then reports the owner as
    // `multisigAuthority` + `signers` instead of `authority`. Accept both.
    const authority =
      typeof info.authority === 'string'
        ? info.authority
        : typeof info.multisigAuthority === 'string'
          ? info.multisigAuthority
          : null;
    transfers.push({
      source: typeof info.source === 'string' ? info.source : null,
      destination: info.destination,
      amountBaseUnits: BigInt(rawAmount),
      mint: typeof info.mint === 'string' ? info.mint : null,
      authority,
    });
  }
  return transfers;
}

/** All account keys in transaction order (static keys first, then lookup-table keys). */
function accountKeyList(tx: ParsedTransaction): string[] {
  const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) => k.pubkey);
  const loaded = tx.meta?.loadedAddresses;
  if (loaded) {
    for (const addr of [...(loaded.writable ?? []), ...(loaded.readonly ?? [])]) {
      if (!keys.includes(addr)) keys.push(addr);
    }
  }
  return keys;
}

interface TokenAccountMeta {
  mint: string;
  owner?: string;
}

/** Resolve a token account's mint/owner from the transaction's token balance tables. */
function resolveTokenAccount(tx: ParsedTransaction, accountPubkey: string): TokenAccountMeta | null {
  const keys = accountKeyList(tx);
  const index = keys.indexOf(accountPubkey);
  if (index < 0) return null;
  const balances = [...(tx.meta?.postTokenBalances ?? []), ...(tx.meta?.preTokenBalances ?? [])];
  const found = balances.find((b) => b.accountIndex === index);
  if (!found) return null;
  return { mint: found.mint, owner: found.owner };
}

function extractMemo(tx: ParsedTransaction): string | null {
  for (const ix of allInstructions(tx)) {
    const programId = ix.programId ?? '';
    const isMemo = MEMO_PROGRAM_IDS.has(programId) || ix.program === 'spl-memo';
    if (!isMemo) continue;
    if (typeof ix.parsed === 'string') return ix.parsed;
    const parsed = instructionInfo(ix);
    const value = parsed?.info?.memo;
    if (typeof value === 'string') return value;
  }
  return null;
}

function shortList(values: string[]): string {
  const unique = [...new Set(values.filter(Boolean))];
  if (unique.length === 0) return '없음';
  return unique
    .slice(0, 3)
    .map((v) => `${v.slice(0, 4)}…${v.slice(-4)}`)
    .join(', ');
}

/**
 * Pure analysis of one parsed transaction against one order. No I/O, so the
 * tests can drive every branch with fixtures.
 */
export function analyzeTransaction(
  order: Pick<Order, 'reference' | 'merchantWallet' | 'tokenMint' | 'amountBaseUnits'>,
  tx: ParsedTransaction,
  signature: string,
): Verdict {
  if (tx.meta?.err) {
    return { ok: false, reason: 'transaction_failed', detail: '온체인에서 실패한 트랜잭션입니다 (meta.err != null).' };
  }

  const keys = accountKeyList(tx);
  if (!keys.includes(order.reference)) {
    return {
      ok: false,
      reason: 'reference_mismatch',
      detail: `트랜잭션에 주문 reference(${order.reference})가 포함되어 있지 않습니다.`,
    };
  }

  const transfers = collectTokenTransfers(tx);
  if (transfers.length === 0) {
    return { ok: false, reason: 'no_transfer_found', detail: 'SPL 토큰 전송 instruction이 없습니다.' };
  }

  const resolved = transfers.map((t) => ({ transfer: t, account: resolveTokenAccount(tx, t.destination) }));

  const toMerchant = resolved.filter((r) => r.account?.owner === order.merchantWallet);
  if (toMerchant.length === 0) {
    const owners = resolved.map((r) => r.account?.owner).filter((v): v is string => Boolean(v));
    return {
      ok: false,
      reason: 'recipient_mismatch',
      detail: `수취인 토큰 계정 소유자가 판매자 지갑(${order.merchantWallet})이 아닙니다. 실제 수취: ${shortList(owners)}`,
    };
  }

  const rightMint = toMerchant.filter((r) => r.account?.mint === order.tokenMint);
  if (rightMint.length === 0) {
    const mints = toMerchant.map((r) => r.account?.mint).filter((v): v is string => Boolean(v));
    return {
      ok: false,
      reason: 'mint_mismatch',
      detail: `토큰 민트가 주문과 다릅니다. 기대: ${order.tokenMint}, 실제: ${shortList(mints)}`,
    };
  }

  const expected = BigInt(order.amountBaseUnits);
  const exact = rightMint.find((r) => r.transfer.amountBaseUnits === expected);
  if (!exact) {
    const actual = rightMint.map((r) => r.transfer.amountBaseUnits.toString()).join(', ');
    return {
      ok: false,
      reason: 'amount_mismatch',
      detail: `금액이 다릅니다. 기대: ${expected.toString()} base units, 실제: ${actual}`,
    };
  }

  return {
    ok: true,
    payment: {
      signature,
      slot: tx.slot,
      blockTime: tx.blockTime ?? null,
      // Owner of the source token account is the wallet that paid.
      payer:
        exact.transfer.authority ??
        (exact.transfer.source ? (resolveTokenAccount(tx, exact.transfer.source)?.owner ?? null) : null),
      memo: extractMemo(tx),
      amountBaseUnits: exact.transfer.amountBaseUnits.toString(),
      tokenMint: exact.account?.mint ?? order.tokenMint,
    },
  };
}

export interface CheckOptions {
  limit?: number;
}

/**
 * Look up every transaction that mentions the order's reference and return the
 * first (oldest) one that verifies. Rejections are reported, never accepted.
 */
export async function checkOrderPayment(
  order: Pick<Order, 'reference' | 'merchantWallet' | 'tokenMint' | 'amountBaseUnits'>,
  chain: ChainClient,
  options: CheckOptions = {},
): Promise<CheckResult> {
  const checkedAt = new Date().toISOString();
  const signatures = await chain.getSignaturesForAddress(order.reference, {
    limit: options.limit ?? 50,
    commitment: 'confirmed',
  });

  const ordered = [...signatures].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
  const rejectedAttempts: RejectedAttempt[] = [];

  for (const info of ordered) {
    if (info.err) {
      rejectedAttempts.push({
        signature: info.signature,
        slot: info.slot ?? null,
        blockTime: info.blockTime ?? null,
        reason: 'transaction_failed',
        detail: 'RPC가 실패로 표시한 트랜잭션입니다.',
        checkedAt,
      });
      continue;
    }

    const tx = await chain.getParsedTransaction(info.signature);
    if (!tx) {
      rejectedAttempts.push({
        signature: info.signature,
        slot: info.slot ?? null,
        blockTime: info.blockTime ?? null,
        reason: 'transaction_not_found',
        detail: '서명은 조회됐지만 트랜잭션 본문을 가져오지 못했습니다.',
        checkedAt,
      });
      continue;
    }

    const verdict = analyzeTransaction(order, { ...tx, slot: tx.slot ?? info.slot }, info.signature);
    if (verdict.ok) {
      return { state: 'paid', payment: verdict.payment, rejectedAttempts, checkedAt };
    }

    rejectedAttempts.push({
      signature: info.signature,
      slot: tx.slot ?? info.slot ?? null,
      blockTime: tx.blockTime ?? info.blockTime ?? null,
      reason: verdict.reason,
      detail: verdict.detail,
      checkedAt,
    });
  }

  if (ordered.length === 0) {
    return {
      state: 'pending',
      pendingReason: 'reference_not_seen_on_chain',
      rejectedAttempts,
      checkedAt,
    };
  }

  return { state: 'rejected', rejectedAttempts, checkedAt };
}
