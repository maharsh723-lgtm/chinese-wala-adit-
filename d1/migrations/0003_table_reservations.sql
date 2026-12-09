-- Additive Migration: Table Reservations & 15-Minute Reminder Alerts
-- Execute against remote Cloudflare D1 ONLY after Owner approval.

CREATE TABLE IF NOT EXISTS table_reservations (
  id TEXT PRIMARY KEY,
  tableId TEXT,
  tableName TEXT NOT NULL,
  store TEXT NOT NULL,
  customerName TEXT NOT NULL,
  customerPhone TEXT NOT NULL,
  reservationTime TEXT NOT NULL,
  partySize INTEGER NOT NULL DEFAULT 2,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'Confirmed',
  alert15Sent INTEGER NOT NULL DEFAULT 0,
  alert15SentAt TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_table_reservations_store_time ON table_reservations(store, reservationTime);
CREATE INDEX IF NOT EXISTS idx_table_reservations_status ON table_reservations(status, alert15Sent, reservationTime);
