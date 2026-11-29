/**
 * Online Semantic LLM Primary + Offline Deterministic Parser Fallback.
 *
 * Why this design:
 *  - Workers speak naturally in Hindi, Bhojpuri, Marathi, Tamil, Telugu, Odia,
 *    and Hinglish idioms ("nashta ka 200", "kai-selavu 300", "chhutti bha").
 *  - When online with a configured Cloudflare Worker, we call /v1/parse first
 *    (Gemini Flash-Lite / Groq Llama strict-JSON semantic extractor) with a tight
 *    timeout so any natural sentence in any Indian language is understood by meaning.
 *  - Every LLM output passes through `sanitizeSemanticJson()` + `applySafetyAndFollowups()`
 *    so hallucinations or out-of-range numbers can NEVER enter the ledger or hash chain.
 *  - When offline or timed out, we seamlessly fall back to `parseUtterance()`.
 */

import {
  applySafetyAndFollowups,
  CONFIDENCE_THRESHOLD,
  parseUtterance,
  type Intent,
  type ParsedUtterance,
} from './utteranceParser';
import { round2 } from './util';

const VALID_INTENTS: ReadonlySet<string> = new Set<Intent>([
  'CHECK_IN',
  'CHECK_OUT',
  'DEAL_SETUP',
  'BALANCE_QUERY',
  'REPORT',
  'UNKNOWN',
]);

export interface RawSemanticPayload {
  intent?: unknown;
  spokenHours?: unknown;
  halfDay?: unknown;
  fullDay?: unknown;
  overtimeHours?: unknown;
  kharchiAmount?: unknown;
  kharchiExplicitZero?: unknown;
  dailyRate?: unknown;
  overtimeRate?: unknown;
  contractorName?: unknown;
  siteName?: unknown;
}

function finitePosOrZero(v: unknown, max: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) return undefined;
  return round2(v);
}

function finitePos(v: unknown, max: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > max) return undefined;
  return round2(v);
}

function cleanShortString(v: unknown, maxLen = 60): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(/\s+/g, ' ');
  return s.length > 0 ? s.slice(0, maxLen) : undefined;
}

/**
 * Strictly sanitizes untrusted JSON returned by an online LLM before it ever
 * reaches the Readback Confirm sheet or SQLite repository.
 */
export function sanitizeSemanticJson(
  payload: RawSemanticPayload | null | undefined,
  rawTranscript: string,
  confidence: number,
): ParsedUtterance | null {
  if (!payload || typeof payload !== 'object') return null;
  const intentRaw = typeof payload.intent === 'string' ? payload.intent.toUpperCase() : 'UNKNOWN';
  const intent: Intent = VALID_INTENTS.has(intentRaw) ? (intentRaw as Intent) : 'UNKNOWN';

  const halfDay = payload.halfDay === true ? true : undefined;
  const fullDay = payload.fullDay === true ? true : undefined;
  let spokenHours = finitePos(payload.spokenHours, 24);
  if (spokenHours === undefined && halfDay) spokenHours = 4;
  if (spokenHours === undefined && fullDay) spokenHours = 8;

  const overtimeHours = finitePosOrZero(payload.overtimeHours, 24);
  const kharchiAmount = finitePosOrZero(payload.kharchiAmount, 50000);
  const kharchiExplicitZero = payload.kharchiExplicitZero === true || kharchiAmount === 0 ? true : undefined;

  const base: ParsedUtterance = {
    intent,
    status: confidence < CONFIDENCE_THRESHOLD ? 'LOW_AUDIO_CONFIDENCE' : 'OK',
    spokenHours,
    halfDay,
    fullDay,
    overtimeHours: overtimeHours && overtimeHours > 0 ? overtimeHours : undefined,
    kharchiAmount,
    kharchiExplicitZero,
    dailyRate: finitePos(payload.dailyRate, 20000),
    overtimeRate: finitePos(payload.overtimeRate, 5000),
    contractorName: cleanShortString(payload.contractorName),
    siteName: cleanShortString(payload.siteName),
    needsFollowup: [],
    suspicious: [],
    raw: rawTranscript,
  };

  return applySafetyAndFollowups(base);
}

export interface SemanticParseRequest {
  transcript: string;
  locale: string;
  hasActiveDeal: boolean;
  checkedInToday: boolean;
}

export type RemoteSemanticParser = (req: SemanticParseRequest) => Promise<RawSemanticPayload | null>;

/**
 * Online Semantic LLM Primary -> Offline Deterministic Fallback.
 * Context-aware: if the worker already has an active deal and says bare "kaam shuru"
 * (without "naya" / rates / contractor name), promotes it to CHECK_IN so workers can
 * naturally say "kaam shuru" every morning.
 */
export async function parseUtteranceSemantic(args: {
  transcript: string;
  confidence: number;
  locale: string;
  hasActiveDeal: boolean;
  checkedInToday: boolean;
  remoteParser?: RemoteSemanticParser;
  timeoutMs?: number;
}): Promise<{ parsed: ParsedUtterance; engine: 'SEMANTIC_LLM' | 'LOCAL_OFFLINE' }> {
  const { transcript, confidence, locale, hasActiveDeal, checkedInToday, remoteParser, timeoutMs = 2500 } = args;

  if (remoteParser && transcript.trim().length > 0 && confidence >= CONFIDENCE_THRESHOLD) {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const race = await Promise.race([
        remoteParser({ transcript, locale, hasActiveDeal, checkedInToday }),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);
      const sanitized = sanitizeSemanticJson(race, transcript, confidence);
      if (sanitized && sanitized.intent !== 'UNKNOWN') {
        return { parsed: sanitized, engine: 'SEMANTIC_LLM' };
      }
    } catch {
      // Fall through cleanly to offline parser
    }
  }

  let local = parseUtterance(transcript, confidence);
  // Context-aware disambiguation: when a deal is already active and the worker simply
  // says "kaam shuru" / "काम शुरू" (without "naya" or deal rates), they mean CHECK_IN.
  if (
    hasActiveDeal &&
    local.intent === 'DEAL_SETUP' &&
    local.dailyRate === undefined &&
    !local.contractorName &&
    !local.siteName &&
    !/(naya|new|theka|नया|नई)/i.test(transcript)
  ) {
    local = applySafetyAndFollowups({ ...local, intent: 'CHECK_IN' });
  }
  return { parsed: local, engine: 'LOCAL_OFFLINE' };
}
