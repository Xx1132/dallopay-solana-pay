import { createHash, randomInt } from 'node:crypto';
import { explorerTxUrl, type AppConfig } from './config.js';
import type { Order, PaymentProof, Receipt } from './types.js';

/**
 * Receipts are the product's proof-of-payment artifact: the order number, the
 * exact on-chain signature, slot and block time, and the explorer link. A
 * receipt is issued once per verified transaction.
 */

/** Deterministic JSON (sorted keys, no whitespace) used for the receipt hash. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
  return `{${entries.join(',')}}`;
}

export function receiptHash(receiptBody: Omit<Receipt, 'receiptHash'>): string {
  return createHash('sha256').update(canonicalJson(receiptBody), 'utf8').digest('hex');
}

function compactDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function randomSuffix(): string {
  return randomInt(0, 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export function buildReceipt(
  order: Order,
  payment: PaymentProof,
  config: Pick<AppConfig, 'cluster'>,
  issuedAt: Date = new Date(),
): Receipt {
  const body: Omit<Receipt, 'receiptHash'> = {
    id: order.id,
    receiptNo: `DR-${compactDate(issuedAt)}-${randomSuffix()}`,
    orderId: order.id,
    orderNo: order.orderNo,
    signature: payment.signature,
    slot: payment.slot,
    blockTime: payment.blockTime,
    amountBaseUnits: payment.amountBaseUnits,
    amountDisplay: order.amountDisplay,
    tokenSymbol: order.tokenSymbol,
    tokenMint: payment.tokenMint,
    tokenDecimals: order.tokenDecimals,
    recipient: order.merchantWallet,
    payer: payment.payer,
    reference: order.reference,
    memo: payment.memo ?? order.memo,
    cluster: config.cluster,
    explorerUrl: explorerTxUrl(payment.signature, 'devnet'),
    issuedAt: issuedAt.toISOString(),
  };
  return { ...body, receiptHash: receiptHash(body) };
}
