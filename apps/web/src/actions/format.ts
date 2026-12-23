const ELLIPSIS = '…';
const ZERO = '0';

/** Convert a stroop integer string to a plain XLM decimal string. */
export function stroopsToXlmDecimal(stroops: string, decimals: number): string {
  const trimmed = stroops.trim();
  if (!/^\d+$/.test(trimmed)) return ZERO;
  if (decimals <= 0) return trimmed;
  const value = BigInt(trimmed);
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, '0').replace(/0+$/u, '');
  return fraction.length > 0 ? `${whole.toString()}.${fraction}` : whole.toString();
}

/** Shorten an address to the leading and trailing characters. */
export function shortenAddress(address: string, chars: number): string {
  if (chars <= 0 || address.length <= chars * 2 + 1) return address;
  return `${address.slice(0, chars)}${ELLIPSIS}${address.slice(-chars)}`;
}

/** Extract the i18n error key from a thrown value, with a fallback. */
export function errorKeyFromUnknown(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const key = (error as Record<string, unknown>)['errorKey'];
    if (typeof key === 'string' && key.length > 0) return key;
  }
  return fallback;
}
