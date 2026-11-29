/**
 * Deterministic Hinglish/code-switched utterance parser — Tier-3 (offline) NLU core.
 *
 * The online path may add an LLM strict-JSON extractor, but this parser is the
 * guaranteed primary: instant, ₹0, and fully deterministic, so its behavior is
 * exactly testable. MASTER_PLAN §9.2 suite 3 scenarios must pass here.
 *
 * Grammar covered:
 *  - Numbers: digits, units/teens/tens, compounds ("do hazaar paanch sau" = 2500),
 *    fractions ("aadha" 0.5, "dedh" 1.5, "dhai" 2.5, "sade paanch" 5.5,
 *    "sava do" 2.25, "paune teen" 2.75, "dhai sau" 250).
 *  - Days: "aadha din" = 4h, "poora din" = 8h.
 *  - Hours: "<n> ghanta/ghante/hours", overtime markers ("overtime", "ot", "extra").
 *  - Kharchi: amount before or after the keyword, currency words, explicit zero
 *    ("kuch nahi"), missing -> spoken follow-up question (never silent zero).
 *  - Deal setup: contractor/site names, "din ka saat sau" / "saat sau din ka" rates,
 *    "overtime ka sau" OT rate.
 *  - Intent routing: DEAL_SETUP > CHECK_IN > CHECK_OUT > BALANCE_QUERY > REPORT.
 */

import { round2 } from './util';

export type Intent = 'CHECK_IN' | 'CHECK_OUT' | 'DEAL_SETUP' | 'BALANCE_QUERY' | 'REPORT' | 'UNKNOWN';
export type FollowupField = 'hours' | 'kharchi' | 'daily_rate' | 'overtime_rate' | 'contractor_name' | 'site_name';

export interface Followup {
  field: FollowupField;
  question: string;
}

export interface ParsedUtterance {
  intent: Intent;
  status: 'OK' | 'LOW_AUDIO_CONFIDENCE';
  spokenHours?: number;
  halfDay?: boolean;
  fullDay?: boolean;
  overtimeHours?: number;
  kharchiAmount?: number;
  /** True when the worker explicitly said zero kharchi ("kuch nahi"). */
  kharchiExplicitZero?: boolean;
  dailyRate?: number;
  overtimeRate?: number;
  contractorName?: string;
  siteName?: string;
  needsFollowup: Followup[];
  suspicious: string[];
  raw: string;
}

export const CONFIDENCE_THRESHOLD = 0.65;

const UNITS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
  chhah: 6, chhe: 6, che: 6, saat: 7, sath: 7, sat: 7, aath: 8, ath: 8, nau: 9,
};
const TEENS: Record<string, number> = {
  gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16,
  satrah: 17, satra: 17, attharah: 18, unnees: 19,
};
const TENS: Record<string, number> = {
  bees: 20, tees: 30, chaalis: 40, chalis: 40, pachaas: 50, pacas: 50,
  saath: 60, sattar: 70, assi: 80, nabbe: 90, navve: 90,
};
const SCALERS: Record<string, number> = {
  sau: 100, hundred: 100, hazaar: 1000, hazar: 1000, hajar: 1000, thousand: 1000, lakh: 100000,
};
const FRACTIONS: Record<string, number> = { aadha: 0.5, adha: 0.5, dedh: 1.5, dhai: 2.5, dhaai: 2.5 };
const FRACTION_PREFIX: Record<string, number> = { sava: 0.25, paune: -0.25, sade: 0.5, saade: 0.5, saadhe: 0.5 };

