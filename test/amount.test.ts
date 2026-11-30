import test from 'node:test';
import assert from 'node:assert/strict';
import { AmountError, formatAmountDisplay, formatAmountExact, parseAmountToBaseUnits } from '../src/amount.js';
import { buildPayUrl, parsePayUrl } from '../src/link.js';
import { MERCHANT, REFERENCE, USDC_MINT } from './helpers.js';

test('parses decimal amounts into exact base units', () => {
  assert.equal(parseAmountToBaseUnits('0.10', 6), 100_000n);
  assert.equal(parseAmountToBaseUnits('1', 6), 1_000_000n);
  assert.equal(parseAmountToBaseUnits('12.345678', 6), 12_345_678n);
  assert.equal(parseAmountToBaseUnits('0.000001', 6), 1n);
  assert.throws(() => parseAmountToBaseUnits('0.1234567', 6), AmountError);
  assert.throws(() => parseAmountToBaseUnits('abc', 6), AmountError);
  assert.throws(() => parseAmountToBaseUnits('01', 6), AmountError);
  assert.throws(() => parseAmountToBaseUnits('1e6', 6), AmountError);
});

test('formats base units without float drift', () => {
  assert.equal(formatAmountExact(100_000n, 6), '0.1');
  assert.equal(formatAmountExact(1_000_000n, 6), '1');
  assert.equal(formatAmountExact(1n, 6), '0.000001');
  assert.equal(formatAmountDisplay(100_000n, 6), '0.10');
  assert.equal(formatAmountDisplay(1_234_500n, 6), '1.2345');
});

test('builds a spec-shaped Solana Pay URL with a stable decimal amount', () => {
  const url = buildPayUrl({
    merchantWallet: MERCHANT,
    amountBaseUnits: '100000',
    tokenDecimals: 6,
    tokenMint: USDC_MINT,
    reference: REFERENCE,
    label: 'DalloPay',
    message: '부산 공연 스태프 정산 · DP-20261130-ABCD',
    memo: 'DalloPay:DP-20261130-ABCD',
  });
  assert.ok(url.startsWith(`solana:${MERCHANT}?`));
  for (const part of ['amount=0.1', `spl-token=${USDC_MINT}`, `reference=${REFERENCE}`, 'label=DalloPay', 'memo=DalloPay%3ADP-20261130-ABCD']) {
    assert.ok(url.includes(part), `missing ${part} in ${url}`);
  }
  const parsed = parsePayUrl(url);
  assert.equal(parsed.recipient, MERCHANT);
  assert.equal(parsed.amount, 0.1);
  assert.deepEqual(parsed.reference, [REFERENCE]);
  assert.equal(parsed.memo, 'DalloPay:DP-20261130-ABCD');
});
