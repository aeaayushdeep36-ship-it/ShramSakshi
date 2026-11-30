/**
 * Typed repository over any async SQLite driver.
 *
 * The driver interface is intentionally tiny so the same repository runs on:
 *  - expo-sqlite (app),
 *  - node:sqlite (Jest tests + local tooling),
 *  - Cloudflare D1 (server mirror, Phase 4).
 */

import {
  auditChain,
  buildLogPayload,
  computeEntryHash,
  GENESIS,
  type ChainEntry,
  type AuditResult,
} from '../engine/hashChain';
import { classifyDayLog, type ClassifyResult, type GeoPoint } from '../engine/geofenceVerifier';
import { computeDayPay, type DealLike } from '../engine/ledgerMath';
import { isEditable, sealAt, UNDO_WINDOW_MS } from '../engine/undoGuard';
import { round2, localDateStr } from '../engine/util';
import type { Sha256Fn } from '../engine/crypto/sha256';

export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: unknown[]): Promise<void>;
  get<T = unknown>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = unknown>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface DailyLogRow {
  id: string;
  profile_id: string;
  deal_id: string;
  work_date: string;
  checkin_at: string | null;
  checkin_lat: number | null;
  checkin_lon: number | null;
  checkout_at: string | null;
  checkout_lat: number | null;
  checkout_lon: number | null;
  spoken_hours: number;
  geofence_mins: number | null;
  half_day: number;
  overtime_hours: number;
  kharchi_amount: number;
  kharchi_source: 'WORKER' | 'CONTRACTOR';
  kharchi_confirmed: number;
  kharchi_confirmed_at: string | null;
  net_earned: number;
  verification_tier: string;
  mismatch_flag: number;
  half_day_prompt: number;
  peer_witness_audio_uri: string | null;
  peer_witness_sha256: string | null;
  raw_transcript: string;
  audio_uri: string | null;
  audio_sha256: string;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
  locked_at: string | null;
  device_id: string;
  contractor_review_status: string;
  contractor_reviewed_at: string | null;
  server_receipt_at: string | null;
  server_receipt_sig: string | null;
  synced_at: string | null;
  seq: number; // rowid — chain order for the (profile, device) scope
}

/**
 * DPDP Rules 2025 asymmetric privacy projection for the Contractor Dashboard.
 * Strictly omits raw GPS coordinates, private transcripts, audio URIs, peer witness
 * recordings, and other contractors' sites.
 */
export interface ContractorSafeLogRow {
  id: string;
  worker_name: string;
  worker_trade: string | null;
  deal_id: string;
  site_name: string;
  contractor_name: string;
  work_date: string;
  checkin_at: string | null;
  checkout_at: string | null;
  spoken_hours: number;
  geofence_mins: number | null;
  half_day: number;
  overtime_hours: number;
  kharchi_amount: number;
  kharchi_source: 'WORKER' | 'CONTRACTOR';
  kharchi_confirmed: number;
  net_earned: number;
  verification_tier: string;
  mismatch_flag: number;
  contractor_review_status: string;
  contractor_reviewed_at: string | null;
}

export interface DealRow extends DealLike {
  id: string;
  profile_id: string;
  contractor_phone: string | null;
  site_lat: number;
  site_lon: number;
  site_radius_m: number;
  payout_cycle: string;
  audio_uri: string | null;
  audio_sha256: string | null;
  created_at: string;
  server_receipt_at: string | null;
  server_receipt_sig: string | null;
  contractor_ack_status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'PRIVATE_ONLY';
  contractor_ack_at?: string | null;
}

export class DuplicateDayError extends Error {
  constructor(dealId: string, workDate: string) {
    super(`A log for deal ${dealId} on ${workDate} already exists`);
    this.name = 'DuplicateDayError';
  }
}

export class SealedEntryError extends Error {
  constructor(id: string) {
    super(`Entry ${id} is sealed (10-minute undo window closed)`);
    this.name = 'SealedEntryError';
  }
}

export class CheckoutExistsError extends Error {
  constructor(id: string) {
    super(`Entry ${id} already has a checkout anchor`);
    this.name = 'CheckoutExistsError';
  }
}

export class WrongDayError extends Error {
  constructor(expected: string, got: string) {
    super(`Checkout must land on the entry's work_date (${expected}), got ${got}`);
    this.name = 'WrongDayError';
  }
}

