/**
 * Deterministic Hinglish + Devanagari utterance parser — Tier-3 (offline) NLU core
 * and strict validation layer for the online Semantic LLM extractor.
 *
 * When online, the Cloudflare Worker runs Direct Multilingual Semantic Extraction
 * (Gemini Flash-Lite / Groq Llama) across all 7+ Indian languages and idioms.
 * When offline (or as instant fallback), this parser handles Romanized Hinglish AND
 * native Devanagari transcripts emitted by Android's hi-IN/mr-IN SpeechRecognizer.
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
  das: 10, dus: 10,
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
const KHARCHI_WORDS = new Set(['kharchi', 'kharcha', 'kharch', 'advance', 'adv', 'nashta', 'bata']);
const NAME_STOP_WORDS = new Set(['site', 'din', 'roj', 'rate', 'overtime', 'kaam', 'pe', 'par', 'ka', 'ke', 'ki', 'theke', 'thekedar', 'per']);
const FILLER_WORDS = new Set(['ka', 'ke', 'ki', 'laga', 'lagaye', 'lagta', 'diya', 'mila', 'liya', 'bhi', 'karib', 'around', 'about']);
/** Tokens that mark "the number before din is a half/full day, not a rate". */
const DAY_QUALIFIERS = new Set(['aadha', 'adha', 'poora', 'pura', 'poore', 'full']);

const DIGIT_RE = /^\d+(\.\d+)?$/;

/**
 * Devanagari-to-Hinglish lexicon normalizer so real Android hi-IN/mr-IN SpeechRecognizer
 * output ("पहुँच गया", "काम खत्म, आठ घंटे, तीन सौ खर्ची") maps seamlessly into the
 * deterministic grammar without duplicating regex tables.
 */
const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

const DEVANAGARI_WORDS: Record<string, string> = {
  // Intents & actions
  'नया': 'naya', 'नई': 'naya', 'काम': 'kaam', 'शुरू': 'shuru', 'शुरु': 'shuru',
  'साइट': 'site', 'ठेका': 'theka', 'ठेकेदार': 'thekedar', 'ठेके': 'theke',
  'पहुँच': 'pahunch', 'पहुंच': 'pahunch', 'पहुंचा': 'pahuncha', 'पहुँचा': 'pahuncha',
  'पहुंच गया': 'pahunch gaya', 'पहुँच गया': 'pahunch gaya', 'आ गया': 'aa gaya',
  'आया': 'aaya', 'हूँ': 'hoon', 'हूं': 'hoon', 'हाजिर': 'hazir', 'हाज़िर': 'hazir',
  'चेक-इन': 'check in', 'चेक इन': 'check in', 'चेकइन': 'check in',
  'खत्म': 'khatam', 'खतम': 'khatam', 'छुट्टी': 'khatam', 'बंद': 'band',
  'निकल': 'nikal', 'निकला': 'nikal', 'जा रहा': 'ja raha', 'घर जा': 'ghar ja',
  'चेक-आउट': 'check out', 'चेक आउट': 'check out', 'चेकआउट': 'check out',
  'कितना': 'kitna', 'कितने': 'kitne', 'बाकी': 'baki', 'हिसाब': 'hisaab', 'बैलेंस': 'balance',
  'रिपोर्ट': 'report', 'शिकायत': 'shikayat', 'पर्ची': 'report', 'रसीद': 'report',
  // Units & domain nouns
  'घंटा': 'ghanta', 'घंटे': 'ghante', 'घण्टा': 'ghanta', 'घण्टे': 'ghante',
  'ओवरटाइम': 'overtime', 'ओवर टाइम': 'overtime', 'एक्स्ट्रा': 'extra',
  'खर्ची': 'kharchi', 'खर्चा': 'kharcha', 'खर्च': 'kharch', 'एडवांस': 'advance', 'नाश्ता': 'nashta',
  'रुपये': 'rupaye', 'रुपए': 'rupaye', 'रुपया': 'rupya', 'पैसे': 'paise', 'पैसा': 'paisa',
  'दिन': 'din', 'रोज': 'roj', 'रोज़': 'roj', 'रेट': 'rate',
  'आधा': 'aadha', 'अधा': 'aadha', 'पूरा': 'poora', 'पूरे': 'poore',
  'कुछ': 'kuch', 'नहीं': 'nahi', 'नही': 'nahi', 'ना': 'nahi', 'जीरो': 'zero', 'शून्य': 'zero',
  // Fillers
  'का': 'ka', 'के': 'ke', 'की': 'ki', 'मिला': 'mila', 'दिया': 'diya', 'लिया': 'liya',
  'लगा': 'laga', 'लगे': 'laga', 'गया': 'gaya', 'हुआ': 'hua', 'किया': 'kiya', 'आज': 'aaj',
  // Numbers
  'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'chaar', 'पांच': 'paanch', 'पाँच': 'paanch',
  'छह': 'chhe', 'छे': 'chhe', 'छः': 'chhe', 'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das',
  'ग्यारह': 'gyarah', 'बारह': 'barah', 'तेरह': 'terah', 'चौदह': 'chaudah', 'पंद्रह': 'pandrah',
  'सोलह': 'solah', 'सत्रह': 'satrah', 'अठारह': 'attharah', 'उन्नीस': 'unnees',
  'बीस': 'bees', 'तीस': 'tees', 'चालीस': 'chaalis', 'पचास': 'pachaas',
  'साठ': 'saath', 'सत्तर': 'sattar', 'अस्सी': 'assi', 'नब्बे': 'nabbe',
  'सौ': 'sau', 'हजार': 'hazaar', 'हज़ार': 'hazaar', 'लाख': 'lakh',
  'डेढ़': 'dedh', 'डेढ': 'dedh', 'ढाई': 'dhai', 'साढ़े': 'sade', 'साढे': 'sade',
  'सवा': 'sava', 'पौने': 'paune',
};

