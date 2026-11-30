/**
 * devnet test SOL without an account or captcha: the permissionless
 * proof-of-work faucet (jarry-xiao/proof-of-work-faucet, program
 * PoWSNH2hEZogtCg1Zgm51FnkmJperzYDgPK4fvs8taL).
 *
 * The public devnet RPC no longer serves `requestAirdrop` (HTTP 410), and
 * faucet.solana.com asks humans to solve a captcha. Its own guidance tells
 * agents to use the proof-of-work faucet instead: grind a key pair whose
 * base58 address starts with N "A"s, then claim the faucet's reward lamports
 * with that key as proof.
 *
 *   npm run faucet:pow -- --list            # show faucets and balances
 *   npm run faucet:pow                       # claim the easiest funded faucet
 *   npm run faucet:pow -- --max-difficulty 2
 *
 * Devnet only. Nothing here touches mainnet; the program rejects other
 * clusters by design and this script refuses to run against mainnet RPC.
 */

import { createHash } from 'node:crypto';
import crypto from 'node:crypto';
import {
  AccountRole,
  addSignersToInstruction,
  appendTransactionMessageInstructions,
  createKeyPairSignerFromPrivateKeyBytes,
  createSolanaRpc,
  createTransactionMessage,
  getAddressEncoder,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  getProgramDerivedAddress,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type TransactionSigner,
} from '@solana/kit';
import { SolanaRpcClient } from '../src/chain.js';
import { loadConfig } from '../src/config.js';
import { parseArgs, requireEnv, signerFromSecretKey } from './lib.js';

const PROGRAM_ID = 'PoWSNH2hEZogtCg1Zgm51FnkmJperzYDgPK4fvs8taL' as Address;
const SYSTEM_PROGRAM = '11111111111111111111111111111111' as Address;
const SPEC_DATA_SIZE = 17; // anchor discriminator (8) + difficulty (1) + amount (8)

const A_DISCRIMINATOR = new Uint8Array(createHash('sha256').update('global:airdrop').digest()).slice(0, 8);

interface Spec {
  address: string;
  difficulty: number;
  amountLamports: bigint;
  sourceAddress: string;
  sourceBalance: bigint;
}

interface ProgramAccount {
  pubkey: string;
  account: { data: [string, string]; lamports: number; owner: string };
}

async function rpcCall<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: T; error?: { message: string } };
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result as T;
}

async function discoverSpecs(rpcUrl: string): Promise<Spec[]> {
  const accounts = await rpcCall<ProgramAccount[]>(rpcUrl, 'getProgramAccounts', [
    PROGRAM_ID,
    { encoding: 'base64', filters: [{ dataSize: SPEC_DATA_SIZE }] },
  ]);

  const specs: Array<Omit<Spec, 'sourceAddress' | 'sourceBalance'>> = accounts.map((entry) => {
    const raw = Buffer.from(entry.account.data[0], 'base64');
    return {
      address: entry.pubkey,
      difficulty: raw[8],
      amountLamports: raw.readBigUInt64LE(9),
    };
  });

  const withSource = await Promise.all(
    specs.map(async (spec) => {
      const [sourceAddress] = await getProgramDerivedAddress({
        programAddress: PROGRAM_ID,
        seeds: [new TextEncoder().encode('source'), getAddressEncoder().encode(spec.address as Address)],
      });
      return { ...spec, sourceAddress };
    }),
  );

  const balances = await rpcCall<{ value: Array<{ lamports: number } | null> }>(rpcUrl, 'getMultipleAccounts', [
    withSource.map((s) => s.sourceAddress),
    { encoding: 'base64' },
  ]);

  return withSource.map((spec, index) => ({
    ...spec,
    sourceBalance: BigInt(balances.value[index]?.lamports ?? 0),
  }));
}

function countLeadingA(address: string): number {
  let count = 0;
  for (const ch of address) {
    if (ch !== 'A') break;
    count += 1;
  }
  return count;
}