export interface NewLogInput {
  id: string;
  profile_id: string;
  deal_id: string;
  work_date: string;
  checkin: { at: string; point: GeoPoint };
  checkout?: { at: string; point?: GeoPoint };
  spoken_hours: number;
  half_day?: boolean;
  overtime_hours?: number;
  kharchi_amount?: number;
  kharchi_source?: 'WORKER' | 'CONTRACTOR';
  kharchi_confirmed?: boolean;
  peer_witness?: boolean;
  peer_witness_audio_uri?: string;
  peer_witness_sha256?: string;
  raw_transcript: string;
  audio_uri?: string;
  audio_sha256: string;
  created_at: string;
  device_id?: string;
}

const INSERT_LOG_SQL = `INSERT INTO daily_logs (
  id, profile_id, deal_id, work_date, checkin_at, checkin_lat, checkin_lon,
  checkout_at, checkout_lat, checkout_lon, spoken_hours, geofence_mins,
  half_day, overtime_hours, kharchi_amount, kharchi_source, kharchi_confirmed,
  net_earned, verification_tier, mismatch_flag, half_day_prompt,
  peer_witness_audio_uri, peer_witness_sha256, raw_transcript, audio_uri, audio_sha256,
  prev_hash, entry_hash, created_at, locked_at, device_id, contractor_review_status
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;

export async function insertDailyLog(db: SqlDriver, input: NewLogInput, sha256: Sha256Fn): Promise<DailyLogRow> {
  const deal = await getDeal(db, input.deal_id);
  if (!deal) throw new ReferenceError(`Unknown deal ${input.deal_id}`);
  if (!input.deal_id || !input.work_date || !input.raw_transcript || !input.audio_sha256) {
    throw new TypeError('insertDailyLog: deal_id, work_date, raw_transcript and audio_sha256 are required');
  }
  if (!Number.isFinite(input.spoken_hours) || input.spoken_hours <= 0 || input.spoken_hours > 24) {
    throw new TypeError(`insertDailyLog: spoken_hours must be in (0, 24], got ${input.spoken_hours}`);
  }
  if (input.overtime_hours !== undefined && (!Number.isFinite(input.overtime_hours) || input.overtime_hours < 0 || input.overtime_hours > 24)) {
    throw new TypeError(`insertDailyLog: overtime_hours must be in [0, 24], got ${input.overtime_hours}`);
  }
  if (input.kharchi_amount !== undefined && (!Number.isFinite(input.kharchi_amount) || input.kharchi_amount < 0)) {
    throw new TypeError(`insertDailyLog: kharchi_amount must be >= 0, got ${input.kharchi_amount}`);
  }

  const deviceId = input.device_id ?? 'primary';
  const classification = classifyDayLog({
    checkin: input.checkin,
    checkout: input.checkout,
    spokenHours: input.spoken_hours,
    peerWitness: input.peer_witness,
    site: { lat: deal.site_lat, lon: deal.site_lon },
    siteRadiusM: deal.site_radius_m,
  });

  const overtimeHours = input.overtime_hours ?? 0;
  const kharchiAmount = input.kharchi_amount ?? 0;
  const netEarned = computeDayPay(
    {
      deal_id: input.deal_id,
      work_date: input.work_date,
      half_day: input.half_day ? 1 : 0,
      overtime_hours: overtimeHours,
      kharchi_amount: kharchiAmount,
      verification_tier: classification.tier,
    },
    deal,
  );

  const last = await db.get<{ entry_hash: string }>(
    `SELECT entry_hash FROM daily_logs WHERE profile_id = ? AND device_id = ? ORDER BY rowid DESC LIMIT 1`,
    [input.profile_id, deviceId],
  );
  const prevHash = last?.entry_hash ?? GENESIS;

  const payload = buildLogPayload({
    deal_id: input.deal_id,
    work_date: input.work_date,
    checkin_at: input.checkin.at,
    checkout_at: input.checkout?.at ?? null,
    spoken_hours: input.spoken_hours,
    geofence_mins: classification.geofenceMins,
    half_day: input.half_day ? 1 : 0,
    overtime_hours: overtimeHours,
    kharchi_amount: kharchiAmount,
    verification_tier: classification.tier,
    mismatch_flag: classification.mismatchFlag,
    net_earned: netEarned,
    raw_transcript: input.raw_transcript,
  });
  const entryHash = await computeEntryHash(prevHash, payload, input.audio_sha256, sha256);

  const contractorReviewStatus = 'PENDING';
  try {
    await db.run(INSERT_LOG_SQL, [
      input.id,
      input.profile_id,
      input.deal_id,
      input.work_date,
      input.checkin.at,
      input.checkin.point.lat,
      input.checkin.point.lon,
      input.checkout?.at ?? null,
      input.checkout?.point?.lat ?? null,
      input.checkout?.point?.lon ?? null,
      input.spoken_hours,
      classification.geofenceMins,
      input.half_day ? 1 : 0,
      overtimeHours,
      kharchiAmount,
      input.kharchi_source ?? 'WORKER',
      input.kharchi_source === 'CONTRACTOR' ? (input.kharchi_confirmed ? 1 : 0) : 1,
      netEarned,
      classification.tier,
      classification.mismatchFlag ? 1 : 0,
      classification.halfDayPrompt ? 1 : 0,
      input.peer_witness_audio_uri ?? null,
      input.peer_witness_sha256 ?? null,
      input.raw_transcript,
      input.audio_uri ?? null,
      input.audio_sha256,
      prevHash,
      entryHash,
      input.created_at,
      null,
      deviceId,
      contractorReviewStatus,
    ]);
  } catch (e) {
    const message =
      typeof (e as { message?: unknown })?.message === 'string' ? (e as { message: string }).message : String(e);
    if (/UNIQUE constraint failed.*deal_id.*work_date|UNIQUE constraint failed.*work_date/i.test(message)) {
      throw new DuplicateDayError(input.deal_id, input.work_date);
    }
    throw e;
  }

  const row = await getLog(db, input.id);
  if (!row) throw new Error('insertDailyLog: row vanished after insert');
  return row;
}

export async function getLog(db: SqlDriver, id: string): Promise<DailyLogRow | undefined> {
  return db.get<DailyLogRow>(`SELECT *, rowid AS seq FROM daily_logs WHERE id = ?`, [id]);
}

export async function getDeal(db: SqlDriver, id: string): Promise<DealRow | undefined> {
  return db.get<DealRow>(`SELECT * FROM job_deals WHERE id = ?`, [id]);
}

export async function insertDeal(
  db: SqlDriver,
  deal: Omit<DealRow, 'server_receipt_at' | 'server_receipt_sig'>,
): Promise<void> {
  await db.run(
    `INSERT INTO job_deals (
      id, profile_id, contractor_name, contractor_phone, site_name, site_lat, site_lon,
      site_radius_m, daily_rate, overtime_rate, payout_cycle, audio_uri, audio_sha256,
      created_at, contractor_ack_status, contractor_ack_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      deal.id, deal.profile_id, deal.contractor_name, deal.contractor_phone ?? null, deal.site_name,
      deal.site_lat, deal.site_lon, deal.site_radius_m, deal.daily_rate, deal.overtime_rate,
      deal.payout_cycle, deal.audio_uri ?? null, deal.audio_sha256 ?? null, deal.created_at,
      deal.contractor_ack_status ?? 'PENDING', deal.contractor_ack_at ?? null,
    ],
  );
}

