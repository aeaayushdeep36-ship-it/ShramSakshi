/**
 * App-side implementations of the voice/session interfaces.
 *
 * Samsung Android verified fixes (v1.1.2):
 *  1. SessionId guard — every `await` checks the guard so a stale session
 *     from a previous press can never restart after a permission dialog pause.
 *  2. expo-audio AudioRecorder as PRIMARY recorder for the online path —
 *     ExpoSpeechRecognitionModule is kept for offline fallback but runs
 *     WITHOUT `recordingOptions: { persist: true }` which broke Samsung One UI.
 *  3. Permission check-before-request — `getPermissionsAsync()` first; only
 *     calls `requestPermissionsAsync()` when permission is NOT yet granted; if
 *     a dialog had to be shown the start() returns false immediately so the
 *     ReactHost pause/resume cycle can never destroy a live recognizer.
 */

import * as Speech from 'expo-speech';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { AudioModule, RecordingPresets } from 'expo-audio';
import {
  ExpoSpeechRecognitionModule,
  type ExpoSpeechRecognitionResultEvent,
  type ExpoSpeechRecognitionErrorEvent,
} from 'expo-speech-recognition';
import type { SecureKv } from '../session/secureKv';
import type { TranscriptResult, VoiceIo } from './types';
import type { WorkerClient } from './workerClient';

export const NO_AUDIO_SHA = 'no-audio-live-asr';

let activeWorkerClient: WorkerClient | null = null;
export function setActiveWorkerClient(client: WorkerClient | null): void {
  activeWorkerClient = client;
}

export const expoKv: SecureKv = {
  async get(key) {
    return SecureStore.getItemAsync(key);
  },
  async set(key, value) {
    await SecureStore.setItemAsync(key, value);
  },
  async del(key) {
    await SecureStore.deleteItemAsync(key);
  },
};

export const expoVoiceIo: VoiceIo = {
  async transcribeFile(audioUri, locale) {
    if (!activeWorkerClient?.enabled) return null;
    try {
      // Normalize URI — some devices emit bare paths without file:// scheme
      const normalized =
        audioUri.startsWith('file://') || audioUri.startsWith('content://')
          ? audioUri
          : `file://${audioUri}`;
      const base64 = await FileSystem.readAsStringAsync(normalized, {
        encoding: FileSystem.EncodingType.Base64,
      });
      if (!base64 || base64.length < 200) {
        console.warn('[ShramSakshiVoice] Empty/too-short audio capture', {
          normalized,
          len: base64?.length ?? 0,
        });
        return null;
      }
      const lower = normalized.toLowerCase();
      const mimeType = lower.endsWith('.wav')
        ? 'audio/wav'
        : lower.endsWith('.webm')
        ? 'audio/webm'
        : 'audio/mp4';
      return await activeWorkerClient.transcribeBase64(base64, locale, mimeType);
    } catch (err) {
      console.warn('[ShramSakshiVoice] transcribeFile failed', err);
      return null;
    }
  },
  async speak(text, ttsLocale) {
    Speech.speak(text, { language: ttsLocale, rate: 0.95 });
  },
  async stopSpeaking() {
    Speech.stop();
  },
  nowMs() {
    return Date.now();
  },
};

export async function sha256Base64(base64: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, base64);
}

export async function sha256TextExpo(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
}

export async function randomUuid(): Promise<string> {
  return Crypto.randomUUID();
}

type Sub = { remove(): void };

export class LiveRecognizer {
  private finalText: string | null = null;
  private confidence = -1;
  private audioUri: string | null = null;
  private active = false;
  private accepting = false;
  private gotFinal = false;
  private hadError = false;
  private subs: Sub[] = [];
  /** Primary AudioRecorder (online path). */
  private primaryRecorder: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
  /** Timestamp when primary recorder started, for short-tap guard. */
  private startedAtMs = 0;
  private onError?: (message: string) => void;
  /** Monotonically incrementing session counter — prevents stale async callbacks. */
  private sessionId = 0;

  async isAvailable(): Promise<boolean> {
    try {
      return ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false;
    }
  }

  private cleanupPrimary(): void {
    const pr = this.primaryRecorder;
    this.primaryRecorder = null;
    if (pr) {
      pr.stop().catch(() => {});
    }
  }

