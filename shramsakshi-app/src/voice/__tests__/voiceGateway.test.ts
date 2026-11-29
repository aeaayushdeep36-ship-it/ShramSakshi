import { processCapture, normalizeConfidence, DEFAULT_CLOUD_TIMEOUT_MS } from '../voiceGateway';
import type { VoiceIo, TranscriptResult } from '../types';

const live = (text: string, confidence: number): TranscriptResult => ({ text, confidence, source: 'LIVE' });

function makeIo(overrides: Partial<VoiceIo> = {}): VoiceIo & { transcribeCalls: number } {
  const io: VoiceIo & { transcribeCalls: number } = {
    transcribeCalls: 0,
    async transcribeFile(uri, locale) {
      io.transcribeCalls += 1;
      return overrides.transcribeFile ? overrides.transcribeFile(uri, locale) : null;
    },
    async speak() {},
    async stopSpeaking() {},
    nowMs: () => Date.now(),
  };
  return io;
}

describe('3-tier voice cascade (voiceGateway)', () => {
  test('Tier-3 fast path: confident live transcript wins, no cloud call, ₹0', async () => {
    const io = makeIo();
    const out = await processCapture({
      io,
      config: { workerConfigured: true },
      locale: 'hi-IN',
      liveResult: live('aath ghante teen sau kharchi', 0.92),
      audioUri: 'file://a.m4a',
      audioSha256: 'sha-live',
    });
    expect(out).toMatchObject({ ok: true, transcript: 'aath ghante teen sau kharchi', source: 'LIVE', audioSha256: 'sha-live' });
    expect(io.transcribeCalls).toBe(0);
  });

  test('cloud quality boost only when live failed, within timeout', async () => {
    const io = makeIo({
      transcribeFile: async () => live('aath ghante teen sau kharchi', 0.97),
    });
    const out = await processCapture({
      io,
      config: { workerConfigured: true },
      locale: 'hi-IN',
      liveResult: null,
      audioUri: 'file://a.m4a',
    });
    expect(out).toMatchObject({ ok: true, source: 'CLOUD', transcript: 'aath ghante teen sau kharchi' });
    expect(io.transcribeCalls).toBe(1);
  });

  test('cloud not attempted when Worker is not configured (pure offline path)', async () => {
    const io = makeIo();
    const out = await processCapture({
      io,
      config: { workerConfigured: false },
      locale: 'hi-IN',
      liveResult: null,
      audioUri: 'file://a.m4a',
    });
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('NO_SPEECH');
    expect(io.transcribeCalls).toBe(0);
  });

  test('cloud failure/timeout falls through to honest failure (never fabricates)', async () => {
    const io = makeIo({ transcribeFile: async () => null });
    const out = await processCapture({
      io,
      config: { workerConfigured: true, cloudTimeoutMs: 20 },
      locale: 'hi-IN',
      liveResult: null,
      audioUri: 'file://a.m4a',
    });
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('NO_SPEECH');
  });

  test('live text below the 0.65 gate blocks saving (flaw #5: no hallucinated rupees)', async () => {
    const io = makeIo({ transcribeFile: async () => null });
    const out = await processCapture({
      io,
      config: { workerConfigured: false },
      locale: 'hi-IN',
      liveResult: live('saat sau rupaye', 0.42),
    });
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('LOW_CONFIDENCE');
    expect(out.transcript).toBe('saat sau rupaye'); // shown to worker, NOT saved
  });

  test('missing/negative Android confidence normalizes to 0.9 (text present = usable)', async () => {
    expect(normalizeConfidence(undefined)).toBe(0.9);
    expect(normalizeConfidence(-1)).toBe(0.9);
    expect(normalizeConfidence(0.3)).toBe(0.3);
    const io = makeIo();
    const out = await processCapture({
      io,
      config: { workerConfigured: false },
      locale: 'hi-IN',
      liveResult: live('pahunch gaya', -1),
    });
    expect(out.ok).toBe(true);
    expect(out.confidence).toBe(0.9);
  });

  test('cloud timeout uses the configured short budget (never stalls the app)', async () => {
    const io = makeIo({
      transcribeFile: () => new Promise<TranscriptResult>(() => {}), // hangs forever
    });
    const started = Date.now();
    const out = await processCapture({
      io,
      config: { workerConfigured: true, cloudTimeoutMs: 50 },
      locale: 'hi-IN',
      liveResult: null,
      audioUri: 'file://a.m4a',
    });
    expect(Date.now() - started).toBeLessThan(DEFAULT_CLOUD_TIMEOUT_MS);
    expect(out.ok).toBe(false);
  });
});
