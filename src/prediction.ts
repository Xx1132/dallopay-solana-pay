import { address, createNoopSigner, type Address } from '@solana/kit';
import { findAssociatedTokenPda, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { DEVNET_USDC_MINT } from './config.js';
import type { Receipt } from './types.js';

export type Outcome = 'YES' | 'NO';

export interface Market {
  marketId: string;
  closesAt: string;
  multisig: string;
  operator: string;
  resolver: string;
  stakeBaseUnits: string;
  orders: Record<Outcome, string>;
}

// Receipts come from the local PaymentService.checkOrder end point. The resolver
// chooses the outcome after close, and the independent operator must co-sign.
export async function planPayout(market: Market, receipts: Record<Outcome, Receipt>, outcome: Outcome, now: Date) {
  if (outcome !== 'YES' && outcome !== 'NO') throw new Error('Select YES or NO');
  const close = Date.parse(market.closesAt);
  if (!market.marketId.trim() || !Number.isFinite(close) || now.getTime() < close) throw new Error('Market is open or invalid');
  const vault = address(market.multisig);
  const operator = address(market.operator);
  const resolver = address(market.resolver);
  const addresses = new Set([vault, operator, resolver]);
  if (addresses.size !== 3) throw new Error('Independent authorities required');
  if (!/^[1-9]\d{0,18}$/.test(market.stakeBaseUnits)) throw new Error('Invalid stake');
  const amount = BigInt(market.stakeBaseUnits) * 2n;
  if (amount >= (1n << 64n)) throw new Error('Amount too large');
  if (market.orders.YES === market.orders.NO) throw new Error('Distinct orders required');
  const mint = address(DEVNET_USDC_MINT);
  for (const side of ['YES', 'NO'] as const) {
    const r = receipts[side];
    if (r.cluster !== 'devnet' || r.tokenMint !== mint || r.tokenDecimals !== 6
        || r.recipient !== vault || r.orderId !== market.orders[side]
        || r.amountBaseUnits !== market.stakeBaseUnits || !r.payer
        || !Number.isSafeInteger(r.blockTime) || r.blockTime! <= 0 || r.blockTime! * 1000 >= close) {
      throw new Error('Deposit differs from market terms or arrived after close');
    }
    address(r.payer);
  }
  const yes = receipts.YES;
  const no = receipts.NO;
  if (yes.signature === no.signature || yes.payer === no.payer || yes.reference === no.reference) {
    throw new Error('Distinct deposits and payers are required');
  }
  const winner = address(receipts[outcome].payer!);
  if (winner === vault) throw new Error('Winner cannot be the vault');
  async function ata(owner: Address) {
    const [account] = await findAssociatedTokenPda({ owner, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    return account;
  }
  const source = await ata(vault);
  const destination = await ata(winner);
  const instruction = getTransferCheckedInstruction({
    source, destination, mint, authority: vault, amount, decimals: 6,
    multiSigners: [createNoopSigner(operator), createNoopSigner(resolver)],
  });
  return { source, destination, winner, amount, instruction };
}
