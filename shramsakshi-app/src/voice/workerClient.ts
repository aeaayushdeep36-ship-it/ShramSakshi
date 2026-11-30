/**
 * Cloudflare Worker API client (₹0 free tier — Phase 4).
 *
 * Zero API keys ever ship inside the APK:
 *  - POST /v1/transcribe  -> Groq whisper-large-v3-turbo -> BHASHINI ASR
 *  - POST /v1/parse       -> Gemini Flash-Lite / Groq Llama strict-JSON semantic extractor
 *  - POST /v1/receipt     -> ECDSA P-256 signed server timestamp receipt (monotonicity checked)
 *  - POST /v1/sync        -> D1 hashed ledger mirror + optional R2 audio backup
 *  - POST /v1/backup/profile & /v1/restore/profile -> 12-char recovery-code encrypted backup
 */

import type { RawSemanticPayload, SemanticParseRequest } from '../engine/semanticParser';
import type { TranscriptResult } from './types';

export interface ServerReceiptResponse {
  entry_hash: string;
  server_receipt_at: string;
  server_receipt_sig: string;
  public_key_jwk?: JsonWebKey;
}

export class WorkerClient {
  constructor(private readonly baseUrl: string) {}

  get enabled(): boolean {
    return /^https?:\/\/.+/.test(this.baseUrl.trim());
  }

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}${path}`;
  }

  async transcribeBase64(audioBase64: string, locale: string, mimeType = 'audio/mp4'): Promise<TranscriptResult | null> {
    if (!this.enabled) return null;
    try {
      const res = await fetch(this.url('/v1/transcribe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, locale, mimeType }),
      });
      if (!res.ok) {
        console.warn('[ShramSakshiVoice] /v1/transcribe HTTP error', res.status, await res.text().catch(() => ''));
        return null;
      }
      const data = (await res.json()) as { text?: string; confidence?: number };
      if (!data.text) return null;
      return { text: data.text, confidence: typeof data.confidence === 'number' ? data.confidence : 0.9, source: 'CLOUD' };
    } catch {
      return null;
    }
  }

  async parseSemantic(req: SemanticParseRequest): Promise<RawSemanticPayload | null> {
    if (!this.enabled) return null;
    try {
      const res = await fetch(this.url('/v1/parse'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      });
      if (!res.ok) {
        console.warn('[ShramSakshiVoice] /v1/transcribe HTTP error', res.status, await res.text().catch(() => ''));
        return null;
      }
      return (await res.json()) as RawSemanticPayload;
    } catch {
      return null;
    }
  }

  async requestReceipt(entryHash: string, profileId: string, deviceId: string): Promise<ServerReceiptResponse | null> {
    if (!this.enabled) return null;
    try {
      const res = await fetch(this.url('/v1/receipt'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entry_hash: entryHash, profile_id: profileId, device_id: deviceId }),
      });
      if (!res.ok) {
        console.warn('[ShramSakshiVoice] /v1/transcribe HTTP error', res.status, await res.text().catch(() => ''));
        return null;
      }
      const data = (await res.json()) as ServerReceiptResponse;
      if (!data.server_receipt_at || !data.server_receipt_sig) return null;
      return data;
    } catch {
      return null;
    }
  }

  async syncEntries(payload: {
    profile_id: string;
    device_id: string;
    entries: Array<{
      id: string;
      deal_id: string;
      work_date: string;
      entry_hash: string;
      prev_hash: string;
      audio_sha256: string;
      verification_tier: string;
      mismatch_flag?: number;
      net_earned: number;
      kharchi_amount: number;
      created_at: string;
      server_receipt_at?: string | null;
      server_receipt_sig?: string | null;
    }>;
  }): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(this.url('/v1/sync'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async backupPhoto(profileId: string, photoBase64: string, mimeType = 'image/jpeg'): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(this.url('/v1/backup/photo'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile_id: profileId, photoBase64, mimeType }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async createDealRemote(payload: {
    id: string;
    profile_id: string;
    worker_name: string;
    contractor_name: string;
    site_name: string;
    daily_rate: number;
    overtime_rate: number;
    created_at: string;
  }): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(this.url('/v1/deals/create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async ackDealRemote(dealId: string, status: 'ACCEPTED' | 'DECLINED', ackAt: string): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(this.url('/v1/deals/ack'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deal_id: dealId, status, ack_at: ackAt }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
