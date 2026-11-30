import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server.js';
import { FakeChain, MERCHANT, testConfig, testService } from './helpers.js';
import { OrderStore } from '../src/store.js';
import { PaymentService } from '../src/service.js';

/** End-to-end HTTP tests against the real Express app, with a fake chain. */

async function startApp() {
  const chain = new FakeChain();
  const dataDir = `/tmp/dallopay-api-${Math.random().toString(36).slice(2)}`;
  const config = testConfig({ dataDir });
  const store = new OrderStore(dataDir);
  const service = new PaymentService({ store, chain, config });
  const app = createApp({ service, config });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return { chain, store, service, config, server, base: `http://127.0.0.1:${port}` };
}

async function createOrder(base: string, amount = '0.10') {
  const res = await fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount, note: 'api test' }),
  });
  const body = (await res.json()) as { order: { id: string; reference: string; orderNo: string; memo: string }; payUrl: string };
  return { res, body };
}

test('landing page and checkout page show the devnet-only notice', async () => {
  const { base, server } = await startApp();
  try {
    const home = await fetch(base);
    const homeHtml = await home.text();
    assert.equal(home.status, 200);
    assert.match(homeHtml, /Solana devnet · Test funds only/);

    const { body } = await createOrder(base);
    const pay = await fetch(`${base}/pay/${body.order.id}`);
    const payHtml = await pay.text();
    assert.equal(pay.status, 200);
    assert.match(payHtml, /Solana devnet · Test funds only/);
    assert.match(payHtml, new RegExp(`/qr/${body.order.id}\\.png`));
    assert.ok(payHtml.includes(body.payUrl.replace(/&/g, '&amp;')));
    assert.match(payHtml, new RegExp(body.order.orderNo));
  } finally {
    server.close();
  }
});

test('receipt page does not exist before the chain confirms the payment', async () => {
  const { base, server } = await startApp();
  try {
    const { body } = await createOrder(base);
    const res = await fetch(`${base}/r/${body.order.id}`, { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `/pay/${body.order.id}`);
  } finally {
    server.close();
  }
});

test('a client cannot mark an order paid by posting a signature', async () => {
  const { base, server } = await startApp();
  try {
    const { body } = await createOrder(base);
    const res = await fetch(`${base}/api/orders/${body.order.id}/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'client-invented-signature', state: 'paid', amount: '0.10' }),
    });
    const data = (await res.json()) as { order: { status: string }; result: { state: string }; receipt: unknown };
    assert.equal(res.status, 200);
    assert.equal(data.result.state, 'pending');
    assert.equal(data.order.status, 'PENDING');
    assert.equal(data.receipt, null);
    const json = await fetch(`${base}/api/receipts/${body.order.id}`);
    assert.equal(json.status, 404);
  } finally {
    server.close();
  }
});

test('after the chain shows a valid payment the receipt page and JSON are served', async () => {
  const { base, chain, server } = await startApp();
  try {
    const { body } = await createOrder(base);
    chain.addTransaction({ signature: 'sig-api-e2e', reference: body.order.reference, slot: 999, memo: body.order.memo });

    const check = await fetch(`${base}/api/orders/${body.order.id}/check`, { method: 'POST' });
    const checked = (await check.json()) as { result: { state: string }; receipt: { explorerUrl: string; receiptNo: string } };
    assert.equal(checked.result.state, 'paid');
    assert.match(checked.receipt.explorerUrl, /\?cluster=devnet$/);

    const page = await fetch(`${base}/r/${body.order.id}`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /Solana devnet · Test funds only/);
    assert.ok(html.includes(checked.receipt.explorerUrl));
    assert.ok(html.includes(body.order.orderNo));
    assert.match(html, /sig-api-e2e/);

    const json = await fetch(`${base}/api/receipts/${body.order.id}`);
    const receiptBody = (await json.json()) as { receipt: { signature: string; recipient: string } };
    assert.equal(json.status, 200);
    assert.equal(receiptBody.receipt.signature, 'sig-api-e2e');
    assert.equal(receiptBody.receipt.recipient, MERCHANT);
  } finally {
    server.close();
  }
});

test('QR endpoint returns a PNG for a pending order', async () => {
  const { base, server } = await startApp();
  try {
    const { body } = await createOrder(base);
    const res = await fetch(`${base}/qr/${body.order.id}.png`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    const buf = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...buf.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  } finally {
    server.close();
  }
});

test('invalid amounts are rejected with 400', async () => {
  const { base, server } = await startApp();
  try {
    const { res } = await createOrder(base, '999');
    assert.equal(res.status, 400);
    const bad = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: '0' }),
    });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});
