import assert from 'node:assert/strict';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import { AccountRole, address, appendTransactionMessageInstruction, createTransactionMessage, generateKeyPairSigner,
  lamports, pipe, setTransactionMessageFeePayerSigner, signTransactionMessageWithSigners } from '@solana/kit';
import { AccountState, getMintEncoder, getMultisigEncoder, getTokenDecoder, getTokenEncoder, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { DEVNET_USDC_MINT } from '../../src/config.ts';
import { planPayout } from '../../src/prediction.ts';

const svm = new LiteSVM();
const [operator, resolver, vault, yes, no] = await Promise.all(Array.from({length:5}, () => generateKeyPairSigner()));
const market = { marketId: 'lab-only', closesAt: '2026-10-02T00:00:00Z', multisig: vault.address,
  operator: operator.address, resolver: resolver.address, orders:{YES:'order-1', NO:'order-2'}, stakeBaseUnits:'100000' };
function receipt(id, payer) {
  return { orderId:id, payer, blockTime: 1790812800, reference:'fixture-ref-' + id, signature:'fixture-sig-' + id,
    cluster:'devnet', recipient:vault.address, tokenMint:DEVNET_USDC_MINT, tokenDecimals:6, amountBaseUnits:'100000' };
}
const deposits = { YES:receipt(market.orders.YES, yes.address), NO:receipt(market.orders.NO, no.address) };
const plan = await planPayout(market, deposits, 'YES', new Date('2026-10-04T00:00:00Z'));
const mint = address(DEVNET_USDC_MINT);
function seedAccount(address, data) {
  svm.setAccount({ address, data, executable:false, programAddress:TOKEN_PROGRAM_ADDRESS,
    lamports:lamports(12_000_000n), space:BigInt(data.length) });
}
function tokenData(owner, amount) {
  return getTokenEncoder().encode({ owner, amount, mint, isNative:null, delegate:null, delegatedAmount:0,
    state:AccountState.Initialized, closeAuthority:null });
}
seedAccount(mint, getMintEncoder().encode({ mintAuthority:null, supply:plan.amount, decimals:6, isInitialized:true, freezeAuthority:null }));
seedAccount(vault.address, getMultisigEncoder().encode({ m:2, n:2, isInitialized:true,
  signers:[operator.address, resolver.address, ...Array(9).fill(address('11111111111111111111111111111111'))] }));
seedAccount(plan.source,tokenData(vault.address, plan.amount));
seedAccount(plan.destination,tokenData(yes.address, 0n));
svm.airdrop(operator.address, lamports(2_000_000_000n));
async function execute(coSigned) {
  const instruction = { ...plan.instruction, accounts: plan.instruction.accounts.map(meta => {
    if (meta.address === operator.address) return {...meta,signer:operator};
    if (meta.address === resolver.address) return coSigned ? {...meta, signer:resolver} : { address:resolver.address,role:AccountRole.READONLY };
    return meta;
  }) };
  const tx = await pipe(createTransactionMessage({version:0}),
    tx => setTransactionMessageFeePayerSigner(operator,tx),
    tx => svm.setTransactionMessageLifetimeUsingLatestBlockhash(tx),
    tx => appendTransactionMessageInstruction(instruction,tx),
    tx => signTransactionMessageWithSigners(tx));
  return svm.sendTransaction(tx);
}
function balance(account) { return getTokenDecoder().decode(svm.getAccount(account).data).amount; }
assert.ok(await execute(false) instanceof FailedTransactionMetadata);
assert.equal(balance(plan.source), 200000n);
const settled = await execute(true);
if (settled instanceof FailedTransactionMetadata) throw new Error(String(settled.err()));
assert.equal(balance(plan.source), 0n);
assert.equal(balance(plan.destination), 200000n);
console.log('PASS local Solana VM: single-signature rejection, two-signature 0.20 USDC test payout, vault emptied.');
