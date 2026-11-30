/**
 * Exact decimal ⇄ base-unit conversion for SPL token amounts.
 *
 * Amounts are kept as integer strings of base units everywhere (DB, receipt,
 * comparison) so nothing ever passes through a float. `amount` in the Solana
 * Pay URL is produced from the same integer with string math.
 */

export class AmountError extends Error {}

const DECIMAL_RE = /^(?:0|[1-9]\d{0,11})(?:\.(\d{1,18}))?$/;

/** Parse a user-supplied decimal string ("0.10") into base units (bigint). */
export function parseAmountToBaseUnits(input: string, decimals: number): bigint {
  const raw = String(input ?? '').trim();
  if (!raw) throw new AmountError('금액을 입력해 주세요.');
  if (!DECIMAL_RE.test(raw)) {
    throw new AmountError(`금액 형식이 올바르지 않습니다: "${raw}" (예: 0.1, 12.5)`);
  }
  const [intPart, fracRaw = ''] = raw.split('.');
  if (fracRaw.length > decimals) {
    throw new AmountError(`이 토큰은 소수점 ${decimals}자리까지만 보낼 수 있습니다 (입력: ${raw}).`);
  }
  const frac = fracRaw.padEnd(decimals, '0');
  return BigInt(intPart) * 10n ** BigInt(decimals) + BigInt(frac || '0');
}

/** Parse base units (bigint | decimal string) back into a bigint. */
export function toBaseUnits(value: bigint | string | number): bigint {
  if (typeof value === 'bigint') return value;
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) throw new AmountError(`base unit 값이 정수가 아닙니다: "${value}"`);
  return BigInt(raw);
}

/**
 * Canonical exact decimal string with no trailing zeros, for the URL `amount`
 * parameter. 100000n @ 6 decimals → "0.1"; 1000000n → "1".
 */
export function formatAmountExact(baseUnits: bigint | string | number, decimals: number): string {
  const units = toBaseUnits(baseUnits);
  if (units < 0n) throw new AmountError('금액은 0보다 작을 수 없습니다.');
  if (decimals === 0) return units.toString();
  const factor = 10n ** BigInt(decimals);
  const whole = units / factor;
  const frac = units % factor;
  if (frac === 0n) return whole.toString();
  const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${whole}.${fracStr}`;
}

/**
 * Human-facing display string: at least two decimals for stablecoin amounts
 * (0.1 → "0.10"), never more than the token's own precision.
 */
export function formatAmountDisplay(baseUnits: bigint | string | number, decimals: number): string {
  const exact = formatAmountExact(baseUnits, decimals);
  const [whole, frac = ''] = exact.split('.');
  const minFrac = Math.min(2, decimals);
  return `${whole}.${frac.padEnd(minFrac, '0')}`;
}
