/** Voice pipeline interfaces — dependency-injected so the cascade is Jest-testable. */

export type TranscriptSource = 'LIVE' | 'CLOUD' | 'NONE';

export interface TranscriptResult {
  text: string;
  /** 0..1; may be missing from some Android recognizers — callers normalize. */
  confidence: number;
  source: TranscriptSource;
}

/** Implemented by the app with @react-native-voice/voice + Worker fetch + expo-speech. */
export interface VoiceIo {
  /** Worker-routed file transcription (Groq Whisper -> BHASHINI). Null on failure/timeout. */
  transcribeFile(audioUri: string, locale: string): Promise<TranscriptResult | null>;
  speak(text: string, ttsLocale: string): Promise<void>;
  stopSpeaking(): Promise<void>;
  nowMs(): number;
}

export interface GatewayConfig {
  /** True only when a Worker base URL is configured (Phase 4 wires the real one). */
  workerConfigured: boolean;
  cloudTimeoutMs?: number;
}

export type CaptureReason = 'NO_SPEECH' | 'LOW_CONFIDENCE' | 'MIC_DENIED';

export interface CaptureOutcome {
  ok: boolean;
  transcript: string;
  confidence: number;
  source: TranscriptSource;
  /** SHA-256 over the base64 encoding of the audio file — canonical, cross-device stable. */
  audioSha256?: string;
  reason?: CaptureReason;
}