  async start(locale: string, onPartial?: (text: string) => void, audioFileUri?: string): Promise<boolean> {
    // Increment session so any in-flight start() from a previous press becomes stale.
    const mySession = ++this.sessionId;

    this.finalText = null;
    this.confidence = -1;
    this.audioUri = null;
    this.active = true;
    this.accepting = true;
    this.gotFinal = false;
    this.hadError = false;
    this.cleanupPrimary();
    this.attach(onPartial);

    // ── Permission: check first, only request if needed ──────────────────────
    try {
      const existing = await ExpoSpeechRecognitionModule.getPermissionsAsync();
      if (mySession !== this.sessionId || !this.active) {
        this.accepting = false;
        this.detach();
        return false;
      }
      if (!existing.granted) {
        const requested = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
        // A dialog was shown — ReactHost will have paused; bail out immediately.
        if (mySession !== this.sessionId || !this.active) {
          this.accepting = false;
          this.detach();
          return false;
        }
        if (!requested.granted) {
          this.active = false;
          this.accepting = false;
          this.detach();
          return false;
        }
      }
    } catch {
      // If permission APIs are unavailable (simulator/Jest) fall through.
    }

    if (mySession !== this.sessionId || !this.active) {
      this.accepting = false;
      this.detach();
      return false;
    }

    // ── Online path: expo-audio AudioRecorder as PRIMARY ─────────────────────
    if (activeWorkerClient?.enabled && !audioFileUri) {
      try {
        // Check mic permission without showing a dialog first.
        const micPerm = await AudioModule.getRecordingPermissionsAsync();
        if (mySession !== this.sessionId || !this.active) {
          this.accepting = false;
          this.detach();
          return false;
        }
        if (!micPerm.granted) {
          const requested = await AudioModule.requestRecordingPermissionsAsync();
          // Dialog was shown — bail out.
          if (mySession !== this.sessionId || !this.active) {
            this.accepting = false;
            this.detach();
            return false;
          }
          if (!requested.granted) {
            this.active = false;
            this.accepting = false;
            this.detach();
            return false;
          }
        }

        await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        if (mySession !== this.sessionId || !this.active) {
          this.accepting = false;
          this.detach();
          return false;
        }

        const rec = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
        await rec.prepareToRecordAsync();
        if (mySession !== this.sessionId || !this.active) {
          rec.stop().catch(() => {});
          this.accepting = false;
          this.detach();
          return false;
        }
        rec.record();
        this.startedAtMs = Date.now();
        this.primaryRecorder = rec;
        return true;
      } catch (err) {
        console.warn('[ShramSakshiVoice] Primary AudioRecorder failed, falling through to offline', err);
        this.cleanupPrimary();
        // Fall through to offline ESR path below.
      }
    }

    if (mySession !== this.sessionId || !this.active) {
      this.accepting = false;
      this.detach();
      return false;
    }

    // ── Offline / fallback path: ExpoSpeechRecognitionModule ─────────────────
    // Note: NO `recordingOptions: { persist: true }` — it breaks Samsung One UI audio piping.
    try {
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        interimResults: true,
        maxAlternatives: 3,
        ...(audioFileUri ? { audioSource: { uri: audioFileUri } } : {}),
      });
      return true;
    } catch {
      this.accepting = false;
      this.detach();
      this.active = false;
      return false;
    }
  }

  private attach(onPartial?: (text: string) => void) {
    this.subs.push(
      ExpoSpeechRecognitionModule.addListener('result', (e: ExpoSpeechRecognitionResultEvent) => {
        if (!this.accepting) return;
        const r = e.results?.[0];
        if (r?.transcript) {
          this.finalText = r.transcript;
          if (e.isFinal) {
            this.gotFinal = true;
            if (r.confidence >= 0) this.confidence = r.confidence;
          }
          onPartial?.(r.transcript);
        }
      }),
      ExpoSpeechRecognitionModule.addListener('audioend', (e: { uri: string | null }) => {
        if (e.uri) this.audioUri = e.uri;
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e: ExpoSpeechRecognitionErrorEvent) => {
        this.hadError = true;
        this.onError?.(e.message ?? e.error ?? 'speech_error');
      }),
    );
  }

  private detach(): void {
    for (const s of this.subs) {
      try {
        s.remove();
      } catch {
        // already removed
      }
    }
    this.subs = [];
  }

  setOnError(fn: (message: string) => void): void {
    this.onError = fn;
  }

  async stop(): Promise<TranscriptResult | null> {
    if (!this.active) return null;
    this.active = false;

    // ── Primary AudioRecorder stop (online path) ──────────────────────────────
    if (this.primaryRecorder) {
      const pr = this.primaryRecorder;
      this.primaryRecorder = null;
      try {
        // Short-tap guard: discard clips shorter than 250 ms (accidental taps).
        if (Date.now() - this.startedAtMs < 250) {
          pr.stop().catch(() => {});
          this.accepting = false;
          this.detach();
          return null;
        }
        await pr.stop();
        if (pr.uri) this.audioUri = pr.uri;
      } catch {
        // ignore stop race
      }
      this.accepting = false;
      this.detach();
      // Return null — processCapture() will read audioUri via getAudioUri() and
      // send it to Groq Whisper via transcribeFile().
      return null;
    }

    // ── Offline ESR stop ──────────────────────────────────────────────────────
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // stop() can race with recognizer finishing; buffered results are kept.
    }
    try {
      for (let i = 0; i < 30 && (!this.gotFinal || this.audioUri === null); i++) {
        if (this.hadError && i >= 6) break;
        await new Promise((r) => setTimeout(r, 50));
      }
    } finally {
      this.accepting = false;
      this.detach();
    }
    if (this.finalText === null) return null;
    return { text: this.finalText, confidence: this.confidence, source: 'LIVE' };
  }

  getAudioUri(): string | null {
    return this.audioUri;
  }

  destroy(): void {
    this.active = false;
    this.accepting = false;
    this.detach();
    this.cleanupPrimary();
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // not started
    }
  }
}
