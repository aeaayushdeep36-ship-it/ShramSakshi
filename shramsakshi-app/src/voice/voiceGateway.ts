/**
 * 3-tier voice cascade orchestrator (MASTER_PLAN §6).
 *
 * Tier ordering rationale (differs from a naive "online first"):
 *  - LIVE (on-device Android SpeechRecognizer) runs DURING the PTT hold, so its
 *    result is ready at release — it is the fast path (₹0, works offline, <1s).
 *  - CLOUD (Worker-routed Groq Whisper -> BHASHINI) is the quality boost attempted
 *    ONLY when live produced nothing usable, guarded by a short timeout so the app
 *    never stalls (master plan: "online with short timeout, graceful fallback").
 *  - If neither yields a confident transcript, the app SPEAKS the retry prompt and
 *    never saves (flaw #5: low-confidence ASR must not hallucinate rupee amounts).
 *
 * Confidence normalization: some Android recognizers return negative/absent
 * confidence values while still producing good text — such results are treated as 0.9.
 */

import { CONFIDENCE_THRESHOLD } from '../engine/utteranceParser';
import type { CaptureOutcome, GatewayConfig, TranscriptResult, VoiceIo } from './types';

export { CONFIDENCE_THRESHOLD as CONFIDENCE_GATE };

export const DEFAULT_CLOUD_TIMEOUT_MS = 5500;

export function normalizeConfidence(c: number | undefined | null): number {
  if (c === undefined || c === null || !Number.isFinite(c) || c < 0) return 0.9;
  return Math.min(1, Math.max(0, c));
}

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ProcessCaptureArgs {
  io: VoiceIo;
  config: GatewayConfig;
  locale: string;
  liveResult: TranscriptResult | null;
  audioUri?: string;
  audioSha256?: string;
}

export async function processCapture(args: ProcessCaptureArgs): Promise<CaptureOutcome> {
  const { io, config, locale, liveResult, audioUri, audioSha256 } = args;

  const liveConfidence = liveResult ? normalizeConfidence(liveResult.confidence) : 0;
  if (liveResult && liveResult.text.trim().length > 0 && liveConfidence >= CONFIDENCE_THRESHOLD) {
    return {
      ok: true,
      transcript: liveResult.text.trim(),
      confidence: liveConfidence,
      source: 'LIVE',
      audioSha256,
    };
  }

  // Tier 1/2: cloud transcription of the recorded clip (Worker-routed; Phase 4 wires
  // the real Worker — until then workerConfigured is false and this is skipped).
  if (config.workerConfigured && audioUri) {
    const cloud = await withTimeout(io.transcribeFile(audioUri, locale), config.cloudTimeoutMs ?? DEFAULT_CLOUD_TIMEOUT_MS);
    if (cloud && cloud.text.trim().length > 0 && normalizeConfidence(cloud.confidence) >= CONFIDENCE_THRESHOLD) {
      return {
        ok: true,
        transcript: cloud.text.trim(),
        confidence: normalizeConfidence(cloud.confidence),
        source: 'CLOUD',
        audioSha256,
      };
    }
  }

  const transcript = liveResult?.text.trim() ?? '';
  return {
    ok: false,
    transcript,
    confidence: liveConfidence,
    source: 'NONE',
    audioSha256,
    reason: transcript.length > 0 ? 'LOW_CONFIDENCE' : 'NO_SPEECH',
  };
}
