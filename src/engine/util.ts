/** Shared small utilities for the ShramSakshi engine (no framework imports). */

/** Round to 2 decimal places (money). Throws on non-finite input so NaN never propagates into the ledger. */
export function round2(n: number): number {
  if (!Number.isFinite(n)) {
    throw new RangeError(`round2 expects a finite number, got ${n}`);
  }
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Local calendar date (YYYY-MM-DD) — work dates are device-local days, never UTC days. */
export function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
