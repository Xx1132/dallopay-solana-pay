import { parseURL } from '@solana/pay';
import { formatAmountExact } from './amount.js';
import type { Order } from './types.js';

/**
 * Solana Pay transfer-request URL construction.
 *
 * Spec: https://github.com/solana-foundation/pay/blob/main/typescript/packages/solana-pay/spec/SPEC.md
 *
 *   solana:<recipient>?amount=<amount>&spl-token=<mint>&reference=<key>
 *                     &label=<label>&message=<message>&memo=<memo>
 *
 * The URL is built from integer base units with string math (never floats) and
 * percent-encoded by hand so the exact decimal amount survives the QR round
 * trip in every wallet. `parseURL` from @solana/pay is used to assert at
 * creation time that the result really parses as a transfer request.
 */

export type PayUrlOrder = Pick<
  Order,
  'merchantWallet' | 'amountBaseUnits' | 'tokenDecimals' | 'tokenMint' | 'reference' | 'label' | 'message' | 'memo'
>;

function q(value: string): string {
  // RFC 3986 component encoding: keep '+' literal so no wallet reads it as a space.
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function buildPayUrl(order: PayUrlOrder): string {
  const amount = formatAmountExact(order.amountBaseUnits, order.tokenDecimals);
  const params = [
    `amount=${q(amount)}`,
    `spl-token=${q(order.tokenMint)}`,
    `reference=${q(order.reference)}`,
    `label=${q(order.label)}`,
    `message=${q(order.message)}`,
    `memo=${q(order.memo)}`,
  ];
  return `solana:${order.merchantWallet}?${params.join('&')}`;
}

export interface ParsedPayUrl {
  recipient: string;
  amount: number | undefined;
  splToken: string | undefined;
  reference: string[];
  label: string | undefined;
  message: string | undefined;
  memo: string | undefined;
}

/**
 * Parse our own URL with the official parser. Throws if the URL is not a valid
 * Solana Pay transfer request (used as a self-check when an order is created).
 */
export function parsePayUrl(url: string): ParsedPayUrl {
  const parsed = parseURL(url);
  if (!('recipient' in parsed)) {
    throw new Error('not a Solana Pay transfer request URL');
  }
  return {
    recipient: parsed.recipient,
    amount: parsed.amount,
    splToken: parsed.splToken,
    reference: parsed.reference ?? [],
    label: parsed.label,
    message: parsed.message,
    memo: parsed.memo,
  };
}
