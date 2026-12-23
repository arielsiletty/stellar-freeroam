/**
 * XLM decimal-string helpers. All XLM amounts crossing the service boundary are
 * decimal strings; conversion to stroops (BigInt, 10^7 per XLM) only happens
 * inside the stellar layer (ADR-0009). No floating point is used for money.
 */
import { config } from '@core/config';

const XLM_DECIMALS = config.network.xlmStroopDecimals;

/** Convert a decimal string for an asset with `decimals` places to integer units. */
export function decimalToStroops(amount: string, decimals: number): bigint {
  const trimmed = amount.trim();
  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
  if (decimals <= 0 || !pattern.test(trimmed)) {
    throw new RangeError(`Invalid decimal amount: ${amount}`);
  }
  const scale = 10n ** BigInt(decimals);
  const [whole = '0', fraction = ''] = trimmed.split('.');
  const padded = fraction.padEnd(decimals, '0');
  return BigInt(whole) * scale + BigInt(padded || '0');
}

/** Convert integer asset units to a decimal string with trailing zeros trimmed. */
export function stroopsToDecimal(stroops: bigint, decimals: number): string {
  if (decimals <= 0) return stroops.toString();
  const scale = 10n ** BigInt(decimals);
  const negative = stroops < 0n;
  const absolute = negative ? -stroops : stroops;
  const whole = absolute / scale;
  const fraction = absolute % scale;
  const sign = negative ? '-' : '';
  if (fraction === 0n) return `${sign}${whole.toString()}`;
  const padded = fraction.toString().padStart(decimals, '0');
  return `${sign}${whole.toString()}.${padded.replace(/0+$/, '')}`;
}

/** Convert a decimal XLM string to integer stroops. Throws on malformed input. */
export function xlmToStroops(amount: string): bigint {
  try {
    return decimalToStroops(amount, XLM_DECIMALS);
  } catch {
    throw new RangeError(`Invalid XLM amount: ${amount}`);
  }
}

/** Convert integer stroops to a decimal XLM string with trailing zeros trimmed. */
export function stroopsToXlm(stroops: bigint): string {
  return stroopsToDecimal(stroops, XLM_DECIMALS);
}

/** Normalize a user-entered positive XLM amount for building transactions. */
export function normalizePositiveAmount(amount: string): string {
  const stroops = xlmToStroops(amount);
  if (stroops <= 0n) throw new RangeError('Amount must be positive');
  return stroopsToXlm(stroops);
}

export function isPositiveAmount(amount: string): boolean {
  try {
    return xlmToStroops(amount) > 0n;
  } catch {
    return false;
  }
}
