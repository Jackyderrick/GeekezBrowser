ALTER TABLE payment_orders ADD COLUMN expires_at INTEGER;

ALTER TABLE payment_orders ADD COLUMN closed_at INTEGER;

ALTER TABLE payment_orders ADD COLUMN close_reason TEXT;

UPDATE payment_orders SET expires_at = created_at + 1800 WHERE expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_payment_orders_status_expires
  ON payment_orders(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user_status_expires
  ON payment_orders(user_id, status, expires_at);
