-- Additive Migration 0006: Per-Item Kitchen Status Tracking
-- Tracks dish-level preparation lifecycle (Pending -> Preparing -> Complete -> Dispatched -> Delivered)
-- Orders stay on the table until the final bill is paid.

ALTER TABLE pos_order_items ADD COLUMN kitchenStatus TEXT DEFAULT 'Pending';
ALTER TABLE pos_order_items ADD COLUMN kitchenUpdatedAt TEXT;

CREATE INDEX IF NOT EXISTS idx_pos_order_items_kitchenStatus ON pos_order_items(kitchenStatus);
