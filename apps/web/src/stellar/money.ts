/**
 * XLM decimal-string helpers. All XLM amounts crossing the service boundary are
 * decimal strings; conversion to stroops (BigInt, 10^7 per XLM) only happens
 * inside the stellar layer (ADR-0009). No floating point is used for money.
 */
import { config } from '@core/config';

const SCALE = 10n ** BigInt(config.network.xlmStroopDecimals);
const AMOUNT_PATTERN = new RegExp(`^\\d+(?:\\.\\d{1,${config.network.xlmStroopDecimals}})?$`);

/** Convert a decimal XLM string to integer stroops. Throws on malformed input. */
export function xlmToStroops(amount: string): bigint {
  const trimmed = amount.trim();
  if (!AMOUNT_PATTERN.test(trimmed)) {
    throw new RangeError(`Invalid XLM amount: ${amount}`);
  }
  const [whole = '0', fraction = ''] = trimmed.split('.');
  const padded = fraction.padEnd(config.network.xlmStroopDecimals, '0');
  return BigInt(whole) * SCALE + BigInt(padded || '0');
}

/** Convert integer stroops to a decimal XLM string with trailing zeros trimmed. */
export function stroopsToXlm(stroops: bigint): string {
  const negative = stroops < 0n;
  const absolute = negative ? -stroops : stroops;
  const whole = absolute / SCALE;
  const fraction = absolute % SCALE;
  const sign = negative ? '-' : '';
  if (fraction === 0n) return `${sign}${whole.toString()}`;
  const padded = fraction.toString().padStart(config.network.xlmStroopDecimals, '0');
  return `${sign}${whole.toString()}.${padded.replace(/0+$/, '')}`;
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
