import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { getBase58Decoder, getBase58Encoder, createKeyPairSignerFromPrivateKeyBytes, type TransactionSigner } from '@solana/kit';
import { PROJECT_ROOT } from '../src/config.js';

export const ENV_PATH = path.join(PROJECT_ROOT, '.env');

export function readEnvFile(): Map<string, string> {
  const map = new Map<string, string>();
  if (!fs.existsSync(ENV_PATH)) return map;
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  return map;
}

/** Append or replace KEY=value in .env (keeps the file readable, never prints secrets). */
export function writeEnvValue(key: string, value: string): void {
  const lines = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8').split('\n') : [];
  let replaced = false;
  const next = lines.map((line) => {
    if (line.trim().startsWith(`${key}=`)) {
      replaced = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!replaced) {
    if (next.length && next[next.length - 1] !== '') next.push('');
    next.push(`${key}=${value}`);
  }
  fs.writeFileSync(ENV_PATH, `${next.join('\n').replace(/\n+$/, '')}\n`, { mode: 0o600 });
}

export function randomSecretKeyBase58(): string {
  return getBase58Decoder().decode(randomBytes(32));
}

export async function signerFromSecretKey(secret: string): Promise<TransactionSigner> {
  const bytes = getBase58Encoder().encode(secret.trim());
  if (bytes.length !== 32) {
    throw new Error(`secret key must be base58 of a 32-byte seed (got ${bytes.length} bytes)`);
  }
  return createKeyPairSignerFromPrivateKeyBytes(bytes, true);
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim() ?? readEnvFile().get(name)?.trim();
  if (!value) throw new Error(`${name} is missing. Run the setup steps in README.md first.`);
  return value;
}

export function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

export function log(step: string, message = ''): void {
  const line = message ? `${step} ${message}` : step;
  console.log(line);
}
