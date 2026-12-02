import { readFile } from 'node:fs/promises';
import { address, createSolanaRpc } from '@solana/kit';
import { fetchMultisig, fetchToken, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { DEVNET_USDC_MINT } from '../src/config.js';
import { planPayout, type Market, type Outcome } from '../src/prediction.js';
import type { Receipt } from '../src/types.js';

const [file, selected] = process.argv.slice(2);
if (!file || (selected !== 'YES' && selected !== 'NO')) throw new Error('Usage: npm run market:plan -- market.json YES');
const market: Market = JSON.parse(await readFile(file, 'utf8'));
const rpc = createSolanaRpc('https://api.devnet.solana.com');
const authority = await fetchMultisig(rpc, address(market.multisig), { commitment: 'finalized' });
const required = new Set(authority.data.signers.slice(0, authority.data.n));
if (authority.programAddress !== TOKEN_PROGRAM_ADDRESS || !authority.data.isInitialized ||
    authority.data.m !== 2 || authority.data.n !== 2 ||
    !required.has(address(market.operator)) || !required.has(address(market.resolver))) {
  throw new Error('Vault must be a live SPL 2-of-2 multisig with the specified authorities');
}

async function check(side: Outcome): Promise<Receipt> {
  const id = encodeURIComponent(market.orders[side]);
  const res = await fetch('http://127.0.0.1:3000/api/orders/' + id + '/check', { method: 'POST' });
  if (!res.ok) throw new Error(side + ' deposit verification failed');
  const body = await res.json();
  if (body.result?.state !== 'paid' || !body.receipt) throw new Error(side + ' is unpaid');
  return body.receipt;
}
const plan = await planPayout(market, { YES: await check('YES'), NO: await check('NO') }, selected, new Date());
const [vaultToken, winnerToken] = await Promise.all([fetchToken(rpc, plan.source), fetchToken(rpc, plan.destination)]);
if (vaultToken.programAddress !== TOKEN_PROGRAM_ADDRESS || vaultToken.data.owner !== market.multisig ||
    vaultToken.data.mint !== DEVNET_USDC_MINT || vaultToken.data.amount !== plan.amount ||
    winnerToken.programAddress !== TOKEN_PROGRAM_ADDRESS || winnerToken.data.owner !== plan.winner ||
    winnerToken.data.mint !== DEVNET_USDC_MINT) throw new Error('Check the dedicated vault and winner token accounts');
console.log(JSON.stringify({ status: 'unsigned_instruction', market: market.marketId, outcome: selected,
  amountBaseUnits: String(plan.amount), winner: plan.winner, source: plan.source, destination: plan.destination,
  program: plan.instruction.programAddress, accounts: plan.instruction.accounts.map(({ address, role }) => ({ address, role })),
  instructionDataBase64: Buffer.from(plan.instruction.data).toString('base64'),
  requires: [market.operator, market.resolver] }, null, 2));
