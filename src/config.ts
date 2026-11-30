import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { address } from '@solana/kit';

/**
 * DalloPay — Solana Pay checkout demo (devnet only).
 *
 * This build is deliberately locked to Solana devnet / testnet. There is no
 * code path that talks to mainnet: the process refuses to start if the RPC URL
 * or the cluster name points at mainnet, and the UI/README carry a
 * "Solana devnet · Test funds only" banner.
 */

export const DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
export const SOLANA_DEVNET_EXPLORER = 'https://explorer.solana.com';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(HERE, '..');

export type Cluster = 'devnet' | 'testnet';

export interface AppConfig {
  port: number;
  host: string;
  /** Solana cluster this process is allowed to talk to. Never mainnet. */
  cluster: Cluster;
  rpcUrl: string;
  /** SPL token mint used for payment requests (default: devnet USDC). */
  tokenMint: string;
  tokenSymbol: string;
  tokenDecimals: number;
  /** Merchant wallet that receives payments (public key only — no secret here). */
  merchantWallet: string;
  /** Label shown by the payer's wallet. */
  label: string;
  dataDir: string;
  /** Absolute base URL used when printing payment links (optional). */
  publicBaseUrl: string | null;
  /** Upper bound for a single demo order, in whole tokens. */
  maxOrderAmount: number;
}

export class ConfigError extends Error {}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new ConfigError(`${key} is required. Copy .env.example to .env and fill it in.`);
  return value;
}

function assertPublicKey(key: string, value: string): string {
  try {
    // @solana/kit validates base58 length and curve point encoding.
    return address(value);
  } catch {
    throw new ConfigError(`${key} is not a valid Solana address: ${value}`);
  }
}

function assertDevnet(cluster: string, rpcUrl: string): Cluster {
  if (cluster !== 'devnet' && cluster !== 'testnet') {
    throw new ConfigError(
      `SOLANA_CLUSTER must be "devnet" or "testnet" for this demo (got "${cluster}"). Mainnet is disabled on purpose.`,
    );
  }
  const lower = rpcUrl.toLowerCase();
  if (lower.includes('mainnet')) {
    throw new ConfigError(
      'SOLANA_RPC_URL points at mainnet. This hackathon demo only runs on devnet/testnet — refusing to start.',
    );
  }
  return cluster;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const clusterRaw = (env.SOLANA_CLUSTER ?? 'devnet').trim();
  const rpcUrl = (env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com').trim();
  const cluster = assertDevnet(clusterRaw, rpcUrl);

  const tokenDecimalsRaw = (env.TOKEN_DECIMALS ?? '6').trim();
  const tokenDecimals = Number(tokenDecimalsRaw);
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) {
    throw new ConfigError(`TOKEN_DECIMALS must be an integer between 0 and 18 (got "${tokenDecimalsRaw}").`);
  }

  const portRaw = (env.PORT ?? '3000').trim();
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new ConfigError(`PORT must be a valid port number (got "${portRaw}").`);
  }

  const merchantWallet = assertPublicKey('MERCHANT_WALLET', required(env, 'MERCHANT_WALLET'));
  const tokenMint = assertPublicKey('TOKEN_MINT', (env.TOKEN_MINT ?? DEVNET_USDC_MINT).trim());

  const maxOrderAmountRaw = (env.MAX_ORDER_AMOUNT ?? '5').trim();
  const maxOrderAmount = Number(maxOrderAmountRaw);
  if (!Number.isFinite(maxOrderAmount) || maxOrderAmount <= 0) {
    throw new ConfigError(`MAX_ORDER_AMOUNT must be a positive number (got "${maxOrderAmountRaw}").`);
  }

  return {
    port,
    host: (env.HOST ?? '0.0.0.0').trim(),
    cluster,
    rpcUrl,
    tokenMint,
    tokenSymbol: (env.TOKEN_SYMBOL ?? 'USDC').trim(),
    tokenDecimals,
    merchantWallet,
    label: (env.LABEL ?? 'DalloPay').trim(),
    dataDir: path.resolve(PROJECT_ROOT, (env.DATA_DIR ?? 'data').trim()),
    publicBaseUrl: env.PUBLIC_BASE_URL?.trim() || null,
    maxOrderAmount,
  };
}

export function explorerTxUrl(signature: string, cluster: Cluster = 'devnet'): string {
  return `${SOLANA_DEVNET_EXPLORER}/tx/${signature}?cluster=${cluster}`;
}

export function explorerAddressUrl(addr: string, cluster: Cluster = 'devnet'): string {
  return `${SOLANA_DEVNET_EXPLORER}/address/${addr}?cluster=${cluster}`;
}
