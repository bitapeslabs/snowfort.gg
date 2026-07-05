import { ALKANE_DECIMALS, KNOWN_ALKANES } from './config';

/** 100_000_000 sats per BTC, formatted with trimmed trailing zeros. */
export function formatSats(sats: number): string {
  const btc = sats / 1e8;
  return btc.toFixed(8).replace(/\.?0+$/, '') || '0';
}

/** Alkane base units (8 decimals) → display string. */
export function formatAlkaneAmount(base: bigint, decimals = ALKANE_DECIMALS): string {
  const divisor = 10n ** BigInt(decimals);
  const whole = base / divisor;
  const frac = (base % divisor).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

/**
 * Decimal display amount → stringified integer base units.
 * String-based (same approach as subfrost-app lib/alkanes/helpers.ts toAlks)
 * to avoid float precision loss.
 */
export function toBaseUnits(amount: string, decimals: number): string {
  if (!amount) return '0';
  const [wholeRaw = '0', fracRaw = ''] = amount.split('.');
  const whole = wholeRaw.replace(/[^0-9]/g, '') || '0';
  const frac = fracRaw.replace(/[^0-9]/g, '').padEnd(decimals, '0').slice(0, decimals);
  const combined = `${whole}${frac}`.replace(/^0+/, '');
  return combined || '0';
}

export function alkaneDisplayName(alkaneId: string): string {
  return KNOWN_ALKANES[alkaneId]?.symbol ?? alkaneId;
}

export function truncateAddress(addr: string): string {
  return addr.length > 20 ? `${addr.slice(0, 10)}…${addr.slice(-8)}` : addr;
}
