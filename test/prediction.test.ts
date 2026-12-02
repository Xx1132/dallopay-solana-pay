import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountRole, generateKeyPairSigner } from '@solana/kit';
import { getTransferCheckedInstructionDataDecoder } from '@solana-program/token';
import { DEVNET_USDC_MINT } from '../src/config.js';
import { planPayout, type Market } from '../src/prediction.js';
import type { Receipt } from '../src/types.js';

async function fixture() {
  const [vault, operator, resolver, yes, no] = await Promise.all(Array.from({length: 5}, () => generateKeyPairSigner()));
  const market: Market = { marketId: 'local-demo', closesAt: '2026-01-02T00:00:00Z', orders: { YES: 'a', NO: 'b' },
    multisig: vault.address, operator: operator.address, resolver: resolver.address, stakeBaseUnits: '100000' };
  function receipt(id: string, payer: string) {
    return { id, orderId: id, payer, blockTime: 1767225600, signature: 'fixture-' + id, reference: 'ref-' + id,
      cluster: 'devnet', recipient: vault.address, tokenMint: DEVNET_USDC_MINT, tokenDecimals: 6, amountBaseUnits: '100000' } as Receipt;
  }
  return { market, receipts: { YES: receipt('a', yes.address), NO: receipt('b', no.address) }, now: new Date('2026-01-03Z') };
}

test('winner receives two stakes with both required SPL multisig account metas', async () => {
  const {market, receipts, now} = await fixture();
  for (const side of ['YES', 'NO'] as const) {
    const plan = await planPayout(market, receipts, side, now);
    assert.equal(plan.winner, receipts[side].payer);
    assert.equal(getTransferCheckedInstructionDataDecoder().decode(plan.instruction.data).amount, 200000n);
    assert.deepEqual(plan.instruction.accounts.slice(4).map(a => [a.address, a.role]),
      [[market.operator, AccountRole.READONLY_SIGNER], [market.resolver, AccountRole.READONLY_SIGNER]]);
  }
});
test('open market, late deposit, missing payer, reused signature and different mint fail closed', async () => {
  const {market, receipts, now} = await fixture();
  await assert.rejects(planPayout(market, receipts, 'YES', new Date(0)));
  for (const change of [{blockTime: Date.parse(market.closesAt)/1000}, {payer:null}, {signature:receipts.YES.signature}, {tokenMint:'different'}]) {
    await assert.rejects(planPayout(market, {YES: receipts.YES, NO: {...receipts.NO, ...change}}, 'YES', now));
  }
});
