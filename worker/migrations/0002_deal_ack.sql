CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  worker_name TEXT NOT NULL,
  contractor_name TEXT NOT NULL,
  site_name TEXT NOT NULL,
  daily_rate REAL NOT NULL,
  overtime_rate REAL NOT NULL,
  contractor_ack_status TEXT NOT NULL DEFAULT 'PENDING',
  contractor_ack_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_deals_ack ON deals(contractor_ack_status, created_at);
