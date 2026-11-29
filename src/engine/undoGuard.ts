/**
 * 10-minute undo window before a daily log is sealed immutably (MASTER_PLAN §9.1 flaw #3).
 *
 * Sealing is lazy: `locked_at` is derived from `created_at`, not from a background job
 * (budget Android OEMs kill timers/background work). The repository consults these
 * helpers at write time and stamps `locked_at` on the row when the window closes.
 */

import { MINUTE_MS } from './util';

export const UNDO_WINDOW_MINUTES = 10;
export const UNDO_WINDOW_MS = UNDO_WINDOW_MINUTES * MINUTE_MS;

/** Strictly inside the window is editable; the boundary instant (exactly 10:00) is sealed. */
export function isEditable(createdAtIso: string, nowIso: string = new Date().toISOString()): boolean {
  const created = Date.parse(createdAtIso);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(created) || !Number.isFinite(now)) {
    throw new RangeError('isEditable expects valid ISO timestamps');
  }
  return now - created < UNDO_WINDOW_MS;
}

/** The instant (ISO) at which the entry becomes immutable. */
export function sealAt(createdAtIso: string): string {
  const created = Date.parse(createdAtIso);
  if (!Number.isFinite(created)) {
    throw new RangeError('sealAt expects a valid ISO timestamp');
  }
  return new Date(created + UNDO_WINDOW_MS).toISOString();
}