export async function acknowledgeDeal(
  db: SqlDriver,
  dealId: string,
  status: 'ACCEPTED' | 'DECLINED',
  nowIso: string,
): Promise<void> {
  await db.run(
    `UPDATE job_deals SET contractor_ack_status = ?, contractor_ack_at = ? WHERE id = ?`,
    [status, nowIso, dealId],
  );
}

export interface PendingDealAckRow {
  id: string;
  profile_id: string;
  worker_name: string;
  worker_trade: string | null;
  worker_photo_uri: string | null;
  contractor_name: string;
  site_name: string;
  daily_rate: number;
  overtime_rate: number;
  contractor_ack_status: string;
  created_at: string;
}

export async function listPendingDealAcks(db: SqlDriver): Promise<PendingDealAckRow[]> {
  return db.all<PendingDealAckRow>(
    `SELECT
      d.id,
      d.profile_id,
      COALESCE(p.name, 'Worker') AS worker_name,
      p.trade AS worker_trade,
      p.photo_uri AS worker_photo_uri,
      d.contractor_name,
      d.site_name,
      d.daily_rate,
      d.overtime_rate,
      d.contractor_ack_status,
      d.created_at
    FROM job_deals d
    LEFT JOIN profiles p ON p.id = d.profile_id
    WHERE d.contractor_ack_status = 'PENDING'
    ORDER BY d.created_at DESC`,
  );
}

export async function listDeals(db: SqlDriver, profileId: string): Promise<DealRow[]> {
  return db.all<DealRow>(`SELECT * FROM job_deals WHERE profile_id = ? ORDER BY created_at`, [profileId]);
}

