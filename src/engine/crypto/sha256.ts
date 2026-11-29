/**
 * Pluggable SHA-256. The engine never imports a runtime directly:
 *  - Node / browsers / Cloudflare Workers: Web Crypto (`webCryptoSha256`).
 *  - React Native (Hermes): inject `expo-crypto`'s digest via `Sha256Fn`.
 */

export type Sha256Fn = (data: Uint8Array) => Promise<string>;

const textEncoder = new TextEncoder();

/** Default SHA-256 via Web Crypto (available in Node >= 20, browsers, Workers). */
export const webCryptoSha256: Sha256Fn = async (data) => {
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
};

export function utf8Bytes(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export async function sha256Text(text: string, sha256: Sha256Fn = webCryptoSha256): Promise<string> {
  return sha256(utf8Bytes(text));
}