async function grind(difficulty: number): Promise<TransactionSigner> {
  const started = Date.now();
  for (;;) {
    const seed = crypto.randomBytes(32);
    const signer = await createKeyPairSignerFromPrivateKeyBytes(seed, true);
    if (countLeadingA(signer.address) >= difficulty) {
      console.log(`   mined ${signer.address} (difficulty ${difficulty}) in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return signer;
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  if (config.rpcUrl.toLowerCase().includes('mainnet')) throw new Error('mainnet is refused');
  const maxDifficulty = Number(typeof args['max-difficulty'] === 'string' ? args['max-difficulty'] : '3');
  const minReward = Number(typeof args['min-reward'] === 'string' ? args['min-reward'] : '0.02');

  console.log(`\n  proof-of-work faucet · ${config.rpcUrl}`);
  const specs = await discoverSpecs(config.rpcUrl);
  const funded = specs
    .filter((s) => s.sourceBalance >= s.amountLamports && s.amountLamports > 0n)
    .sort((a, b) => a.difficulty - b.difficulty || Number(b.amountLamports - a.amountLamports));

  if (args.list) {
    console.log('\n  difficulty  reward(SOL)  source balance(SOL)  spec');
    for (const spec of specs.sort((a, b) => a.difficulty - b.difficulty)) {
      console.log(
        `  ${String(spec.difficulty).padStart(10)}  ${(Number(spec.amountLamports) / 1e9).toFixed(6).padStart(10)}  ${(
          Number(spec.sourceBalance) / 1e9
        )
          .toFixed(4)
          .padStart(18)}  ${spec.address}`,
      );
    }
    return;
  }

  const target = funded.find((s) => s.difficulty <= maxDifficulty && s.amountLamports >= BigInt(Math.round(minReward * 1e9)));
  if (!target) throw new Error(`difficulty<=${maxDifficulty}, reward>=${minReward} SOL 인 자금 있는 faucet이 없습니다. --list 로 확인하세요.`);

  console.log(
    `   target: difficulty ${target.difficulty} · reward ${(Number(target.amountLamports) / 1e9).toFixed(4)} SOL · source balance ${(
      Number(target.sourceBalance) / 1e9
    ).toFixed(4)} SOL`,
  );

  const payer = await signerFromSecretKey(requireEnv('PAYER_SECRET_KEY'));
  console.log(`   recipient (our devnet wallet): ${payer.address}`);

  console.log('   grinding proof-of-work key pair…');
  const mined = await grind(target.difficulty);

  const [receiptAddress] = await getProgramDerivedAddress({
    programAddress: PROGRAM_ID,
    seeds: [
      new TextEncoder().encode('receipt'),
      getAddressEncoder().encode(mined.address),
      Uint8Array.from([target.difficulty]),
    ],
  });

  const baseInstruction: Instruction = {
    programAddress: PROGRAM_ID,
    accounts: [
      { address: payer.address, role: AccountRole.WRITABLE_SIGNER },
      { address: mined.address, role: AccountRole.READONLY_SIGNER },
      { address: receiptAddress, role: AccountRole.WRITABLE },
      { address: target.address as Address, role: AccountRole.READONLY },
      { address: target.sourceAddress as Address, role: AccountRole.WRITABLE },
      { address: SYSTEM_PROGRAM, role: AccountRole.READONLY },
    ],
    data: A_DISCRIMINATOR,
  };
  const airdropInstruction = addSignersToInstruction([payer, mined], baseInstruction);

  const rpc = createSolanaRpc(config.rpcUrl);
  const { value: latestBlockhash } = await rpc.getLatestBlockhash().send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions([airdropInstruction], m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(signed);
  console.log(`   sending airdrop claim ${signature}`);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' }).send();

  const rpcClient = new SolanaRpcClient(config.rpcUrl);
  const started = Date.now();
  while (Date.now() - started < 60_000) {
    const [status] = await rpcClient.getSignatureStatuses([signature]);
    if (status?.err) throw new Error(`airdrop transaction failed: ${JSON.stringify(status.err)}`);
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  const balance = await rpc.getBalance(payer.address).send();
  console.log(`   ✓ confirmed · balance now ${(Number(balance.value) / 1e9).toFixed(4)} SOL`);
  console.log(`   explorer https://explorer.solana.com/tx/${signature}?cluster=devnet\n`);
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}\n`);
  process.exit(1);
});