/** Lists deals across all worker profiles for the demo Contractor Mode (scoped to contractorName if provided). */
export async function listAllDeals(db: SqlDriver, contractorName?: string): Promise<DealRow[]> {
  if (contractorName) {
    return db.all<DealRow>(
      `SELECT * FROM job_deals WHERE LOWER(contractor_name) = LOWER(?) ORDER BY created_at`,
      [contractorName],
    );
  }
  return db.all<DealRow>(`SELECT * FROM job_deals ORDER BY created_at`);
}

export async function listLogs(db: SqlDriver, profileId: string, sinceDate?: string): Promise<DailyLogRow[]> {
  if (sinceDate) {
    return db.all<DailyLogRow>(
      `SELECT *, rowid AS seq FROM daily_logs WHERE profile_id = ? AND work_date >= ? ORDER BY seq`,
      [profileId, sinceDate],
    );
  }
  return db.all<DailyLogRow>(`SELECT *, rowid AS seq FROM daily_logs WHERE profile_id = ? ORDER BY seq`, [profileId]);
}

/**
 * DPDP Rules 2025 asymmetric privacy query for the Contractor Dashboard.
 * Never returns raw GPS coordinates, private transcripts, audio URIs, or peer witness clips.
 */
export async function listContractorSafeLogs(db: SqlDriver, dealId?: string): Promise<ContractorSafeLogRow[]> {
  const baseSql = `
    SELECT
      l.id,
      COALESCE(p.name, 'Worker') AS worker_name,
      p.trade AS worker_trade,
      l.deal_id,
      d.site_name,
      d.contractor_name,
      l.work_date,
      l.checkin_at,
      l.checkout_at,
      l.spoken_hours,
      l.geofence_mins,
      l.half_day,
      l.overtime_hours,
      l.kharchi_amount,
      l.kharchi_source,
      l.kharchi_confirmed,
      l.net_earned,
      l.verification_tier,
      l.mismatch_flag,
      l.contractor_review_status,
      l.contractor_reviewed_at
    FROM daily_logs l
    JOIN job_deals d ON d.id = l.deal_id
    LEFT JOIN profiles p ON p.id = l.profile_id
  `;
  if (dealId) {
    return db.all<ContractorSafeLogRow>(`${baseSql} WHERE l.deal_id = ? ORDER BY l.work_date DESC, l.rowid DESC`, [dealId]);
  }
  return db.all<ContractorSafeLogRow>(`${baseSql} ORDER BY l.work_date DESC, l.rowid DESC`);
}

/**
 * Mismatch-Only Contractor Alert filter (Fix 4 — zero notification fatigue):
 * Only returns entries with MISMATCH_FLAGGED / FLAGGED / unconfirmed contractor kharchi.
 */
export async function listContractorMismatchAlerts(
  db: SqlDriver,
  dealId?: string,
): Promise<ContractorSafeLogRow[]> {
  const mismatchWhere = `(l.mismatch_flag = 1 OR l.contractor_review_status = 'FLAGGED' OR (l.kharchi_source = 'CONTRACTOR' AND l.kharchi_confirmed = 0))`;
  const baseSql = `
    SELECT
      l.id,
      COALESCE(p.name, 'Worker') AS worker_name,
      p.trade AS worker_trade,
      l.deal_id,
      d.site_name,
      d.contractor_name,
      l.work_date,
      l.checkin_at,
      l.checkout_at,
      l.spoken_hours,
      l.geofence_mins,
      l.half_day,
      l.overtime_hours,
      l.kharchi_amount,
      l.kharchi_source,
      l.kharchi_confirmed,
      l.net_earned,
      l.verification_tier,
      l.mismatch_flag,
      l.contractor_review_status,
      l.contractor_reviewed_at
    FROM daily_logs l
    JOIN job_deals d ON d.id = l.deal_id
    LEFT JOIN profiles p ON p.id = l.profile_id
    WHERE ${mismatchWhere}
  `;
  if (dealId) {
    return db.all<ContractorSafeLogRow>(`${baseSql} AND l.deal_id = ? ORDER BY l.work_date DESC, l.rowid DESC`, [dealId]);
  }
  return db.all<ContractorSafeLogRow>(`${baseSql} ORDER BY l.work_date DESC, l.rowid DESC`);
}

export async function listSettlements(db: SqlDriver, profileId: string) {
  return db.all<{ id: string; deal_id: string; amount: number; mode: string; upi_ref: string | null; received_at: string }>(
    `SELECT * FROM settlements WHERE profile_id = ? ORDER BY received_at`,
    [profileId],
  );
}

