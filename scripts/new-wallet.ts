/**
 * Create a throwaway devnet wallet and store its seed in .env.
 *
 *   npm run wallet:new -- payer      → PAYER_SECRET_KEY   (buyer / demo payer)
 *   npm run wallet:new -- merchant   → MERCHANT_SECRET_KEY + MERCHANT_WALLET
 *
 * The public address is printed; the secret never is. .env is git-ignored.
 * Nothing here touches mainnet: the generated key is meant to hold devnet test
 * funds only.
 */

import { log, randomSecretKeyBase58, readEnvFile, signerFromSecretKey, writeEnvValue } from './lib.js';

const KEYS: Record<string, string> = {
  payer: 'PAYER_SECRET_KEY',
  merchant: 'MERCHANT_SECRET_KEY',
  monitor: 'MONITOR_SECRET_KEY',
};

const roleName = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? '';

async function main() {
  const envKey = KEYS[roleName];
  if (!envKey) {
    console.error('usage: npm run wallet:new -- <payer|merchant|monitor>');
    process.exit(1);
  }

  const env = readEnvFile();
  const existing = process.env[envKey]?.trim() || env.get(envKey)?.trim();
  let secret = existing;
  if (!secret) {
    secret = randomSecretKeyBase58();
    writeEnvValue(envKey, secret);
    log(`✓ ${envKey} 를 .env 에 저장했습니다 (git-ignored).`);
  } else {
    log(`· ${envKey} 가 이미 있습니다. 기존 키를 사용합니다.`);
  }

  const signer = await signerFromSecretKey(secret);
  if (roleName === 'merchant' && !env.get('MERCHANT_WALLET')?.trim()) {
    writeEnvValue('MERCHANT_WALLET', signer.address);
    log('✓ MERCHANT_WALLET 을 .env 에 저장했습니다.');
  }

  console.log('');
  console.log(`  role     : ${roleName}`);
  console.log(`  address  : ${signer.address}`);
  console.log('  cluster  : devnet (test funds only)');
  console.log('');
  if (roleName === 'payer') {
    console.log('  다음 단계:');
    console.log('   1) devnet SOL  → https://faucet.solana.com  (위 주소 입력)');
    console.log('   2) devnet USDC → https://faucet.circle.com (Solana Devnet 선택, 위 주소 입력)');
    console.log('   3) npm run pay:devnet -- --order <orderId>');
  } else {
    console.log('  이 지갑이 결제를 받습니다. .env 의 MERCHANT_WALLET 이 위 주소인지 확인하세요.');
    console.log('  토큰 계정(ATA)은 구매자 스크립트가 첫 결제 때 만들어 줍니다.');
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
