-- Phase 2 Security Foundation Migration (Additive Only — Zero Existing Data Deleted/Modified)
-- Target: Cloudflare D1 (chinese-wala-adit-db) and Local SQLite (database.db)

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role_key TEXT NOT NULL,
  store TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  csrf_token_hash TEXT NOT NULL,
  user_agent_hash TEXT,
  ip_address TEXT,
  mfa_verified INTEGER NOT NULL DEFAULT 0,
  step_up_until TEXT,
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoke_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions (user_id, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_refresh_hash ON sessions (refresh_token_hash);

CREATE TABLE IF NOT EXISTS mfa_credentials (
  user_id TEXT PRIMARY KEY,
  totp_secret_enc TEXT NOT NULL,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  recovery_codes_hash TEXT NOT NULL DEFAULT '[]',
  enrolled_at TEXT,
  verified_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_prt_user ON password_reset_tokens (user_id, used_at);

CREATE TABLE IF NOT EXISTS auth_lockouts (
  lock_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL,
  locked_until TEXT,
  last_ip TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  idem_key TEXT NOT NULL,
  route TEXT NOT NULL,
  user_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (idem_key, route)
);

CREATE INDEX IF NOT EXISTS idx_idem_expires ON idempotency_keys (expires_at);

CREATE TABLE IF NOT EXISTS security_audit_logs (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  timestamp TEXT NOT NULL,
  request_id TEXT NOT NULL,
  user_id TEXT,
  role_key TEXT,
  branch TEXT,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  result TEXT NOT NULL,
  details_redacted TEXT,
  ip_address TEXT,
  prev_hash TEXT NOT NULL,
  record_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sec_audit_ts ON security_audit_logs (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_sec_audit_action ON security_audit_logs (action, timestamp DESC);

CREATE TABLE IF NOT EXISTS qr_table_tokens (
  id TEXT PRIMARY KEY,
  table_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  store TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  rotated_at TEXT,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_qr_tokens_store ON qr_table_tokens (store, active);

CREATE TABLE IF NOT EXISTS data_retention_policies (
  table_name TEXT PRIMARY KEY,
  retention_days INTEGER NOT NULL,
  pii_fields TEXT NOT NULL DEFAULT '[]',
  lawful_basis TEXT NOT NULL,
  purge_mode TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_incidents (
  id TEXT PRIMARY KEY,
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  detected_at TEXT NOT NULL,
  detected_by TEXT NOT NULL,
  affected_branch TEXT,
  affected_user_id TEXT,
  evidence_redacted TEXT,
  resolved_at TEXT,
  resolution_notes TEXT
);

CREATE TABLE IF NOT EXISTS security_bootstrap_state (
  id TEXT PRIMARY KEY,
  bootstrap_completed INTEGER NOT NULL DEFAULT 0,
  owner_id TEXT,
  completed_at TEXT,
  completed_by TEXT,
  mfa_enrolled INTEGER NOT NULL DEFAULT 0
);