export async function listAllSettlements(db: SqlDriver, dealId?: string) {
  if (dealId) {
    return db.all<{ id: string; profile_id: string; deal_id: string; amount: number; mode: string; upi_ref: string | null; received_at: string }>(
      `SELECT * FROM settlements WHERE deal_id = ? ORDER BY received_at DESC`,
      [dealId],
    );
  }
  return db.all<{ id: string; profile_id: string; deal_id: string; amount: number; mode: string; upi_ref: string | null; received_at: string }>(
    `SELECT * FROM settlements ORDER BY received_at DESC`,
  );
}

export async function recordSettlement(
  db: SqlDriver,
  s: { id: string; profile_id: string; deal_id: string; amount: number; mode: 'CASH' | 'UPI'; upi_ref?: string; received_at: string },
): Promise<void> {
  if (!Number.isFinite(s.amount) || s.amount <= 0) {
    throw new TypeError(`recordSettlement: amount must be > 0, got ${s.amount}`);
  }
  await db.run(
    `INSERT INTO settlements (id, profile_id, deal_id, amount, mode, upi_ref, received_at) VALUES (?,?,?,?,?,?,?)`,
    [s.id, s.profile_id, s.deal_id, round2(s.amount), s.mode, s.upi_ref ?? null, s.received_at],
  );
}

export async function getChainEntries(db: SqlDriver, profileId: string, deviceId: string = 'primary'): Promise<ChainEntry[]> {
  const rows = await db.all<DailyLogRow>(
    `SELECT *, rowid AS seq FROM daily_logs WHERE profile_id = ? AND device_id = ? ORDER BY seq`,
    [profileId, deviceId],
  );
  return rows.map((r) => ({
    seq: r.seq,
    prev_hash: r.prev_hash,
    entry_hash: r.entry_hash,
    payload: buildLogPayload(r),
    audio_sha256: r.audio_sha256,
  }));
}

export async function auditStoredChain(db: SqlDriver, profileId: string, sha256: Sha256Fn, deviceId: string = 'primary'): Promise<AuditResult> {
  return auditChain(await getChainEntries(db, profileId, deviceId), sha256);
}

export interface LogEditPatch {
  spoken_hours?: number;
  overtime_hours?: number;
  kharchi_amount?: number;
  half_day?: boolean;
  checkout?: { at: string; point?: GeoPoint };
}

export async function editDailyLog(
  db: SqlDriver,
  id: string,
  patch: LogEditPatch,
  nowIso: string,
  sha256: Sha256Fn,
): Promise<DailyLogRow> {
  const row = await getLog(db, id);
  if (!row) throw new ReferenceError(`Unknown log ${id}`);
  if (!isEditable(row.created_at, nowIso)) {
    throw new SealedEntryError(id);
  }

  const deal = await getDeal(db, row.deal_id);
  if (!deal) throw new ReferenceError(`Unknown deal ${row.deal_id}`);

  const checkout = patch.checkout ?? (row.checkout_at ? { at: row.checkout_at, point: row.checkout_lat != null && row.checkout_lon != null ? { lat: row.checkout_lat, lon: row.checkout_lon } : undefined } : undefined);
  const spokenHours = patch.spoken_hours ?? row.spoken_hours;
  const overtimeHours = patch.overtime_hours ?? row.overtime_hours;
  const kharchiAmount = patch.kharchi_amount ?? row.kharchi_amount;
  const halfDay = patch.half_day ?? row.half_day === 1;

  const classification: ClassifyResult = classifyDayLog({
    checkin: { at: row.checkin_at!, point: { lat: row.checkin_lat!, lon: row.checkin_lon! } },
    checkout,
    spokenHours,
    peerWitness: row.peer_witness_sha256 != null,
    site: { lat: deal.site_lat, lon: deal.site_lon },
    siteRadiusM: deal.site_radius_m,
  });
  const netEarned = computeDayPay(
    {
      deal_id: row.deal_id,
      work_date: row.work_date,
      half_day: halfDay ? 1 : 0,
      overtime_hours: overtimeHours,
      kharchi_amount: kharchiAmount,
      verification_tier: classification.tier,
    },
    deal,
  );

  await db.run(
    `UPDATE daily_logs SET checkout_at = ?, checkout_lat = ?, checkout_lon = ?, spoken_hours = ?,
       overtime_hours = ?, kharchi_amount = ?, half_day = ?, geofence_mins = ?, verification_tier = ?,
       mismatch_flag = ?, half_day_prompt = ?, net_earned = ?
     WHERE id = ?`,
    [
      checkout?.at ?? null,
      checkout?.point?.lat ?? null,
      checkout?.point?.lon ?? null,
      spokenHours,
      overtimeHours,
      kharchiAmount,
      halfDay ? 1 : 0,
      classification.geofenceMins,
      classification.tier,
      classification.mismatchFlag ? 1 : 0,
      classification.halfDayPrompt ? 1 : 0,
      netEarned,
      id,
    ],
  );

  await rechainFromRow(db, row.profile_id, row.device_id, row.seq, sha256);
  const updated = await getLog(db, id);
  if (!updated) throw new Error('editDailyLog: row vanished after update');
  return updated;
}

