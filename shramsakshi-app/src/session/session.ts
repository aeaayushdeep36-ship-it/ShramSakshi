/**
 * Session + recovery-code logic (framework-free; SecureKv injected).
 *
 * MASTER_PLAN §8.0 session persistence:
 *  - active profile id lives in SecureStore (Android Keystore) — the app never asks
 *    the worker to sign in twice; nothing ever "expires".
 *  - a 12-char recovery code (unambiguous alphabet, shown ONCE at onboarding) is
 *    stored only as its SHA-256 hash; entering it on a fresh install restores the
 *    profile locally. Cloud restore via the Worker lands in Phase 4.
 */

import { sha256Text, webCryptoSha256, type Sha256Fn } from '../engine/crypto/sha256';
import type { SecureKv } from './secureKv';

export const SESSION_KEY = 'active_profile_id';
export const LANGUAGE_KEY = 'app_language';
export const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1
export const RECOVERY_LENGTH = 12;

/** Uniform-random index picker; defaults to crypto-grade randomness. */
export type RandomIndex = (maxExclusive: number) => number;

export function generateRecoveryCode(rand: RandomIndex = cryptoRandomIndex): string {
  let out = '';
  for (let i = 0; i < RECOVERY_LENGTH; i++) {
    out += RECOVERY_ALPHABET[rand(RECOVERY_ALPHABET.length)];
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

/** Crypto-grade default random. Modulo bias over 32 symbols is ~1.5e-8 — irrelevant for a 12-char code. */
export function cryptoRandomIndex(maxExclusive: number): number {
  const bytes = new Uint8Array(4);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    // Hermes has no Web Crypto — fall back to expo-crypto (lazy require keeps this
    // module framework-free for Jest, which always takes the Web Crypto branch).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getRandomBytes } = require('expo-crypto') as { getRandomBytes: (n: number) => Uint8Array };
    bytes.set(getRandomBytes(4));
  }
  const v = bytes[0]! * 16777216 + bytes[1]! * 65536 + bytes[2]! * 256 + bytes[3]!;
  return v % maxExclusive;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function hashRecoveryCode(code: string, sha256: Sha256Fn = webCryptoSha256): Promise<string> {
  return sha256Text(`shramsakshi-recovery:${normalizeRecoveryCode(code)}`, sha256);
}

export async function setActiveProfileId(kv: SecureKv, profileId: string): Promise<void> {
  await kv.set(SESSION_KEY, profileId);
}

export async function getActiveProfileId(kv: SecureKv): Promise<string | null> {
  return kv.get(SESSION_KEY);
}

export async function clearSession(kv: SecureKv): Promise<void> {
  await kv.del(SESSION_KEY);
}

/** Finds the profile matching a recovery code and returns its id, or null. */
export async function matchRecoveryCode(
  profileHashes: Array<{ id: string; recovery_code_hash: string | null }>,
  code: string,
  sha256: Sha256Fn = webCryptoSha256,
): Promise<string | null> {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== RECOVERY_LENGTH) return null;
  const hash = await hashRecoveryCode(code, sha256);
  const hit = profileHashes.find((p) => p.recovery_code_hash === hash);
  return hit?.id ?? null;
}
