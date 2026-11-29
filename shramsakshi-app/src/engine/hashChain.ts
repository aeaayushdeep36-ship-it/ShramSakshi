/**
 * Capture-point tamper-evident hash chain (MASTER_PLAN §7.2).
 *
 *   entry_hash_n = SHA256(prev_hash || "|" || canonical_sorted_json(log_payload_n) || "|" || audio_sha256_n)
 *
 * - prev_hash for the first entry is "GENESIS".
 * - Any post-hoc edit to a past field breaks the chain from that entry onward and is
 *   reported by auditChain() with the exact first broken index.
 * - The chain is scoped per (profile_id, device_id) — see the Phase-1 investigation notes:
 *   a single global chain cannot support the multi-worker shared-phone mode promised by
 *   MASTER_PLAN flaw #8, and two devices appending to one chain would fork it.
 */

import { canonicalJson } from './canonicalJson';
import { sha256Text, webCryptoSha256, type Sha256Fn } from './crypto/sha256';

export const GENESIS = 'GENESIS';

/** Fields hashed into the payload for every sealed daily log. Extra fields are NOT hashed. */
export interface DailyLogChainFields {
  deal_id: string;
  work_date: string;
  checkin_at: string | null;
  checkout_at: string | null;
  spoken_hours: number;
  geofence_mins: number | null;
  half_day: number | boolean;
  overtime_hours: number;
  kharchi_amount: number;
  verification_tier: string;
  mismatch_flag: number | boolean;
  net_earned: number;
  raw_transcript: string;
}

/**
 * Canonical payload for one daily log. Booleans normalize to 0/1 and the field set is
 * fixed, so the same row always produces the same payload on any device or version.
 */
export function buildLogPayload(log: DailyLogChainFields): Record<string, unknown> {
  return {
    deal_id: log.deal_id,
    work_date: log.work_date,
    checkin_at: log.checkin_at,
    checkout_at: log.checkout_at,
    spoken_hours: log.spoken_hours,
    geofence_mins: log.geofence_mins,
    half_day: log.half_day ? 1 : 0,
    overtime_hours: log.overtime_hours,
    kharchi_amount: log.kharchi_amount,
    verification_tier: log.verification_tier,
    mismatch_flag: log.mismatch_flag ? 1 : 0,
    net_earned: log.net_earned,
    raw_transcript: log.raw_transcript,
  };
}

export async function computeEntryHash(
  prevHash: string,
  payload: Record<string, unknown>,
  audioSha256: string,
  sha256: Sha256Fn = webCryptoSha256,
): Promise<string> {
  return sha256Text(`${prevHash}|${canonicalJson(payload)}|${audioSha256}`, sha256);
}

export interface ChainEntry {
  /** 1-based position in the chain (first entry = 1). */
  seq: number;
  prev_hash: string;
  entry_hash: string;
  payload: Record<string, unknown>;
  audio_sha256: string;
}

export interface AuditResult {
  intact: boolean;
  /** Total entries audited. */
  entries: number;
  /** 0-based index of the first broken entry, or null when intact. */
  firstBrokenIndex: number | null;
  reason: string | null;
}

/**
 * Walks the chain and verifies both the linkage (prev_hash) and the content hash
 * (entry_hash) of every entry. The Python stress-test suite's assertion
 * "altering Day 2 kharchi by Rs.100 is caught at index 1" maps to firstBrokenIndex === 1.
 */
export async function auditChain(entries: ChainEntry[], sha256: Sha256Fn = webCryptoSha256): Promise<AuditResult> {
  let expectedPrev = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.prev_hash !== expectedPrev) {
      return {
        intact: false,
        entries: entries.length,
        firstBrokenIndex: i,
        reason: `prev_hash mismatch at index ${i}: expected ${expectedPrev.slice(0, 12)}…, got ${e.prev_hash.slice(0, 12)}…`,
      };
    }
    const recomputed = await computeEntryHash(e.prev_hash, e.payload, e.audio_sha256, sha256);
    if (recomputed !== e.entry_hash) {
      return {
        intact: false,
        entries: entries.length,
        firstBrokenIndex: i,
        reason: `entry_hash mismatch at index ${i}: payload does not match stored hash`,
      };
    }
    expectedPrev = e.entry_hash;
  }
  return { intact: true, entries: entries.length, firstBrokenIndex: null, reason: null };
}
