/**
 * SQLite schema (MASTER_PLAN §7.1 + Phase-1 investigation additions).
 *
 * Phase-1 additions beyond the original plan doc (each traces to a flagged flaw):
 *  - `profiles` table + `profile_id` on every data table: the plan promises multi-worker
 *    shared phones (flaw #8) — without profile scoping one worker's logs would leak
 *    into another's ledger and hash chain.
 *  - `device_id` on daily_logs: the hash chain is scoped per (profile, device). Two
 *    devices appending to one global chain would fork it silently.
 *  - `contractor_review_status` / `contractor_reviewed_at` / `kharchi_source` /
 *    `kharchi_confirmed`: bilateral review per DASHBOARD_SPEC §3/§4 (48h uncontested
 *    rule, dual-entry kharchi).
 *  - `half_day_prompt`: persisted result of the <3h checkout sanity check.
 *  - `server_receipt_at` / `server_receipt_sig` / `synced_at`: neutral Worker-signed
 *    timestamp receipts + cloud mirror state.
 *  - UNIQUE(deal_id, work_date): structurally prevents double-logging a day.
 */

export const SCHEMA_VERSION = 1;

export const SCHEMA_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK(role IN ('WORKER','CONTRACTOR')),
    name TEXT NOT NULL,
    trade TEXT,
    language TEXT NOT NULL DEFAULT 'hi',
    phone TEXT,
    voice_mode INTEGER NOT NULL DEFAULT 1,
    dob TEXT,
    gender TEXT,
    home_district TEXT,
    home_state TEXT,
    bank_account TEXT,
    bank_ifsc TEXT,
    photo_uri TEXT,
    recovery_code_hash TEXT,
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS job_deals (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    contractor_name TEXT NOT NULL,
    contractor_phone TEXT,
    site_name TEXT NOT NULL,
    site_lat REAL NOT NULL,
    site_lon REAL NOT NULL,
    site_radius_m REAL NOT NULL DEFAULT 150.0,
    daily_rate REAL NOT NULL,
    overtime_rate REAL NOT NULL,
    payout_cycle TEXT NOT NULL DEFAULT 'WEEKLY',
    audio_uri TEXT,
    audio_sha256 TEXT,
    created_at TEXT NOT NULL,
    server_receipt_at TEXT,
    server_receipt_sig TEXT,
    contractor_ack_status TEXT NOT NULL DEFAULT 'PENDING',
    contractor_ack_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS daily_logs (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    deal_id TEXT NOT NULL REFERENCES job_deals(id),
    work_date TEXT NOT NULL,
    checkin_at TEXT,
    checkin_lat REAL,
    checkin_lon REAL,
    checkout_at TEXT,
    checkout_lat REAL,
    checkout_lon REAL,
    spoken_hours REAL NOT NULL,
    geofence_mins INTEGER,
    half_day INTEGER NOT NULL DEFAULT 0,
    overtime_hours REAL NOT NULL DEFAULT 0,
    kharchi_amount REAL NOT NULL DEFAULT 0,
    kharchi_source TEXT NOT NULL DEFAULT 'WORKER' CHECK(kharchi_source IN ('WORKER','CONTRACTOR')),
    kharchi_confirmed INTEGER NOT NULL DEFAULT 1,
    kharchi_confirmed_at TEXT,
    net_earned REAL NOT NULL,
    verification_tier TEXT NOT NULL,
    mismatch_flag INTEGER NOT NULL DEFAULT 0,
    half_day_prompt INTEGER NOT NULL DEFAULT 0,
    peer_witness_audio_uri TEXT,
    peer_witness_sha256 TEXT,
    raw_transcript TEXT NOT NULL,
    audio_uri TEXT,
    audio_sha256 TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    locked_at TEXT,
    device_id TEXT NOT NULL DEFAULT 'primary',
    contractor_review_status TEXT NOT NULL DEFAULT 'PENDING'
      CHECK(contractor_review_status IN ('PENDING','APPROVED','FLAGGED','UNCONTESTED_48H','NO_CONTRACTOR')),
    contractor_reviewed_at TEXT,
    server_receipt_at TEXT,
    server_receipt_sig TEXT,
    synced_at TEXT,
    UNIQUE(deal_id, work_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_logs_chain ON daily_logs(profile_id, device_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_work_date ON daily_logs(work_date)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_review ON daily_logs(contractor_review_status)`,
  `CREATE TABLE IF NOT EXISTS settlements (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    deal_id TEXT NOT NULL REFERENCES job_deals(id),
    amount REAL NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('CASH','UPI')),
    upi_ref TEXT,
    received_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS site_links (
    id TEXT PRIMARY KEY,
    contractor_profile_id TEXT NOT NULL REFERENCES profiles(id),
    join_code TEXT NOT NULL UNIQUE,
    site_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

/** Runs every DDL statement; idempotent (IF NOT EXISTS + safe ALTER migrations). */
export function migrateSync(db: { exec(sql: string): unknown }): void {
  db.exec('PRAGMA foreign_keys = ON');
  for (const ddl of SCHEMA_DDL) {
    db.exec(ddl);
  }
  const safeAlters = [
    `ALTER TABLE job_deals ADD COLUMN contractor_ack_status TEXT NOT NULL DEFAULT 'PENDING'`,
    `ALTER TABLE job_deals ADD COLUMN contractor_ack_at TEXT`,
  ];
  for (const sql of safeAlters) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists on newer databases.
    }
  }
}
