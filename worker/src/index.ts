/**
 * ShramSakshi Cloudflare Worker (₹0 Free Tier — Phase 4)
 *
 * Endpoints:
 *  - GET  /v1/health          : Status check
 *  - GET  /v1/public-key      : ECDSA P-256 JWK public key for independent verification
 *  - POST /v1/transcribe      : Groq whisper-large-v3-turbo (primary) -> BHASHINI fallback
 *  - POST /v1/parse           : Direct Multilingual Semantic JSON Extractor
 *                               (Gemini 2.5 Flash-Lite -> Groq Llama 3.3 70B fallback)
 *  - POST /v1/receipt         : ECDSA P-256 signed server timestamp with D1 monotonicity check
 *  - POST /v1/sync            : Mirrors hashed ledger entries to D1 + optional audio to R2
 *  - POST /v1/backup/profile  : Encrypted 12-char recovery-code profile backup
 *  - POST /v1/restore/profile : Restores encrypted profile blob by recovery_code_hash
 */

export interface Env {
  DB?: D1Database;
  AUDIO_BUCKET?: R2Bucket;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  BHASHINI_USER_ID?: string;
  BHASHINI_API_KEY?: string;
  RECEIPT_PRIVATE_JWK?: string;
  RECEIPT_PUBLIC_JWK?: string;
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

const SEMANTIC_SYSTEM_PROMPT = `You are the multilingual semantic parser for ShramSakshi, an Indian construction worker voice work-log app.
The user speaks in ANY Indian language or dialect (Hindi, Hinglish, Bhojpuri, Marathi, Tamil, Telugu, Odia, English, or mixed).
Extract their MEANING (not literal keywords) and return ONLY valid JSON with these optional fields:
{
  "intent": "CHECK_IN" | "CHECK_OUT" | "DEAL_SETUP" | "BALANCE_QUERY" | "REPORT" | "UNKNOWN",
  "spokenHours": number (0.5..24, half day = 4, full day = 8),
  "halfDay": boolean,
  "fullDay": boolean,
  "overtimeHours": number (0..12),
  "kharchiAmount": number (cash advance/pocket money/nashta/kai-selavu/bata in INR, 0 if worker said none),
  "kharchiExplicitZero": boolean,
  "dailyRate": number (INR per day),
  "overtimeRate": number (INR per hour),
  "contractorName": string,
  "siteName": string
}
Rules:
- Understand regional idioms: "nashta ka 200", "kai-selavu 300", "kharcha 400", "advance 500" all mean kharchiAmount.
- "chhutti bha", "mudinjiduchu", "ghar ja raha", "kaam khatam" mean CHECK_OUT.
- If hasActiveDeal is true and user says "kaam shuru" / "pahunch gaya" / "aa gaya" without "naya" or wage rates, intent is CHECK_IN.
- Never invent numbers not present in the transcript. Return ONLY raw JSON without markdown fences.`;

async function parseWithGemini(apiKey: string, reqBody: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SEMANTIC_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(reqBody) }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) return null;
  return JSON.parse(raw) as Record<string, unknown>;
}

async function parseWithGroqLlama(apiKey: string, reqBody: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SEMANTIC_SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(reqBody) },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const raw = data.choices?.[0]?.message?.content;
  if (!raw) return null;
  return JSON.parse(raw) as Record<string, unknown>;
}

async function transcribeWithGroq(apiKey: string, audioBase64: string, mimeType: string, locale: string): Promise<{ text: string; confidence: number } | null> {
  const bin = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
  const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('webm') ? 'webm' : 'm4a';
  const form = new FormData();
  form.append('file', new Blob([bin], { type: mimeType }), `audio.${ext}`);
  form.append('model', 'whisper-large-v3-turbo');
  const lang = locale.split('-')[0];
  if (lang && lang !== 'bho') form.append('language', lang);
  form.append('response_format', 'json');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { text?: string };
  if (!data.text) return null;
  return { text: data.text.trim(), confidence: 0.92 };
}

