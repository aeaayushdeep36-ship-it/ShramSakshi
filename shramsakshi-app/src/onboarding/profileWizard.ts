/**
 * Voice onboarding wizard — a pure state machine (MASTER_PLAN §8.0 step 4).
 *
 * Exit criterion: first-run onboarding completes WITHOUT a single typed character in
 * voice mode. Every question is spoken, every answer arrives as a transcript, and the
 * final review is a spoken readback with Confirm / Retry.
 * Screens render this state; all logic lives here and is Jest-tested.
 */

import { t, type LanguageCode } from '../i18n';

export type Trade = 'mason' | 'helper' | 'painter' | 'bar_bender' | 'other';

export const TRADE_MATCHERS: ReadonlyArray<readonly [Trade, RegExp]> = [
  ['mason', /rajmis|raj\s*mist|mistri|mason|राजमिस्त्री/i],
  ['painter', /paint|पेंटर|paintar/i],
  ['bar_bender', /bar\s*bend|sariya|sarya|sariya|bender|सरिया|सरिया\s*वाला/i],
  ['helper', /helper|mazdoor|mazdur|majdoor|majdur|labour|labar|मज़दूर|मजदूर|हेल्पर/i],
];

export function matchTrade(text: string): Trade | null {
  const s = text.toLowerCase();
  for (const [trade, re] of TRADE_MATCHERS) {
    if (re.test(s)) return trade;
  }
  if (/doosra|doosar|other|alag|दूसरा/.test(s)) return 'other';
  return null;
}

export interface WizardFields {
  name?: string;
  trade?: Trade;
  /** 10-digit phone or undefined when skipped. */
  phone?: string;
  phoneSkipped?: boolean;
}

export type WizardStep = 'NAME' | 'TRADE' | 'PHONE' | 'REVIEW' | 'DONE';
export type WizardError = 'NO_SPEECH' | 'LOW_CONFIDENCE' | 'BAD_PHONE';

export interface WizardState {
  lang: LanguageCode;
  step: WizardStep;
  fields: WizardFields;
  lastHeard?: string;
  error?: WizardError;
}

export type WizardAction =
  | { type: 'UTTERANCE'; text: string; confidence: number }
  | { type: 'CONFIRM_REVIEW' }
  | { type: 'RETRY_ALL' };

export const LOW_CONFIDENCE_GATE = 0.65;

const NAME_LEAD = /^(मेरा\s*नाम|मेरा|नाम|मैं|मै|मुझे|mera\s+naam|mera|main|mai|metha|naam|mujhe|my\s+name\s+is|name)\s+/i;
const NAME_TAIL = /\s+(है।?|हूँ।?|हूं।?|जी।?|hai|he|hun|hu|hoon|kyon?ki|ji)$/i;
const PHONE_SKIP = /(nahi|nahin|no|skip|dena\s*nahi|nahi\s+dena|\u0928\u0939\u0940\u0902|\u0928\u0939\u0940|\u0928\u093e|\u091b\u094b\u0921\u093c\u094b|\u0938\u094d\u0915\u093f\u092a|\u0928\u0915\u094b|\u0928\u093e\u0939\u0940)/i;

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', shunya: '0', sunna: '0', sifar: '0',
  ek: '1', one: '1',
  do: '2', two: '2',
  teen: '3', tin: '3', three: '3',
  char: '4', chaar: '4', four: '4',
  paanch: '5', panch: '5', five: '5',
  chhah: '6', chhe: '6', che: '6', six: '6',
  saat: '7', sath: '7', sat: '7', seven: '7',
  aath: '8', ath: '8', eight: '8',
  nau: '9', nine: '9',
};

/** Extracts a digit sequence from spoken digits ("nau aath saat..." -> "987..."). */
export function extractPhoneDigits(text: string): string {
  const tokens = text.toLowerCase().replace(/[,.;]/g, ' ').split(/\s+/).filter(Boolean);
  let out = '';
  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) out += tok;
    else if (DIGIT_WORDS[tok] !== undefined) out += DIGIT_WORDS[tok];
  }
  return out;
}

