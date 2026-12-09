-- Additive Migration 0005: Dynamic Role & Feature Permissions Matrix
-- Stores customizable role panel access and backend capability permissions.

CREATE TABLE IF NOT EXISTS role_permissions (
  role_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  base_role_key TEXT NOT NULL DEFAULT 'cashier',
  description TEXT,
  panels_json TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 1,
  is_locked INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_base ON role_permissions(base_role_key);
