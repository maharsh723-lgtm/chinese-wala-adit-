-- Phase 5 Security & Data Isolation Migration (Additive & Non-Destructive)
-- NOTE: Review and execute via Wrangler D1 migrations ONLY with Owner approval.

ALTER TABLE pos_customers ADD COLUMN store TEXT DEFAULT 'ADIT CAMPUS';

CREATE INDEX IF NOT EXISTS idx_pos_customers_store ON pos_customers(store);

CREATE TABLE IF NOT EXISTS webhook_replay_nonces (
  nonce_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  timestamp_sec INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_replay_nonces_expires ON webhook_replay_nonces(expires_at);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