const DEVANAGARI_KEYS_SORTED = Object.keys(DEVANAGARI_WORDS).sort((a, b) => b.length - a.length);

export function normalizeDevanagari(raw: string): string {
  let out = raw.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
  // Only run phrase/word pass if Indic characters exist (zero overhead for ASCII/Roman inputs).
  if (/[\u0900-\u097F]/.test(out)) {
    for (const k of DEVANAGARI_KEYS_SORTED) {
      if (out.includes(k)) {
        out = out.split(k).join(` ${DEVANAGARI_WORDS[k]} `);
      }
    }
  }
  return out;
}

function normalize(raw: string): string {
  return normalizeDevanagari(raw)
    .toLowerCase()
    .replace(/₹/g, ' rs ')
    .replace(/[.!?,;:।]/g, ' , ')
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
        const between = T.slice(p.end, k);
        if (!between.some((w) => HOUR_WORDS.has(w))) {
          found = { value: p.value, explicitZero: p.value === 0 };
        }
      }
    }

    if (found) {
      result.kharchiAmount = round2(found.value);
      result.kharchiExplicitZero = found.explicitZero;
      break;
    }
  }

  // --- deal setup: rates + names ---------------------------------------------
  if (result.intent === 'DEAL_SETUP') {
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      if (t === 'din' || t === 'roj') {
        const prev = i > 0 ? T[i - 1] : '';
        if (DAY_QUALIFIERS.has(prev)) continue;
        if (T[i + 1] === 'ka' && isNumToken(T[i + 2])) {
          const p = parseNumberExpr(T, i + 2);
          if (p && !HOUR_WORDS.has(T[p.end] ?? '')) result.dailyRate ??= p.value;
          continue;
        }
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

  return applySafetyAndFollowups(result);
}

/**
 * Shared deterministic guardrail used by BOTH the offline parser and the online
 * Semantic LLM extractor. Ensures an LLM can never inject out-of-range numbers or
 * bypass missing-field follow-up questions.
 */
export function applySafetyAndFollowups(result: ParsedUtterance): ParsedUtterance {
  const suspicious = [...result.suspicious];
  const needsFollowup: Followup[] = [];

  if (result.spokenHours !== undefined && (result.spokenHours <= 0 || result.spokenHours > 16)) {
    if (!suspicious.includes('HOURS_UNREALISTIC')) suspicious.push('HOURS_UNREALISTIC');
  }
  if (result.overtimeHours !== undefined && result.overtimeHours > 12) {
    if (!suspicious.includes('OT_UNREALISTIC')) suspicious.push('OT_UNREALISTIC');
  }
  if (result.kharchiAmount !== undefined && (result.kharchiAmount < 0 || result.kharchiAmount > 20000)) {
    if (!suspicious.includes('KHARCHI_UNREALISTIC')) suspicious.push('KHARCHI_UNREALISTIC');
  }
  if (result.dailyRate !== undefined && (result.dailyRate <= 0 || result.dailyRate > 10000)) {
    if (!suspicious.includes('RATE_UNREALISTIC')) suspicious.push('RATE_UNREALISTIC');
  }

  if (result.intent === 'CHECK_OUT') {
    if (result.spokenHours === undefined) {
      needsFollowup.push({ field: 'hours', question: 'Aaj kitne ghante kaam kiya?' });
    }
    if (result.kharchiAmount === undefined) {
      needsFollowup.push({
        field: 'kharchi',
        question: 'Kitne ka kharchi laga aaj? Agar nahi laga to boliye "kuch nahi".',
      });
    }
  }
  if (result.intent === 'DEAL_SETUP') {
    if (result.dailyRate === undefined) {
      needsFollowup.push({ field: 'daily_rate', question: 'Din ka kitna milega?' });
    }
    if (!result.contractorName) {
      needsFollowup.push({ field: 'contractor_name', question: 'Thekedar ka naam kya hai?' });
    }
    if (!result.siteName) {
      needsFollowup.push({ field: 'site_name', question: 'Site ka naam kya hai?' });
    }
  }

  return { ...result, suspicious, needsFollowup };
}
