import test from 'node:test';
import assert from 'node:assert/strict';
import { parseURL } from '@solana/pay';
import { ValidationError } from '../src/service.js';
import { FakeChain, MERCHANT, USDC_MINT, testService } from './helpers.js';

test('creates a Solana Pay transfer request that the official parser accepts', async () => {
  const { service } = testService(new FakeChain());
  const view = await service.createOrder({ amount: '0.10', note: '부산 공연 스태프 정산' });

  assert.match(view.payUrl, /^solana:/);
  const parsed = parseURL(view.payUrl);
  assert.ok('recipient' in parsed);
  if (!('recipient' in parsed)) return;
  assert.equal(parsed.recipient, MERCHANT);
  assert.equal(parsed.splToken, USDC_MINT);
  assert.equal(parsed.amount, 0.1);
  assert.deepEqual(parsed.reference, [view.order.reference]);
  assert.equal(parsed.label, 'DalloPay');
  assert.equal(parsed.memo, view.order.memo);

  assert.equal(view.order.amountBaseUnits, '100000');
  assert.equal(view.order.amountDisplay, '0.10');
  assert.equal(view.order.status, 'PENDING');
  assert.match(view.order.orderNo, /^DP-\d{8}-[0-9A-F]{4}$/);
});

test('rejects invalid amounts before an order is created', async () => {
  const { service, store } = testService(new FakeChain());
  await assert.rejects(() => service.createOrder({ amount: '0' }), ValidationError);
  await assert.rejects(() => service.createOrder({ amount: '-1' }), ValidationError);
  await assert.rejects(() => service.createOrder({ amount: 'abc' }), ValidationError);
  await assert.rejects(() => service.createOrder({ amount: '0.0000001' }), ValidationError); // 7 decimals
  await assert.rejects(() => service.createOrder({ amount: '5.01' }), ValidationError); // demo limit
  assert.equal(store.listOrders().length, 0);
});

test('a verified payment turns the order PAID and issues one receipt with the on-chain proof', async () => {
  const chain = new FakeChain();
  const { service, store } = testService(chain);
  const view = await service.createOrder({ amount: '0.10' });

  chain.addTransaction({
    signature: '5'.repeat(88),
    reference: view.order.reference,
    slot: 4242,
    blockTime: 1_764_500_000,
    memo: view.order.memo,
  });

  const outcome = await service.checkOrder(view.order.id);
  assert.ok(outcome);
  assert.equal(outcome.result.state, 'paid');
  assert.equal(outcome.order.status, 'PAID');
  assert.ok(outcome.receipt);
  const receipt = outcome.receipt!;
  assert.equal(receipt.signature, '5'.repeat(88));
  assert.equal(receipt.slot, 4242);
  assert.equal(receipt.amountDisplay, '0.10');
  assert.equal(receipt.recipient, MERCHANT);
  assert.equal(receipt.explorerUrl, `https://explorer.solana.com/tx/${'5'.repeat(88)}?cluster=devnet`);
  assert.equal(receipt.cluster, 'devnet');
  assert.equal(receipt.receiptHash.length, 64);
  assert.match(receipt.receiptNo, /^DR-\d{8}-[0-9A-F]{4}$/);
  assert.equal(store.listReceipts().length, 1);
});

test('checking the same signature again keeps exactly one receipt (and the same one)', async () => {
  const chain = new FakeChain();
  const { service, store } = testService(chain);
  const view = await service.createOrder({ amount: '0.10' });
  chain.addTransaction({ signature: 'sig-once', reference: view.order.reference, slot: 77 });

  const first = await service.checkOrder(view.order.id);
  const second = await service.checkOrder(view.order.id);
  const third = await service.checkOrder(view.order.id);

  assert.equal(first?.receipt?.id, second?.receipt?.id);
  assert.equal(second?.receipt?.id, third?.receipt?.id);
  assert.equal(first?.receipt?.receiptHash, third?.receipt?.receiptHash);
  assert.equal(store.listReceipts().length, 1);
});

test('concurrent checks of the same payment still produce one receipt', async () => {
  const chain = new FakeChain();
  const { service, store } = testService(chain);
  const view = await service.createOrder({ amount: '0.10' });
  chain.addTransaction({ signature: 'sig-concurrent', reference: view.order.reference, slot: 90 });

  const results = await Promise.all([
    service.checkOrder(view.order.id),
    service.checkOrder(view.order.id),
    service.checkOrder(view.order.id),
  ]);
  const ids = new Set(results.map((r) => r?.receipt?.id));
  assert.equal(ids.size, 1);
  assert.equal(store.listReceipts().length, 1);
});

test('a wrong-amount payment is rejected and the order stays PENDING with no receipt', async () => {
  const chain = new FakeChain();
  const { service, store } = testService(chain);
  const view = await service.createOrder({ amount: '0.10' });
  chain.addTransaction({ signature: 'sig-underpaid', reference: view.order.reference, amount: '50000' });

  const outcome = await service.checkOrder(view.order.id);
  assert.ok(outcome);
  assert.equal(outcome.result.state, 'rejected');
  assert.equal(outcome.order.status, 'PENDING');
  assert.equal(outcome.receipt, null);
  assert.equal(outcome.order.rejectedAttempts.length, 1);
  assert.equal(outcome.order.rejectedAttempts[0].reason, 'amount_mismatch');
  assert.equal(store.listReceipts().length, 0);
});

test('a transaction that pays a different recipient cannot settle the order', async () => {
  const chain = new FakeChain();
  const { service, store } = testService(chain);
  const view = await service.createOrder({ amount: '0.10' });
  chain.addTransaction({ signature: 'sig-stranger', reference: view.order.reference, recipientOwner: 'someone-else' });

  const outcome = await service.checkOrder(view.order.id);
  assert.equal(outcome?.order.status, 'PENDING');
  assert.equal(outcome?.order.rejectedAttempts[0].reason, 'recipient_mismatch');
  assert.equal(store.listReceipts().length, 0);
});

test('one on-chain signature can only settle one order (replay guard)', async () => {
  const chain = new FakeChain();
  const { service, store } = testService(chain);
  const first = await service.createOrder({ amount: '0.10' });
  chain.addTransaction({ signature: 'sig-shared', reference: first.order.reference, slot: 100 });
  const paid = await service.checkOrder(first.order.id);
  assert.equal(paid?.order.status, 'PAID');

  const second = await service.createOrder({ amount: '0.10' });
  chain.addTransaction({ signature: 'sig-shared', reference: second.order.reference, slot: 100 });
  const outcome = await service.checkOrder(second.order.id);
  assert.equal(outcome?.order.status, 'PENDING');
  assert.equal(outcome?.receipt, null);
  assert.equal(outcome?.result.state, 'rejected');
  assert.equal(outcome?.order.rejectedAttempts.at(-1)?.reason, 'signature_already_used');
  assert.equal(store.listReceipts().length, 1);
});