const HOUR_WORDS = new Set(['ghanta', 'ghante', 'ghantey', 'ghnta', 'hour', 'hours', 'hr', 'hrs']);
const OT_WORDS = new Set(['overtime', 'overtaim', 'ot', 'extra']);
const CURRENCY_WORDS = new Set(['rs', 'rupee', 'rupees', 'rupaye', 'rupya', 'paisa', 'paise']);
const KHARCHI_WORDS = new Set(['kharchi', 'kharcha', 'kharch', 'advance', 'adv']);
const NAME_STOP_WORDS = new Set(['site', 'din', 'roj', 'rate', 'overtime', 'kaam', 'pe', 'par', 'ka', 'ke', 'ki', 'theke', 'thekedar', 'per']);
const FILLER_WORDS = new Set(['ka', 'ke', 'ki', 'laga', 'lagaye', 'lagta', 'diya', 'mila', 'bhi', 'karib', 'around', 'about']);
/** Tokens that mark "the number before din is a half/full day, not a rate". */
const DAY_QUALIFIERS = new Set(['aadha', 'adha', 'poora', 'pura', 'poore', 'full']);

const DIGIT_RE = /^\d+(\.\d+)?$/;

function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/₹/g, ' rs ')
    .replace(/[.!?,;:]/g, ' , ')
    .replace(/[-_/\\"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isNumToken(t: string | undefined): boolean {
  if (t === undefined) return false;
  return (
    DIGIT_RE.test(t) ||
    UNITS[t] !== undefined ||
    TEENS[t] !== undefined ||
    TENS[t] !== undefined ||
    SCALERS[t] !== undefined ||
    FRACTIONS[t] !== undefined ||
    FRACTION_PREFIX[t] !== undefined
  );
}

export interface NumberParse {
  value: number;
  /** Index just past the consumed expression. */
  end: number;
}

/**
 * Greedy Hinglish number expression parser.
 * Examples: [do,hazaar,paanch,sau] -> 2500; [sau] -> 100; [bees,hazaar] -> 20000;
 * [sade,paanch] -> 5.5; [paune,teen] -> 2.75; [dhai,sau] -> 250; [300] -> 300.
 */
export function parseNumberExpr(T: string[], start: number): NumberParse | null {
  if (start >= T.length) return null;
  let i = start;
  let prefixValue = 0; // sava +0.25 | paune -0.25 | sade +0.5

  if (FRACTION_PREFIX[T[i]] !== undefined) {
    prefixValue = FRACTION_PREFIX[T[i]];
    i++;
  } else if (FRACTIONS[T[i]] !== undefined) {
    const v = FRACTIONS[T[i]];
    const next = T[i + 1];
    if (next !== undefined && SCALERS[next] !== undefined) {
      return { value: round2(v * SCALERS[next]), end: i + 2 };
    }
    return { value: v, end: i + 1 };
  }

  let acc = 0;
  let base = 0;
  let hasBase = false;
  while (i < T.length) {
    const t = T[i];
    if (DIGIT_RE.test(t)) {
      base = parseFloat(t);
      hasBase = true;
      i++;
      continue;
    }
    if (UNITS[t] !== undefined) {
      base = base * 10 + UNITS[t];
      hasBase = true;
      i++;
      continue;
    }
    if (TEENS[t] !== undefined) {
      base = TEENS[t];
      hasBase = true;
      i++;
      continue;
    }
    if (TENS[t] !== undefined) {
      base = TENS[t] + (base > 0 && base < 10 ? base : 0);
      hasBase = true;
      i++;
      continue;
    }
    if (SCALERS[t] !== undefined) {
      acc += (hasBase ? base : 1) * SCALERS[t];
      base = 0;
      hasBase = false;
      i++;
      continue;
    }
    break;
  }

  if (hasBase) acc += base;
  acc += prefixValue;
  if (acc < 0) return null;
  if (!hasBase && acc === 0 && prefixValue === 0) return null;
  return { value: round2(acc), end: i };
}

/**
 * Value of the number expression ending at index `before`.
 * Strict mode (skipFillers=false): the expression must end EXACTLY at `before`
 * (hours binding — "do ghanta").
 * Tolerant mode (skipFillers=true): currency/filler words may sit between the
 * number and the anchor ("teen sau RUPAYE kharchi").
 */
function numberBefore(T: string[], before: number, skipFillers: boolean): NumberParse | null {
  let start = before - 1;
  while (start >= 0 && (isNumToken(T[start]) || (skipFillers && (CURRENCY_WORDS.has(T[start]) || FILLER_WORDS.has(T[start]))))) {
    start--;
  }
  start++;
  if (start >= before) return null;
  const parsed = parseNumberExpr(T, start);
  if (!parsed) return null;
  if (parsed.end === before) return parsed;
  if (!skipFillers) return null;
  for (let k = parsed.end; k < before; k++) {
    if (!CURRENCY_WORDS.has(T[k]) && !FILLER_WORDS.has(T[k])) return null;
  }
  return parsed;
}

function detectIntent(T: string[]): Intent {
  const s = T.join(' ');
  if (/(naya kaam|naya site|kaam shuru|naya theka|new site)/.test(s)) return 'DEAL_SETUP';
  if (/(pahunch|pahucha|pahuncha|aa gaya|aagaya|hazir|check in|aaya hoon)/.test(s)) return 'CHECK_IN';
  if (/(khatam|nikal|ja raha|ghar ja|check out|kaam band)/.test(s)) return 'CHECK_OUT';
  if (/(kitna|kitne paise|baki|baqi|hisaab|hisab|balance|due)/.test(s)) return 'BALANCE_QUERY';
  if (/(report|shikayat|petition|dossier|packet|claim)/.test(s)) return 'REPORT';
  return 'UNKNOWN';
}

function captureName(T: string[], markerIdx: number): string | undefined {
  const words: string[] = [];
  for (let i = markerIdx + 1; i < T.length; i++) {
    const t = T[i];
    if (t === ',' || NAME_STOP_WORDS.has(t) || isNumToken(t)) break;
    words.push(t);
  }
  return words.length > 0 ? words.join(' ') : undefined;
}

export function parseUtterance(raw: string, confidence: number = 1): ParsedUtterance {
  const normalized = normalize(raw);
  const T = normalized.split(' ').filter((t) => t.length > 0);
  const result: ParsedUtterance = {
    intent: detectIntent(T),
    status: confidence < CONFIDENCE_THRESHOLD ? 'LOW_AUDIO_CONFIDENCE' : 'OK',
    needsFollowup: [],
    suspicious: [],
    raw,
  };

  // --- hours / overtime / day qualifiers -------------------------------------
  let halfDay = false;
  let fullDay = false;
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t === 'din' && i > 0) {
      const prev = T[i - 1];
      if (prev === 'aadha' || prev === 'adha') halfDay = true;
      else if (prev === 'poora' || prev === 'pura' || prev === 'poore' || prev === 'full') fullDay = true;
      continue;
    }
    if (HOUR_WORDS.has(t) && i > 0) {
      const parsed = numberBefore(T, i, false);
      if (parsed) {
        const after1 = T[i + 1];
        const after2 = T[i + 2];
        const isOT = OT_WORDS.has(after1) || OT_WORDS.has(after2);
        if (isOT || result.spokenHours !== undefined) {
          result.overtimeHours = round2((result.overtimeHours ?? 0) + parsed.value);
        } else {
          result.spokenHours = parsed.value;
        }
      }
    }
  }
  if (halfDay) {
    result.halfDay = true;
    if (result.spokenHours === undefined) result.spokenHours = 4;
  }
  if (fullDay) {
    result.fullDay = true;
    if (result.spokenHours === undefined) result.spokenHours = 8;
  }

  // --- kharchi ----------------------------------------------------------------
  for (let k = 0; k < T.length; k++) {
    if (!KHARCHI_WORDS.has(T[k])) continue;

    // 1) explicit zero / amount right after the keyword
    let found: { value: number; explicitZero: boolean } | null = null;
    for (let j = k + 1; j <= Math.min(k + 3, T.length - 1); j++) {
      const t = T[j];
      if (t === 'kuch' && T[j + 1] === 'nahi') { found = { value: 0, explicitZero: true }; break; }
      if (t === 'nahi' || t === 'nahin' || t === 'zero') { found = { value: 0, explicitZero: true }; break; }
      if (isNumToken(t)) {
        const p = parseNumberExpr(T, j);
        if (p) found = { value: p.value, explicitZero: p.value === 0 };
        break;
      }
      if (FILLER_WORDS.has(t) || CURRENCY_WORDS.has(t)) continue;
      break;
    }

    // 2) amount before the keyword ("teen sau rupaye kharchi")
    if (!found) {
      const p = numberBefore(T, k, true);
      if (p) {
        // Reject if the expression is actually bound to hours ("do ghanta kharchi")
        const between = T.slice(p.end, k);
        if (!between.some((w) => HOUR_WORDS.has(w))) {
          found = { value: p.value, explicitZero: p.value === 0 };
        }
      }
    }

    if (found) {
      result.kharchiAmount = round2(found.value);
      result.kharchiExplicitZero = found.explicitZero;
      break; // first kharchi mention wins
    }
  }

  // --- deal setup: rates + names (gated on intent to avoid false positives) ---
  if (result.intent === 'DEAL_SETUP') {
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      if (t === 'din' || t === 'roj') {
        const prev = i > 0 ? T[i - 1] : '';
        if (DAY_QUALIFIERS.has(prev)) continue; // "aadha din" / "poora din"
        // "din ka saat sau"
        if (T[i + 1] === 'ka' && isNumToken(T[i + 2])) {
          const p = parseNumberExpr(T, i + 2);
          if (p && !HOUR_WORDS.has(T[p.end] ?? '')) result.dailyRate ??= p.value;
          continue;
        }
        // "saat sau din ka" / "saat sau din"
        const p = numberBefore(T, i, true);
        if (p) result.dailyRate ??= p.value;
      }
      if (t === 'per' && T[i + 1] === 'day' && isNumToken(T[i + 2])) {
        const p = parseNumberExpr(T, i + 2);
        if (p) result.dailyRate ??= p.value;
      }
      if (OT_WORDS.has(t) && T[i + 1] === 'ka' && isNumToken(T[i + 2])) {
        const p = parseNumberExpr(T, i + 2);
        if (p) result.overtimeRate ??= p.value;
      }
    }

    const kedIdx = T.findIndex((t) => t === 'theke' || t === 'thekedar');
    if (kedIdx >= 0) result.contractorName = captureName(T, kedIdx);
    const siteIdx = T.findIndex((t) => t === 'site');
    if (siteIdx >= 0) result.siteName = captureName(T, siteIdx);
  }

  // --- suspicious values (saved transparently, never silently) ----------------
  if (result.spokenHours !== undefined && (result.spokenHours <= 0 || result.spokenHours > 16)) {
    result.suspicious.push('HOURS_UNREALISTIC');
  }
  if (result.overtimeHours !== undefined && result.overtimeHours > 12) {
    result.suspicious.push('OT_UNREALISTIC');
  }
  if (result.kharchiAmount !== undefined && (result.kharchiAmount < 0 || result.kharchiAmount > 20000)) {
    result.suspicious.push('KHARCHI_UNREALISTIC');
  }
  if (result.dailyRate !== undefined && (result.dailyRate <= 0 || result.dailyRate > 10000)) {
    result.suspicious.push('RATE_UNREALISTIC');
  }

  // --- spoken follow-ups for missing fields -----------------------------------
  if (result.intent === 'CHECK_OUT') {
    if (result.spokenHours === undefined) {
      result.needsFollowup.push({ field: 'hours', question: 'Aaj kitne ghante kaam kiya?' });
    }
    if (result.kharchiAmount === undefined) {
      result.needsFollowup.push({
        field: 'kharchi',
        question: 'Kitne ka kharchi laga aaj? Agar nahi laga to boliye "kuch nahi".',
      });
    }
  }
  if (result.intent === 'DEAL_SETUP') {
    if (result.dailyRate === undefined) {
      result.needsFollowup.push({ field: 'daily_rate', question: 'Din ka kitna milega?' });
    }
    if (!result.contractorName) {
      result.needsFollowup.push({ field: 'contractor_name', question: 'Thekedar ka naam kya hai?' });
    }
    if (!result.siteName) {
      result.needsFollowup.push({ field: 'site_name', question: 'Site ka naam kya hai?' });
    }
  }

  return result;
}
