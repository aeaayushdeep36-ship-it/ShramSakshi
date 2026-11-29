/**
 * App-side implementations of the voice/session interfaces.
 *
 * Speech recognition: `expo-speech-recognition` (actively maintained Expo module over
 * Android's SpeechRecognizer). The ORIGINAL choice, @react-native-voice/voice, is
 * unmaintained and incompatible with Gradle 9 (dead jcenter() reference, no
 * compileSdk) — it failed `gradlew assembleDebug` and was replaced.
 *
 * Evidence audio: the recognizer PERSISTS the recognition audio itself
 * (`recordingOptions.persist`) — the URI arrives on the `audioend` event. This
 * removes the MediaRecorder-vs-SpeechRecognizer mic conflict on budget OEMs
 * entirely: one mic consumer, one audio file, canonical SHA-256(base64) hash.
 */

import * as Speech from 'expo-speech';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {
  ExpoSpeechRecognitionModule,
  type ExpoSpeechRecognitionResultEvent,
  type ExpoSpeechRecognitionErrorEvent,
} from 'expo-speech-recognition';
import type { SecureKv } from '../session/secureKv';
import type { TranscriptResult, VoiceIo } from './types';

/** Documented audio_sha256 fallback when no persisted audio exists (recognizer unavailable). */
export const NO_AUDIO_SHA = 'no-audio-live-asr';

/** expo-secure-store-backed KV (values < 2048 bytes — session ids and codes only). */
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

/** expo-speech TTS (Tier-3 readback primary; BHASHINI polish routes through the Worker in Phase 4). */
export const expoVoiceIo: VoiceIo = {
  async transcribeFile() {
    // Worker not wired until Phase 4 — the gateway treats this as unavailable and
    // stays on the offline tier, which keeps every current device path ₹0.
    return null;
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

/** SHA-256 over a base64 string — matches webCryptoSha256(utf8(base64)) exactly. */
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

/**
 * Live on-device recognizer (Tier 3, guaranteed primary — ₹0, offline when the user
 * has downloaded the offline speech pack).
 */
export class LiveRecognizer {
  private finalText: string | null = null;
  private confidence = -1;
  private audioUri: string | null = null;
  private active = false;
  private subs: Sub[] = [];

  async isAvailable(): Promise<boolean> {
    try {
      return ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false; // Expo Go / unsupported device — gateway degrades gracefully
    }
  }

  /**
   * Starts recognition. In dev/demo builds an audio FILE can be fed through the
   * REAL Google RecognitionService via audioSource (Judge Demo Simulator seed,
   * MASTER_PLAN Phase 3) — production APKs never pass audioFileUri.
   */
  async start(locale: string, onPartial?: (text: string) => void, audioFileUri?: string): Promise<boolean> {
    this.finalText = null;
    this.confidence = -1;
    this.audioUri = null;
    this.active = true;
    this.attach(onPartial);
    try {
      await ExpoSpeechRecognitionModule.requestSpeechRecognizerPermissionsAsync();
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        interimResults: true,
        maxAlternatives: 3,
        ...(audioFileUri
          ? { audioSource: { uri: audioFileUri } }
          : { recordingOptions: { persist: true } }),
      });
      return true;
    } catch {
      this.active = false;
      this.detach();
      return false;
    }
  }

  private attach(onPartial?: (text: string) => void) {
    this.subs.push(
      ExpoSpeechRecognitionModule.addListener('result', (e: ExpoSpeechRecognitionResultEvent) => {
        if (!this.active) return;
        const r = e.results?.[0];
        if (r?.transcript) {
          this.finalText = r.transcript;
          // Partial results carry confidence -1 (unavailable); final results carry 0..1.
          if (e.isFinal && r.confidence >= 0) {
            this.confidence = r.confidence;
          }
          onPartial?.(r.transcript);
        }
      }),
      ExpoSpeechRecognitionModule.addListener('audioend', (e: { uri: string | null }) => {
        if (e.uri) this.audioUri = e.uri;
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e: ExpoSpeechRecognitionErrorEvent) => {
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

  private onError?: (message: string) => void;

  setOnError(fn: (message: string) => void): void {
    this.onError = fn;
  }

  /** Stops recognition and returns the transcript; audio URI via getAudioUri(). */
  async stop(): Promise<TranscriptResult | null> {
    if (!this.active) return null;
    this.active = false;
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // stop() can race with the recognizer finishing; buffered results are kept.
    }
    // Brief grace period for the final result + audioend delivery.
    for (let i = 0; i < 12 && (this.finalText === null || this.audioUri === null); i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    this.detach();
    if (this.finalText === null) return null;
    return { text: this.finalText, confidence: this.confidence, source: 'LIVE' };
  }

  /** Persisted recognition audio file (null when the recognizer produced none). */
  getAudioUri(): string | null {
    return this.audioUri;
  }

  destroy(): void {
    this.active = false;
    this.detach();
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // not started
    }
  }
}
