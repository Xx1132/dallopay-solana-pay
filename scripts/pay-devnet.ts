/**
 * Devnet demo payer: acts as the buyer's wallet.
 *
 *   npm run pay:devnet -- --order <orderId> [--base-url http://127.0.0.1:3000]
 *   npm run pay:devnet -- --order <orderId> --amount 0.05   ← wrong amount, for the rejection demo
 *
 * What it does
 *   1. reads the pending order from the local server (order number, amount, payUrl)
 *   2. parses the Solana Pay URL exactly like a wallet would
 *   3. makes sure the merchant's token account exists (idempotent ATA create)
 *   4. builds the transfer with @solana/pay `createTransfer` (transferChecked +
 *      memo + reference appended as a read-only account)
 *   5. signs with PAYER_SECRET_KEY, sends, and waits for confirmation
 *   6. asks the server to verify, and prints the receipt / rejection
 *
 * Devnet only. The payer wallet holds test funds; nothing here touches mainnet.
 */

import { SolanaRpcClient } from '../src/chain.js';
import { loadConfig } from '../src/config.js';
import { formatAmountExact } from '../src/amount.js';
import { parsePayUrl } from '../src/link.js';
import { parseArgs, requireEnv, signerFromSecretKey, log } from './lib.js';
import {
  address,
  appendTransactionMessageInstructions,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type TransactionSigner,
} from '@solana/kit';
import { createTransfer, parseURL } from '@solana/pay';
import { fetchToken, findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstructionAsync, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';

const DEFAULT_BASE_URL = `http://127.0.0.1:${process.env.PORT ?? '3000'}`;

interface OrderResponse {
  order: {
    id: string;
    orderNo: string;
    amountDisplay: string;
    amountBaseUnits: string;
    tokenSymbol: string;
    tokenMint: string;
    tokenDecimals: number;
    merchantWallet: string;
    reference: string;
    status: string;
  };
  payUrl: string;
  receipt: unknown;
}

async function api<T>(baseUrl: string, pathname: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`${pathname} → HTTP ${res.status}: ${body.error ?? 'unknown error'}`);
  return body;
}