export function initWizard(lang: LanguageCode): WizardState {
  return { lang, step: 'NAME', fields: {} };
}

export function wizardQuestion(state: WizardState): string {
  switch (state.step) {
    case 'NAME':
      return t(state.lang, 'ask_name');
    case 'TRADE':
      return t(state.lang, 'ask_trade');
    case 'PHONE':
      return t(state.lang, 'ask_phone');
    case 'REVIEW':
      return `${t(state.lang, 'review_intro')}. ${reviewText(state)}`;
    case 'DONE':
      return '';
  }
}

export function reviewText(state: WizardState): string {
  const f = state.fields;
  const parts: string[] = [];
  if (f.name) parts.push(`${t(state.lang, 'rb_name_is')}: ${f.name}`);
  if (f.trade) parts.push(`${t(state.lang, 'rb_trade_is')}: ${t(state.lang, `trade_${f.trade}`)}`);
  if (f.phoneSkipped) parts.push(`${t(state.lang, 'rb_phone_is')}: -`);
  else if (f.phone) parts.push(`${t(state.lang, 'rb_phone_is')}: ${f.phone}`);
  return parts.join(', ');
}

export interface WizardResult {
  name: string;
  trade: Trade;
  phone: string | null;
}

export function wizardResult(state: WizardState): WizardResult | null {
  const f = state.fields;
  if (!f.name || !f.trade) return null;
  return { name: f.name, trade: f.trade, phone: f.phoneSkipped ? null : (f.phone ?? null) };
}

function cleanName(text: string): string {
  let s = text.trim().replace(/^[।.,!?\s]+|[।.,!?\s]+$/g, '').replace(/\s+/g, ' ');
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(NAME_LEAD, '').replace(NAME_TAIL, '').trim().replace(/^[।.,!?\s]+|[।.,!?\s]+$/g, '');
  }
  return s;
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case 'RETRY_ALL':
      return { ...initWizard(state.lang) };

    case 'CONFIRM_REVIEW':
      if (state.step !== 'REVIEW') return state;
      return { ...state, step: 'DONE', error: undefined };

    case 'UTTERANCE': {
      if (state.step === 'DONE' || state.step === 'REVIEW') return state;
      if (action.confidence < LOW_CONFIDENCE_GATE) {
        return { ...state, lastHeard: action.text, error: 'LOW_CONFIDENCE' };
      }

      if (state.step === 'NAME') {
        const name = cleanName(action.text);
        if (!name) return { ...state, lastHeard: action.text, error: 'NO_SPEECH' };
        return { ...state, lastHeard: action.text, error: undefined, fields: { ...state.fields, name }, step: 'TRADE' };
      }

      if (state.step === 'TRADE') {
        const trade = matchTrade(action.text);
        if (!trade) return { ...state, lastHeard: action.text, error: 'NO_SPEECH' };
        return { ...state, lastHeard: action.text, error: undefined, fields: { ...state.fields, trade }, step: 'PHONE' };
      }

      // PHONE
      if (PHONE_SKIP.test(action.text)) {
        return {
          ...state,
          lastHeard: action.text,
          error: undefined,
          fields: { ...state.fields, phoneSkipped: true, phone: undefined },
          step: 'REVIEW',
        };
      }
      const digits = extractPhoneDigits(action.text);
      if (digits.length === 0) {
        return { ...state, lastHeard: action.text, error: 'NO_SPEECH' };
      }
      if (digits.length !== 10) {
        return { ...state, lastHeard: action.text, error: 'BAD_PHONE' };
      }
      return { ...state, lastHeard: action.text, error: undefined, fields: { ...state.fields, phone: digits }, step: 'REVIEW' };
    }
  }
}

// webCryptoSha256 intentionally NOT re-exported here — wizard stays framework/data-pure.
