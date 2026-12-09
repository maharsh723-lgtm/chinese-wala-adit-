-- Additive Migration 0004: Per-Table QR Code Tokens & Customer Order View Verification
-- Execute against remote Cloudflare D1 ONLY when ready for QR Menu deploy.

ALTER TABLE qr_table_tokens ADD COLUMN qr_token TEXT;
ALTER TABLE pos_orders ADD COLUMN qrViewTokenHash TEXT;

CREATE INDEX IF NOT EXISTS idx_qr_tokens_hash ON qr_table_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_pos_orders_table_status ON pos_orders(store, tableName, status);
