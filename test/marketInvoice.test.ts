import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessInvoice } from '../src/marketInvoice.js';
const quotes = { 'usd-coin': { usd: 1, last_updated_at: 100 }, solana: { usd: 75, last_updated_at: 100 } };
test('SOL invoice quotes exact test USDC', () => assert.equal(assessInvoice('0.01', 'SOL', quotes, 100).amount, '0.750000'));
test('USD quotation rounds up one micro unit', () => assert.equal(assessInvoice('1', 'USD', { ...quotes, 'usd-coin': { usd: 0.9999, last_updated_at: 100 } }, 100).amount, '1.000101'));
test('stale, missing, future and off-peg quotes stop order creation', () => {
  for (const [feed, now] of [[quotes, 281], [{}, 100], [quotes, 20], [{ ...quotes, 'usd-coin': { usd: .985, last_updated_at: 100 } }, 100]] as const)
    assert.equal(assessInvoice('1', 'USD', feed, now).action, 'hold');
});
test('invalid precision and zero are refused', () => { for (const value of ['0','.1','-1','1.1234567','Infinity']) assert.throws(() => assessInvoice(value,'USD',quotes,100)); });
