/**
 * Spoken readback composers (MASTER_PLAN §8.2 screen 2 — <6 seconds, worker's language).
 * Framework-free; Jest-tested text output drives both TTS and the confirm-sheet pills.
 */

import { t, type LanguageCode } from '../i18n';
import { round2 } from '../engine/util';

export interface CheckoutReadback {
  hours?: number;
  overtime?: number;
  kharchi?: number;
  tier?: string;
  halfDay?: boolean;
}

function money(n: number): string {
  return String(round2(n));
}

export function buildCheckoutReadback(lang: LanguageCode, r: CheckoutReadback): string {
  const parts: string[] = [];
  if (r.hours !== undefined) parts.push(`${r.hours} ${t(lang, 'rb_hours')}`);
  if (r.overtime !== undefined && r.overtime > 0) parts.push(`+${r.overtime} ${t(lang, 'rb_ot')}`);
  if (r.kharchi !== undefined) parts.push(`${t(lang, 'rb_kharchi')} ${money(r.kharchi)}`);
  let tierPhrase = '';
  if (r.tier === 'GEOFENCE_VERIFIED') tierPhrase = t(lang, 'rb_geofence_verified');
  else if (r.tier === 'MISMATCH_FLAGGED') tierPhrase = t(lang, 'rb_mismatch');
  else if (r.tier === 'PEER_CONFIRMED') tierPhrase = t(lang, 'rb_peer');
  else if (r.tier) tierPhrase = t(lang, 'rb_self_logged');
  return [...parts, tierPhrase].filter(Boolean).join(', ');
}

export function buildBalanceSpoken(lang: LanguageCode, netUnpaid: number, bocwDays: number, bocwEligible: boolean): string {
  const balance = `${t(lang, 'unpaid_balance')} ${money(netUnpaid)}`;
  const bocw = bocwEligible
    ? t(lang, 'bocw_ready')
    : `${bocwDays} ${t(lang, 'bocw_progress')}`;
  return `${balance}, ${bocw}`;
}

export function buildErrorSpoken(lang: LanguageCode, reason: 'LOW_CONFIDENCE' | 'NO_SPEECH' | 'MIC_DENIED'): string {
  return t(lang, reason === 'LOW_CONFIDENCE' ? 'err_low_confidence' : 'err_no_speech');
}

export function buildSavedSpoken(lang: LanguageCode, kind: 'CHECK_IN' | 'CHECK_OUT'): string {
  return kind === 'CHECK_IN' ? t(lang, 'rb_checkin_saved') : t(lang, 'rb_saved');
}

export function buildDealSavedSpoken(lang: LanguageCode): string {
  return t(lang, 'deal_saved');
}