async function sendSigned(rpc: ReturnType<typeof createSolanaRpc>, signer: TransactionSigner, instructions: Instruction[]) {
  const { value: latestBlockhash } = await rpc.getLatestBlockhash().send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await rpc.sendTransaction(wire, { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
  return signature;
}

async function confirm(rpcClient: SolanaRpcClient, signature: string, timeoutMs = 60_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const [status] = await rpcClient.getSignatureStatuses([signature]);
    if (status?.err) throw new Error(`transaction failed on chain: ${JSON.stringify(status.err)}`);
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) return;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`confirmation timeout for ${signature}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const baseUrl = typeof args['base-url'] === 'string' ? args['base-url'] : DEFAULT_BASE_URL;
  const orderId = typeof args.order === 'string' ? args.order : '';
  if (!orderId) {
    console.error('usage: npm run pay:devnet -- --order <orderId> [--amount 0.05]');
    process.exit(1);
  }

  const config = loadConfig();
  const rpcClient = new SolanaRpcClient(config.rpcUrl);
  const rpc = createSolanaRpc(config.rpcUrl);
  const payer = await signerFromSecretKey(requireEnv('PAYER_SECRET_KEY'));

  log('1/6', `주문 조회 ${baseUrl}/api/orders/${orderId}`);
  const { order, payUrl } = await api<OrderResponse>(baseUrl, `/api/orders/${orderId}`);
  log('   ', `주문번호 ${order.orderNo} · ${order.amountDisplay} ${order.tokenSymbol} · 상태 ${order.status}`);
  if (order.status !== 'PENDING') log('!', '이미 처리된 주문입니다. 검증만 다시 실행합니다.');

  log('2/6', 'Solana Pay URL 파싱');
  const parsed = parsePayUrl(payUrl);
  const parsedRaw = parseURL(payUrl);
  if (!('amount' in parsedRaw) || !parsedRaw.amount) throw new Error('URL에 amount가 없습니다');
  log('   ', `recipient=${parsed.recipient}  mint=${parsed.splToken}  amount=${parsedRaw.amount}  reference=${parsed.reference.join(',')}`);

  const overrideAmount = typeof args.amount === 'string' ? Number(args.amount) : null;
  if (overrideAmount !== null && (!Number.isFinite(overrideAmount) || overrideAmount < 0)) {
    throw new Error('--amount 값이 올바르지 않습니다');
  }
  const amountToSend = overrideAmount ?? parsedRaw.amount;
  if (overrideAmount !== null) {
    log('!', `금액을 ${parsedRaw.amount} 대신 ${overrideAmount} 로 보냅니다 (거절 시연용).`);
  }

  log('3/6', `지갑 잔액 확인 (${payer.address})`);
  const balances = await rpc.getBalance(payer.address).send();
  const sol = Number(balances.value) / 1e9;
  log('   ', `SOL ${sol.toFixed(4)}`);
  if (sol < 0.001) {
    throw new Error(
      `수수료를 낼 SOL이 없습니다. https://faucet.solana.com 에서 ${payer.address} 주소로 devnet SOL을 받은 뒤 다시 실행하세요.`,
    );
  }

  const mint = address(parsed.splToken ?? order.tokenMint);
  const recipientAddress = address(parsed.recipient);
  const references = parsed.reference.map((ref) => address(ref));
  const [payerAta] = await findAssociatedTokenPda({ owner: payer.address, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const payerToken = await fetchToken(rpc, payerAta).catch(() => null);
  if (!payerToken) throw new Error(`payer 지갑에 ${order.tokenSymbol} 토큰 계정이 없습니다 (${payer.address}). faucet으로 받아 주세요.`);
  log('   ', `토큰 잔액 ${payerToken.data.amount} base units (${order.tokenSymbol})`);
  if (payerToken.data.amount < BigInt(Math.round(amountToSend * 10 ** order.tokenDecimals))) {
    throw new Error('토큰 잔액이 부족합니다. https://faucet.circle.com (Solana Devnet) 에서 받아 주세요.');
  }

  log('4/6', '수취 지갑 토큰 계정(ATA) 확인');
  const [recipientAta] = await findAssociatedTokenPda({
    owner: recipientAddress,
    mint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const recipientToken = await fetchToken(rpc, recipientAta).catch(() => null);
  if (!recipientToken) {
    log('   ', '없음 → 생성 트랜잭션을 먼저 보냅니다 (idempotent create associated token account)');
    const createAta = await getCreateAssociatedTokenIdempotentInstructionAsync({
      payer,
      ata: recipientAta,
      owner: recipientAddress,
      mint,
    });
    const ataSig = await sendSigned(rpc, payer, [createAta]);
    log('   ', `ATA 생성 서명 ${ataSig}`);
    await confirm(rpcClient, ataSig);
  } else {
    log('   ', '이미 있습니다.');
  }

  log('5/6', 'Solana Pay 전송 트랜잭션 생성·서명·전송');
  const instructions = await createTransfer(rpc, payer, {
    recipient: recipientAddress,
    amount: amountToSend,
    splToken: mint,
    reference: references.length ? references : undefined,
    memo: parsed.memo,
  });
  log('   ', `instruction ${instructions.length}개 (memo + transferChecked + reference account)`);
  const signature = await sendSigned(rpc, payer, instructions);
  log('   ', `서명 ${signature}`);
  log('   ', `explorer https://explorer.solana.com/tx/${signature}?cluster=devnet`);
  await confirm(rpcClient, signature);
  log('   ', '온체인 확정됨 (confirmed)');

  log('6/6', '서버 검증 요청');
  const checked = await api<{
    result: { state: string; rejectedAttempts: Array<{ reason: string; detail: string }> };
    receipt: { receiptNo: string; explorerUrl: string; signature: string } | null;
  }>(baseUrl, `/api/orders/${order.id}/check`, { method: 'POST' });

  console.log('');
  if (checked.result.state === 'paid' && checked.receipt) {
    console.log('  ✅ 결제 검증 통과 → 영수증 발급');
    console.log(`     영수증 ${checked.receipt.receiptNo}`);
    console.log(`     주문   ${order.orderNo} · ${formatAmountExact(order.amountBaseUnits, order.tokenDecimals)} ${order.tokenSymbol}`);
    console.log(`     거래   ${checked.receipt.explorerUrl}`);
    console.log(`     화면   ${baseUrl}/r/${order.id}`);
  } else {
    console.log(`  ❌ 검증 결과: ${checked.result.state}`);
    for (const attempt of checked.result.rejectedAttempts.slice(-3)) {
      console.log(`     - ${attempt.reason}: ${attempt.detail}`);
    }
    console.log('     (주문은 PENDING 상태로 남습니다 — 금액/토큰/수취인/reference가 맞지 않으면 완료되지 않습니다)');
  }
  console.log('');
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}\n`);
  process.exit(1);
});
