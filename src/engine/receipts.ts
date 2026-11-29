/**
 * Neutral server timestamp receipts (MASTER_PLAN §4/§7.1).
 *
 * The Cloudflare Worker signs `{entry_hash, server_receipt_at}` with an ECDSA P-256
 * private key; only the JWK public key ships in the APK. HMAC is deliberately avoided —
 * a shared secret in the app would let anyone forge receipts.
 *
 * Crypto is injectable: Node/Web/Workers provide Web Crypto natively; the RN app can
 * delegate verification to the Worker's /v1/verify endpoint (Hermes lacks Web Crypto).
 */

export interface ReceiptData {
  entry_hash: string;
  server_receipt_at: string; // ISO 8601
}

const receiptEncoder = new TextEncoder();

function receiptBytes(data: ReceiptData): Uint8Array {
  return receiptEncoder.encode(`${data.entry_hash}|${data.server_receipt_at}`);
}

export async function generateSigningKeyPair(): Promise<{ publicKeyJwk: JsonWebKey; privateKey: CryptoKey }> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  return { publicKeyJwk, privateKey: kp.privateKey };
}

export function createReceiptData(entryHash: string, serverReceiptAtIso: string): ReceiptData {
  return { entry_hash: entryHash, server_receipt_at: serverReceiptAtIso };
}

export async function signReceipt(data: ReceiptData, privateKey: CryptoKey): Promise<string> {
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, receiptBytes(data) as BufferSource);
  return toBase64(new Uint8Array(sig));
}

export async function verifyReceipt(data: ReceiptData, sigBase64: string, publicKeyJwk: JsonWebKey): Promise<boolean> {
  const key = await crypto.subtle.importKey('jwk', publicKeyJwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromBase64(sigBase64) as BufferSource, receiptBytes(data) as BufferSource);
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) {
    s += String.fromCharCode(b);
  }
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    out[i] = s.charCodeAt(i);
  }
  return out;
}