export async function patchCheckout(
  db: SqlDriver,
  id: string,
  patch: {
    checkout: { at: string; point?: GeoPoint };
    spoken_hours: number;
    overtime_hours?: number;
    kharchi_amount?: number;
    half_day?: boolean;
    raw_transcript?: string;
  },
  nowIso: string,
  sha256: Sha256Fn,
): Promise<DailyLogRow> {
  const row = await getLog(db, id);
  if (!row) throw new ReferenceError(`Unknown log ${id}`);
  if (row.checkout_at) throw new CheckoutExistsError(id);
  const today = localDateStr(new Date(nowIso));
  if (row.work_date !== today) throw new WrongDayError(row.work_date, today);

  const deal = await getDeal(db, row.deal_id);
  if (!deal) throw new ReferenceError(`Unknown deal ${row.deal_id}`);

  const spokenHours = patch.spoken_hours;
  const overtimeHours = patch.overtime_hours ?? row.overtime_hours;
  const kharchiAmount = patch.kharchi_amount ?? row.kharchi_amount;
  const halfDay = patch.half_day ?? row.half_day === 1;

  const classification = classifyDayLog({
    checkin: { at: row.checkin_at!, point: { lat: row.checkin_lat!, lon: row.checkin_lon! } },
    checkout: patch.checkout,
    spokenHours,
    peerWitness: row.peer_witness_sha256 != null,
    site: { lat: deal.site_lat, lon: deal.site_lon },
    siteRadiusM: deal.site_radius_m,
  });
  const netEarned = computeDayPay(
    {
      deal_id: row.deal_id,
      work_date: row.work_date,
      half_day: halfDay ? 1 : 0,
      overtime_hours: overtimeHours,
      kharchi_amount: kharchiAmount,
      verification_tier: classification.tier,
    },
    deal,
  );

  await db.run(
    `UPDATE daily_logs SET checkout_at = ?, checkout_lat = ?, checkout_lon = ?, spoken_hours = ?,
       overtime_hours = ?, kharchi_amount = ?, half_day = ?, geofence_mins = ?, verification_tier = ?,
       mismatch_flag = ?, half_day_prompt = ?, net_earned = ?, raw_transcript = ?
     WHERE id = ?`,
    [
      patch.checkout.at,
      patch.checkout.point?.lat ?? null,
      patch.checkout.point?.lon ?? null,
      spokenHours,
      overtimeHours,
      kharchiAmount,
      halfDay ? 1 : 0,
      classification.geofenceMins,
      classification.tier,
      classification.mismatchFlag ? 1 : 0,
      classification.halfDayPrompt ? 1 : 0,
      netEarned,
      patch.raw_transcript ?? row.raw_transcript,
      id,
    ],
  );

  await rechainFromRow(db, row.profile_id, row.device_id, row.seq, sha256);
  const updated = await getLog(db, id);
  if (!updated) throw new Error('patchCheckout: row vanished after update');
  return updated;
}

/**
 * Attaches a 2-second co-worker voice witness clip + SHA-256 hash to a shift log,
 * upgrading its tier to PEER_CONFIRMED (when not hour-mismatched) and rechaining cleanly.
 */
export async function attachPeerWitness(
  db: SqlDriver,
  logId: string,
  audioUri: string | null,
  witnessSha256: string,
  sha256: Sha256Fn,
): Promise<DailyLogRow> {
  const row = await getLog(db, logId);
  if (!row) throw new ReferenceError(`Unknown log ${logId}`);
  const nextTier = row.mismatch_flag === 1 ? row.verification_tier : 'PEER_CONFIRMED';
  await db.run(
    `UPDATE daily_logs SET peer_witness_audio_uri = ?, peer_witness_sha256 = ?, verification_tier = ? WHERE id = ?`,
    [audioUri, witnessSha256, nextTier, logId],
  );
  await rechainFromRow(db, row.profile_id, row.device_id, row.seq, sha256);
  const updated = await getLog(db, logId);
  if (!updated) throw new Error('attachPeerWitness: row vanished after update');
  return updated;
}

