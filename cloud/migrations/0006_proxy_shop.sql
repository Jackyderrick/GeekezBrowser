CREATE TABLE IF NOT EXISTS proxy_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL,
  days INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY',
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  UNIQUE(sku, days)
);

CREATE TABLE IF NOT EXISTS proxy_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  request_id TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  sku TEXT NOT NULL,
  days INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY',
  status TEXT NOT NULL DEFAULT 'pending_payment',
  payment_channel TEXT NOT NULL DEFAULT 'cashier',
  provider_trade_no TEXT,
  paid_at INTEGER,
  fulfilled_at INTEGER,
  fulfillment_attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,
  last_error TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, request_id)
);

CREATE TABLE IF NOT EXISTS proxy_order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES proxy_orders(id),
  line_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  days INTEGER NOT NULL,
  line_status TEXT NOT NULL DEFAULT 'reserved',
  reservation_id TEXT,
  allocation_id TEXT,
  failure_code TEXT,
  failure_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(order_id, line_id)
);

CREATE TABLE IF NOT EXISTS proxy_allocations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES proxy_orders(id),
  line_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  sku TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(order_id, line_id)
);

CREATE INDEX IF NOT EXISTS idx_proxy_orders_user_created
  ON proxy_orders(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_proxy_orders_status_retry
  ON proxy_orders(status, next_retry_at);

CREATE INDEX IF NOT EXISTS idx_proxy_orders_status_expiry
  ON proxy_orders(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_proxy_order_lines_order_status
  ON proxy_order_lines(order_id, line_status);

CREATE INDEX IF NOT EXISTS idx_proxy_allocations_user
  ON proxy_allocations(user_id, status, expires_at);

INSERT OR IGNORE INTO proxy_products (sku, days, price_cents, currency, enabled, updated_at) VALUES
  ('us_res_static', 30, 6000, 'CNY', 1, strftime('%s','now')),
  ('us_res_static', 90, 15000, 'CNY', 1, strftime('%s','now')),
  ('us_res_static', 365, 50000, 'CNY', 1, strftime('%s','now'));