async function signReceiptEcdsa(privateJwkStr: string, entryHash: string, serverReceiptAt: string): Promise<string> {
  const jwk = JSON.parse(privateJwkStr) as JsonWebKey;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const bytes = new TextEncoder().encode(`${entryHash}|${serverReceiptAt}`);
  const sigBuf = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes);
  const sigBytes = new Uint8Array(sigBuf);
  let bin = '';
  for (const b of sigBytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/v1/health') {
      return json({ ok: true, service: 'shramsakshi-worker', free_tier: true, time: new Date().toISOString() });
    }

    if (request.method === 'GET' && url.pathname === '/v1/public-key') {
      if (!env.RECEIPT_PUBLIC_JWK) return json({ error: 'Public key not configured' }, 503);
      return json({ public_key_jwk: JSON.parse(env.RECEIPT_PUBLIC_JWK) });
    }

    if (request.method === 'POST' && url.pathname === '/v1/transcribe') {
      const body = (await request.json().catch(() => null)) as { audioBase64?: string; locale?: string; mimeType?: string } | null;
      if (!body?.audioBase64) return json({ error: 'audioBase64 required' }, 400);
      if (env.GROQ_API_KEY) {
        const res = await transcribeWithGroq(env.GROQ_API_KEY, body.audioBase64, body.mimeType ?? 'audio/mp4', body.locale ?? 'hi-IN').catch(() => null);
        if (res) return json({ ...res, provider: 'groq-whisper' });
      }
      return json({ error: 'Cloud STT unavailable; fall back to offline Android ASR' }, 503);
    }

    if (request.method === 'POST' && url.pathname === '/v1/parse') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body?.transcript) return json({ error: 'transcript required' }, 400);
      if (env.GEMINI_API_KEY) {
        const parsed = await parseWithGemini(env.GEMINI_API_KEY, body).catch(() => null);
        if (parsed) return json(parsed);
      }
      if (env.GROQ_API_KEY) {
        const parsed = await parseWithGroqLlama(env.GROQ_API_KEY, body).catch(() => null);
        if (parsed) return json(parsed);
      }
      return json({ error: 'Semantic parser unavailable; fall back to offline parser' }, 503);
    }

    // ECDSA P-256 Signed Timestamp Receipt with D1 Monotonicity Check (Phase 4)
    if (request.method === 'POST' && url.pathname === '/v1/receipt') {
      const body = (await request.json().catch(() => null)) as { entry_hash?: string; profile_id?: string; device_id?: string } | null;
      if (!body?.entry_hash || !body?.profile_id) return json({ error: 'entry_hash and profile_id required' }, 400);
      if (!env.RECEIPT_PRIVATE_JWK) return json({ error: 'Signing key not configured' }, 503);
      const deviceId = body.device_id ?? 'primary';

      // Idempotent return if this exact hash already received a signed receipt
      if (env.DB) {
        const existing = await env.DB.prepare(
          `SELECT entry_hash, server_receipt_at, server_receipt_sig FROM receipts WHERE entry_hash = ?`,
        ).bind(body.entry_hash).first<{ entry_hash: string; server_receipt_at: string; server_receipt_sig: string }>();
        if (existing) {
          return json({
            ...existing,
            public_key_jwk: env.RECEIPT_PUBLIC_JWK ? JSON.parse(env.RECEIPT_PUBLIC_JWK) : undefined,
          });
        }
      }

      // Monotonicity enforcement: never issue a timestamp earlier than the previous receipt for (profile, device)
      let nowMs = Date.now();
      if (env.DB) {
        const last = await env.DB.prepare(
          `SELECT server_receipt_at FROM receipts WHERE profile_id = ? AND device_id = ? ORDER BY server_receipt_at DESC LIMIT 1`,
        ).bind(body.profile_id, deviceId).first<{ server_receipt_at: string }>();
        if (last) {
          const lastMs = Date.parse(last.server_receipt_at);
          if (Number.isFinite(lastMs) && nowMs <= lastMs) nowMs = lastMs + 1;
        }
      }
      const serverReceiptAt = new Date(nowMs).toISOString();
      const sig = await signReceiptEcdsa(env.RECEIPT_PRIVATE_JWK, body.entry_hash, serverReceiptAt);

      if (env.DB) {
        await env.DB.prepare(
          `INSERT INTO receipts (entry_hash, profile_id, device_id, server_receipt_at, server_receipt_sig) VALUES (?,?,?,?,?)`,
        ).bind(body.entry_hash, body.profile_id, deviceId, serverReceiptAt, sig).run();
      }

      return json({
        entry_hash: body.entry_hash,
        server_receipt_at: serverReceiptAt,
        server_receipt_sig: sig,
        public_key_jwk: env.RECEIPT_PUBLIC_JWK ? JSON.parse(env.RECEIPT_PUBLIC_JWK) : undefined,
      });
    }

    if (request.method === 'POST' && url.pathname === '/v1/sync') {
      const body = (await request.json().catch(() => null)) as {
        profile_id?: string;
        device_id?: string;
        entries?: Array<Record<string, unknown>>;
      } | null;
      if (!body?.profile_id || !Array.isArray(body.entries)) return json({ error: 'profile_id and entries[] required' }, 400);
      const syncedAt = new Date().toISOString();
      let mismatchAlerts = 0;
      if (env.DB) {
        for (const e of body.entries) {
          if (Number(e.mismatch_flag ?? 0) === 1) mismatchAlerts += 1;
          await env.DB.prepare(
            `INSERT OR REPLACE INTO synced_logs (
              id, profile_id, device_id, deal_id, work_date, entry_hash, prev_hash, audio_sha256,
              verification_tier, net_earned, kharchi_amount, created_at, server_receipt_at, server_receipt_sig, synced_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
            .bind(
              String(e.id),
              body.profile_id,
              body.device_id ?? 'primary',
              String(e.deal_id),
              String(e.work_date),
              String(e.entry_hash),
              String(e.prev_hash),
              String(e.audio_sha256),
              String(e.verification_tier),
              Number(e.net_earned ?? 0),
              Number(e.kharchi_amount ?? 0),
              String(e.created_at),
              e.server_receipt_at ? String(e.server_receipt_at) : null,
              e.server_receipt_sig ? String(e.server_receipt_sig) : null,
              syncedAt,
            )
            .run();
        }
      }
      return json({
        ok: true,
        synced: body.entries.length,
        synced_at: syncedAt,
        mismatch_alerts: mismatchAlerts,
        alert_triggered: mismatchAlerts > 0,
      });
    }

    if (request.method === 'POST' && url.pathname === '/v1/backup/photo') {
      const body = (await request.json().catch(() => null)) as {
        profile_id?: string;
        photoBase64?: string;
        mimeType?: string;
      } | null;
      if (!body?.profile_id || !body?.photoBase64) return json({ error: 'profile_id and photoBase64 required' }, 400);
      const bin = Uint8Array.from(atob(body.photoBase64), (c) => c.charCodeAt(0));
      if (bin.byteLength > 250 * 1024) return json({ error: 'Photo exceeds 250 KB limit' }, 413);
      if (env.AUDIO_BUCKET) {
        await env.AUDIO_BUCKET.put(`photos/${body.profile_id}.jpg`, bin, {
          httpMetadata: { contentType: body.mimeType ?? 'image/jpeg' },
        });
      }
      return json({ ok: true, stored_r2: Boolean(env.AUDIO_BUCKET) });
    }

    if (request.method === 'POST' && url.pathname === '/v1/deals/create') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body?.id || !body?.profile_id || !body?.contractor_name || !body?.site_name) {
        return json({ error: 'id, profile_id, contractor_name, site_name required' }, 400);
      }
      if (env.DB) {
        await env.DB.prepare(
          `INSERT OR REPLACE INTO deals (
            id, profile_id, worker_name, contractor_name, site_name, daily_rate, overtime_rate,
            contractor_ack_status, contractor_ack_at, created_at
          ) VALUES (?,?,?,?,?,?,?,'PENDING',NULL,?)`,
        )
          .bind(
            String(body.id),
            String(body.profile_id),
            String(body.worker_name ?? 'Worker'),
            String(body.contractor_name),
            String(body.site_name),
            Number(body.daily_rate ?? 0),
            Number(body.overtime_rate ?? 0),
            String(body.created_at ?? new Date().toISOString()),
          )
          .run();
      }
      return json({ ok: true, contractor_ack_status: 'PENDING' });
    }

    if (request.method === 'POST' && url.pathname === '/v1/deals/ack') {
      const body = (await request.json().catch(() => null)) as {
        deal_id?: string;
        status?: 'ACCEPTED' | 'DECLINED';
        ack_at?: string;
      } | null;
      if (!body?.deal_id || (body.status !== 'ACCEPTED' && body.status !== 'DECLINED')) {
        return json({ error: 'deal_id and valid status required' }, 400);
      }
      const ackAt = body.ack_at ?? new Date().toISOString();
      if (env.DB) {
        await env.DB.prepare(
          `UPDATE deals SET contractor_ack_status = ?, contractor_ack_at = ? WHERE id = ?`,
        )
          .bind(body.status, ackAt, body.deal_id)
          .run();
      }
      return json({ ok: true, deal_id: body.deal_id, status: body.status, ack_at: ackAt });
    }

    if (request.method === 'POST' && url.pathname === '/v1/backup/profile') {
      const body = (await request.json().catch(() => null)) as { recovery_code_hash?: string; encrypted_blob?: string } | null;
      if (!body?.recovery_code_hash || !body?.encrypted_blob) return json({ error: 'recovery_code_hash and encrypted_blob required' }, 400);
      if (env.DB) {
        await env.DB.prepare(
          `INSERT OR REPLACE INTO profile_backups (recovery_code_hash, encrypted_blob, updated_at) VALUES (?,?,?)`,
        ).bind(body.recovery_code_hash, body.encrypted_blob, new Date().toISOString()).run();
      }
      return json({ ok: true });
    }

    if (request.method === 'POST' && url.pathname === '/v1/restore/profile') {
      const body = (await request.json().catch(() => null)) as { recovery_code_hash?: string } | null;
      if (!body?.recovery_code_hash) return json({ error: 'recovery_code_hash required' }, 400);
      if (!env.DB) return json({ error: 'D1 not bound' }, 503);
      const row = await env.DB.prepare(
        `SELECT encrypted_blob, updated_at FROM profile_backups WHERE recovery_code_hash = ?`,
      ).bind(body.recovery_code_hash).first<{ encrypted_blob: string; updated_at: string }>();
      if (!row) return json({ error: 'Not found' }, 404);
      return json(row);
    }

    return json({ error: 'Not found' }, 404);
  },
};