/**
 * Contractor records a cash kharchi advance against a shift log.
 * Enforces DASHBOARD_SPEC §5.4: marked kharchi_source='CONTRACTOR' and kharchi_confirmed=0
 * so it NEVER reduces the worker's unpaid balance until the worker confirms it aloud/tap.
 */
export async function recordContractorKharchi(
  db: SqlDriver,
  logId: string,
  amount: number,
  sha256: Sha256Fn,
): Promise<DailyLogRow> {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 20000) {
    throw new TypeError(`recordContractorKharchi: amount must be in (0, 20000], got ${amount}`);
  }
  const row = await getLog(db, logId);
  if (!row) throw new ReferenceError(`Unknown log ${logId}`);
  await db.run(
    `UPDATE daily_logs SET kharchi_amount = ?, kharchi_source = 'CONTRACTOR', kharchi_confirmed = 0, kharchi_confirmed_at = NULL WHERE id = ?`,
    [round2(amount), logId],
  );
  await rechainFromRow(db, row.profile_id, row.device_id, row.seq, sha256);
  const updated = await getLog(db, logId);
  if (!updated) throw new Error('recordContractorKharchi: row vanished after update');
  return updated;
}

/** Stores neutral Cloudflare-Worker ECDSA P-256 timestamp receipt on an entry (does not alter entry_hash). */
export async function attachServerReceipt(
  db: SqlDriver,
  logId: string,
  serverReceiptAt: string,
  serverReceiptSig: string,
): Promise<void> {
  await db.run(
    `UPDATE daily_logs SET server_receipt_at = ?, server_receipt_sig = ? WHERE id = ?`,
    [serverReceiptAt, serverReceiptSig, logId],
  );
}

export async function markLogSynced(db: SqlDriver, logId: string, syncedAtIso: string): Promise<void> {
  await db.run(`UPDATE daily_logs SET synced_at = ? WHERE id = ?`, [syncedAtIso, logId]);
}

export async function listUnsyncedLogs(db: SqlDriver, profileId: string): Promise<DailyLogRow[]> {
  return db.all<DailyLogRow>(
    `SELECT *, rowid AS seq FROM daily_logs WHERE profile_id = ? AND synced_at IS NULL ORDER BY seq`,
    [profileId],
  );
}

/**
 * Recomputes prev_hash/entry_hash for the edited row and every row after it (by rowid).
 * PHASE-3 AUDIT FIX: Uses `rowid < ? ORDER BY rowid DESC LIMIT 1` instead of `rowid = fromSeq - 1`
 * so interleaved multi-profile rows on a shared phone NEVER break the hash chain.
 */
async function rechainFromRow(db: SqlDriver, profileId: string, deviceId: string, fromSeq: number, sha256: Sha256Fn): Promise<void> {
  const rows = await db.all<DailyLogRow>(
    `SELECT *, rowid AS seq FROM daily_logs WHERE profile_id = ? AND device_id = ? AND rowid >= ? ORDER BY rowid`,
    [profileId, deviceId, fromSeq],
  );
  let prevHash = GENESIS;
  if (fromSeq > 1) {
    const before = await db.get<{ entry_hash: string }>(
      `SELECT entry_hash FROM daily_logs WHERE profile_id = ? AND device_id = ? AND rowid < ? ORDER BY rowid DESC LIMIT 1`,
      [profileId, deviceId, fromSeq],
    );
    prevHash = before?.entry_hash ?? GENESIS;
  }
  for (const r of rows) {
    const payload = buildLogPayload(r);
    const entryHash = await computeEntryHash(prevHash, payload, r.audio_sha256, sha256);
    await db.run(`UPDATE daily_logs SET prev_hash = ?, entry_hash = ? WHERE id = ?`, [prevHash, entryHash, r.id]);
    prevHash = entryHash;
  }
}

export async function sealExpiredEntries(db: SqlDriver, nowIso: string): Promise<number> {
  const cutoff = new Date(Date.parse(nowIso) - UNDO_WINDOW_MS).toISOString();
  const rows = await db.all<{ id: string; created_at: string }>(
    `SELECT id, created_at FROM daily_logs WHERE locked_at IS NULL AND created_at <= ?`,
    [cutoff],
  );
  for (const r of rows) {
    await db.run(`UPDATE daily_logs SET locked_at = ? WHERE id = ?`, [sealAt(r.created_at), r.id]);
  }
  return rows.length;
}

export async function setKharchiConfirmation(db: SqlDriver, logId: string, confirmed: boolean, nowIso: string): Promise<void> {
  await db.run(
    `UPDATE daily_logs SET kharchi_confirmed = ?, kharchi_confirmed_at = ? WHERE id = ? AND kharchi_source = 'CONTRACTOR'`,
    [confirmed ? 1 : 0, nowIso, logId],
  );
}

