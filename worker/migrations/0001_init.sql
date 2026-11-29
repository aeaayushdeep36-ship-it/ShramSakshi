-- ShramSakshi Cloudflare D1 Schema (₹0 free tier — 5 GB, 100k writes/day)

CREATE TABLE IF NOT EXISTS receipts (
  entry_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  server_receipt_at TEXT NOT NULL,
  server_receipt_sig TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_receipts_chain ON receipts (profile_id, device_id, server_receipt_at);

CREATE TABLE IF NOT EXISTS synced_logs (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  deal_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  audio_sha256 TEXT NOT NULL,
  verification_tier TEXT NOT NULL,
  net_earned REAL NOT NULL,
  kharchi_amount REAL NOT NULL,
  created_at TEXT NOT NULL,
  server_receipt_at TEXT,
  server_receipt_sig TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_backups (
  recovery_code_hash TEXT PRIMARY KEY,
  encrypted_blob TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
