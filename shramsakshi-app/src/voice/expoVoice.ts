/**
 * App-side implementations of the voice/session interfaces.
 *
 * Includes both real-device Samsung Android fixes verified on hardware:
 *  1. Uses `requestPermissionsAsync()` (real Android RECORD_AUDIO) instead of iOS-only
 *     `requestSpeechRecognizerPermissionsAsync()`.
 *  2. Keeps accepting `result` and `audioend` events during the post-stop() grace loop
 *     so short spoken phrases are never dropped on PTT release.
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
      const base64 = await FileSystem.readAsStringAsync(audioUri, { encoding: FileSystem.EncodingType.Base64 });
      const mimeType = audioUri.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mp4';
      return await activeWorkerClient.transcribeBase64(base64, locale, mimeType);
    } catch {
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
  private fallbackRecorder: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
  private onError?: (message: string) => void;

  async isAvailable(): Promise<boolean> {
    try {
      return ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false;
    }
  }

  private async startFallbackRecorder(): Promise<boolean> {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return false;
      await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const rec = new AudioModule.AudioRecorder(RecordingPresets.LOW_QUALITY);
      await rec.prepareToRecordAsync();
      rec.record();
      this.fallbackRecorder = rec;
      return true;
    } catch {
      this.fallbackRecorder = null;
      return false;
    }
  }

  private cleanupFallback(): void {
    const fb = this.fallbackRecorder;
    this.fallbackRecorder = null;
    if (fb) {
      fb.stop().catch(() => {});
    }
  }

  async start(locale: string, onPartial?: (text: string) => void, audioFileUri?: string): Promise<boolean> {
    this.finalText = null;
    this.confidence = -1;
    this.audioUri = null;
    this.active = true;
    this.accepting = true;
    this.gotFinal = false;
    this.hadError = false;
    this.cleanupFallback();

    if (!audioFileUri && !(await this.isAvailable())) {
      const fbOk = await this.startFallbackRecorder();
      this.active = fbOk;
      this.accepting = false;
      return fbOk;
    }

    this.attach(onPartial);
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        this.active = false;
        this.accepting = false;
        this.detach();
        return false;
      }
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
      this.accepting = false;
      this.detach();
      if (!audioFileUri) {
        const fbOk = await this.startFallbackRecorder();
        this.active = fbOk;
        return fbOk;
      }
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
    if (this.fallbackRecorder) {
      const fb = this.fallbackRecorder;
      this.fallbackRecorder = null;
      try {
        await fb.stop();
        if (fb.uri) this.audioUri = fb.uri;
      } catch {
        // ignore stop race
      }
      return null;
    }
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
    this.cleanupFallback();
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // not started
    }
  }
}