export async function setContractorReview(db: SqlDriver, logId: string, status: 'APPROVED' | 'FLAGGED', nowIso: string): Promise<void> {
  await db.run(`UPDATE daily_logs SET contractor_review_status = ?, contractor_reviewed_at = ? WHERE id = ?`, [status, nowIso, logId]);
}

export async function resolveUncontested(db: SqlDriver, nowIso: string): Promise<void> {
  const cutoff = new Date(Date.parse(nowIso) - 48 * 3_600_000).toISOString();
  await db.run(
    `UPDATE daily_logs SET contractor_review_status = 'UNCONTESTED_48H'
     WHERE contractor_review_status = 'PENDING' AND created_at <= ?`,
    [cutoff],
  );
}

export async function insertProfile(
  db: SqlDriver,
  p: {
    id: string; role: 'WORKER' | 'CONTRACTOR'; name: string; trade?: string; language: string;
    phone?: string | null; voice_mode?: boolean; recovery_code_hash?: string; created_at: string;
  },
): Promise<void> {
  await db.run(`UPDATE profiles SET is_active = 0`, []);
  await db.run(
    `INSERT INTO profiles (id, role, name, trade, language, phone, voice_mode, recovery_code_hash, is_active, created_at)
     VALUES (?,?,?,?,?,?,?,?,1,?)`,
    [p.id, p.role, p.name, p.trade ?? null, p.language, p.phone ?? null, p.voice_mode === false ? 0 : 1, p.recovery_code_hash ?? null, p.created_at],
  );
}

export async function getActiveProfile(db: SqlDriver) {
  return db.get<{
    id: string; role: 'WORKER' | 'CONTRACTOR'; name: string; trade: string | null; language: string;
    phone: string | null; voice_mode: number; recovery_code_hash: string | null; created_at: string;
  }>(`SELECT * FROM profiles WHERE is_active = 1 LIMIT 1`);
}

export async function listProfiles(db: SqlDriver) {
  return db.all<{
    id: string; role: 'WORKER' | 'CONTRACTOR'; name: string; trade: string | null; language: string;
    phone: string | null; voice_mode: number; recovery_code_hash: string | null; is_active: number;
    dob: string | null; gender: string | null; home_district: string | null; home_state: string | null;
    bank_account: string | null; bank_ifsc: string | null; photo_uri: string | null; created_at: string;
  }>(`SELECT * FROM profiles ORDER BY created_at`);
}

export interface ProfilePatch {
  phone?: string | null;
  language?: string;
  voice_mode?: boolean;
  dob?: string | null;
  gender?: string | null;
  home_district?: string | null;
  home_state?: string | null;
  bank_account?: string | null;
  bank_ifsc?: string | null;
  photo_uri?: string | null;
  recovery_code_hash?: string | null;
}

export async function updateProfile(db: SqlDriver, id: string, patch: ProfilePatch): Promise<void> {
  const cols: string[] = [];
  const params: unknown[] = [];
  const assignments: Record<string, unknown> = {
    phone: patch.phone,
    language: patch.language,
    voice_mode: patch.voice_mode === undefined ? undefined : patch.voice_mode ? 1 : 0,
    dob: patch.dob,
    gender: patch.gender,
    home_district: patch.home_district,
    home_state: patch.home_state,
    bank_account: patch.bank_account,
    bank_ifsc: patch.bank_ifsc,
    photo_uri: patch.photo_uri,
    recovery_code_hash: patch.recovery_code_hash,
  };
  for (const [col, val] of Object.entries(assignments)) {
    if (val === undefined) continue;
    cols.push(`${col} = ?`);
    params.push(val);
  }
  if (cols.length === 0) return;
  params.push(id);
  await db.run(`UPDATE profiles SET ${cols.join(', ')} WHERE id = ?`, params);
}

export async function getTodayLog(db: SqlDriver, dealId: string, workDate: string): Promise<DailyLogRow | undefined> {
  return db.get<DailyLogRow>(
    `SELECT *, rowid AS seq FROM daily_logs WHERE deal_id = ? AND work_date = ? LIMIT 1`,
    [dealId, workDate],
  );
}

export async function activateProfile(db: SqlDriver, id: string): Promise<void> {
  await db.run(`UPDATE profiles SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END`, [id]);
}

export async function deactivateAllProfiles(db: SqlDriver): Promise<void> {
  await db.run(`UPDATE profiles SET is_active = 0`, []);
}
