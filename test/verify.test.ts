import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTransaction, checkOrderPayment } from '../src/verify.js';
import {
  FakeChain,
  MERCHANT,
  OTHER_MINT,
  OTHER_REFERENCE,
  PAYER,
  REFERENCE,
  USDC_MINT,
  makeParsedTx,
} from './helpers.js';

/** The four fields every payment must prove: reference, recipient, mint, amount. */

const order = {
  reference: REFERENCE,
  merchantWallet: MERCHANT,
  tokenMint: USDC_MINT,
  amountBaseUnits: '100000', // 0.10 USDC at 6 decimals
};

test('accepts a payment that matches reference, recipient, mint and amount', () => {
  const tx = makeParsedTx({ signature: 'sig-correct' });
  const verdict = analyzeTransaction(order, tx, 'sig-correct');
  assert.equal(verdict.ok, true);
  if (!verdict.ok) return;
  assert.equal(verdict.payment.signature, 'sig-correct');
  assert.equal(verdict.payment.amountBaseUnits, '100000');
  assert.equal(verdict.payment.payer, PAYER);
  assert.equal(verdict.payment.memo, 'DalloPay:DP-20261130-ABCD');
  assert.equal(verdict.payment.slot, 1000);
});

test('accepts the jsonParsed shape the real devnet run produces (reference appended → multisigAuthority)', () => {
  // On the real transaction the reference key is appended to transferChecked, and
  // the RPC then reports `multisigAuthority`/`signers` instead of `authority`.
  const tx = makeParsedTx({ signature: 'sig-multisig-shape', referenceAsMultisigAccount: true });
  const verdict = analyzeTransaction(order, tx, 'sig-multisig-shape');
  assert.equal(verdict.ok, true);
  if (!verdict.ok) return;
  assert.equal(verdict.payment.payer, PAYER);
  assert.equal(verdict.payment.amountBaseUnits, '100000');
});

test('rejects a payment with the wrong amount (0.05 for a 0.10 order)', () => {
  const tx = makeParsedTx({ signature: 'sig-wrong-amount', amount: '50000' });
  const verdict = analyzeTransaction(order, tx, 'sig-wrong-amount');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'amount_mismatch');
  assert.match(verdict.detail, /100000/);
  assert.match(verdict.detail, /50000/);
});

test('rejects a transaction that does not contain the order reference', () => {
  const tx = makeParsedTx({ signature: 'sig-no-reference', reference: null });
  const verdict = analyzeTransaction(order, tx, 'sig-no-reference');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'reference_mismatch');
});

test('rejects a transaction that carries a different reference', () => {
  const tx = makeParsedTx({ signature: 'sig-other-reference', reference: OTHER_REFERENCE });
  const verdict = analyzeTransaction(order, tx, 'sig-other-reference');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'reference_mismatch');
});

test('rejects a payment sent to a different recipient', () => {
  const tx = makeParsedTx({ signature: 'sig-wrong-recipient', recipientOwner: PAYER });
  const verdict = analyzeTransaction(order, tx, 'sig-wrong-recipient');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'recipient_mismatch');
});

test('rejects a payment in the wrong token (mint mismatch)', () => {
  const tx = makeParsedTx({ signature: 'sig-wrong-mint', mint: OTHER_MINT });
  const verdict = analyzeTransaction(order, tx, 'sig-wrong-mint');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'mint_mismatch');
});

test('rejects a failed transaction', () => {
  const tx = makeParsedTx({ signature: 'sig-failed', err: { InstructionError: [0, 'InvalidArgument'] } });
  const verdict = analyzeTransaction(order, tx, 'sig-failed');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'transaction_failed');
});

test('rejects a transaction with no token transfer at all', () => {
  const tx = makeParsedTx({ signature: 'sig-no-transfer', withTransfer: false });
  const verdict = analyzeTransaction(order, tx, 'sig-no-transfer');
  assert.equal(verdict.ok, false);
  if (verdict.ok) return;
  assert.equal(verdict.reason, 'no_transfer_found');
});

test('stays pending while the reference has never appeared on chain', async () => {
  const chain = new FakeChain();
  const result = await checkOrderPayment(order, chain);
  assert.equal(result.state, 'pending');
  assert.deepEqual(result.rejectedAttempts, []);
});

test('skips a failed transaction and confirms the next valid payment', async () => {
  const chain = new FakeChain();
  chain.addFailedSignature('sig-failed-first', 10);
  chain.addTransaction({ signature: 'sig-good-second', slot: 11 });
  const result = await checkOrderPayment(order, chain);
  assert.equal(result.state, 'paid');
  assert.equal(result.payment?.signature, 'sig-good-second');
  assert.equal(result.rejectedAttempts.length, 1);
  assert.equal(result.rejectedAttempts[0].signature, 'sig-failed-first');
  assert.equal(result.rejectedAttempts[0].reason, 'transaction_failed');
});

test('reports a mismatch instead of confirming when the only payment is wrong', async () => {
  const chain = new FakeChain();
  chain.addTransaction({ signature: 'sig-wrong-amount', amount: '50000' });
  const result = await checkOrderPayment(order, chain);
  assert.equal(result.state, 'rejected');
  assert.equal(result.payment, undefined);
  assert.equal(result.rejectedAttempts[0].reason, 'amount_mismatch');
});
