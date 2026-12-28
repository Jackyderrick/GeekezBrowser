CREATE TABLE IF NOT EXISTS proxy_catalog (sku TEXT, days INTEGER, cents INTEGER);
CREATE TABLE IF NOT EXISTS proxy_order_lines (
  id TEXT, order_id TEXT, line_id TEXT, sku TEXT, days INTEGER, line_status TEXT,
  reservation_id TEXT, allocation_id TEXT, failure_code TEXT, failure_message TEXT,
  created_at INTEGER, updated_at INTEGER
);

ALTER TABLE proxy_order_lines RENAME TO previous_shop_lines;
ALTER TABLE proxy_allocations RENAME TO previous_shop_allocations;
ALTER TABLE proxy_orders RENAME TO previous_shop_orders;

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

INSERT INTO proxy_products (sku, days, price_cents, updated_at)
SELECT sku, days, cents, unixepoch() FROM proxy_catalog;

INSERT INTO proxy_orders
SELECT id, user_id, request_id,
  COALESCE(request_fingerprint, json_object('sku', 'us_res_static', 'days', days,
    'quantity', quantity, 'allocationId', NULLIF(renew_id, ''))),
  sku, days, quantity, COALESCE(amount_cents, amount), currency,
  CASE status WHEN 'pending' THEN 'pending_payment' WHEN 'locking' THEN 'failed' ELSE status END,
  payment_channel, COALESCE(provider_trade_no, trade),
  COALESCE(paid_at, CASE WHEN trade IS NOT NULL THEN deadline / 1000 - 900 END),
  COALESCE(fulfilled_at, CASE WHEN status = 'fulfilled' THEN deadline / 1000 - 900 END),
  fulfillment_attempts,
  COALESCE(next_retry_at, CASE WHEN deadline IS NOT NULL AND status = 'paid_pending_fulfillment' THEN unixepoch() END),
  last_error, COALESCE(expires_at, deadline / 1000),
  COALESCE(created_at, deadline / 1000 - 900), COALESCE(updated_at, deadline / 1000 - 900)
FROM (
  SELECT *, NULL AS request_fingerprint, 'us_res_static' AS sku, NULL AS amount_cents,
    'CNY' AS currency, 'cashier' AS payment_channel, NULL AS provider_trade_no,
    NULL AS paid_at, NULL AS fulfilled_at, 0 AS fulfillment_attempts, NULL AS next_retry_at,
    NULL AS last_error, NULL AS expires_at, NULL AS created_at, NULL AS updated_at,
    NULL AS amount, NULL AS renew_id, NULL AS trade, NULL AS deadline
  FROM previous_shop_orders
);

INSERT INTO proxy_order_lines SELECT * FROM previous_shop_lines;

INSERT INTO proxy_order_lines (id, order_id, line_id, sku, days, line_status,
  reservation_id, allocation_id, created_at, updated_at)
SELECT a.sub_id, o.id, a.sub_id, o.sku, o.days,
  CASE WHEN a.status = 'fulfilled' THEN 'fulfilled' WHEN o.status = 'failed' THEN 'failed'
    WHEN o.request_fingerprint IS NOT NULL AND json_extract(o.request_fingerprint, '$.allocationId') IS NOT NULL
      THEN 'renew_pending' ELSE 'reserved' END,
  CASE WHEN a.status != 'fulfilled' AND json_extract(o.request_fingerprint, '$.allocationId') IS NULL THEN a.allocation_id END,
  CASE WHEN a.status = 'fulfilled' OR json_extract(o.request_fingerprint, '$.allocationId') IS NOT NULL THEN a.allocation_id END,
  o.created_at, o.updated_at
FROM (SELECT *, NULL AS sub_id, NULL AS parent_id, NULL AS allocation_id FROM previous_shop_allocations) a
JOIN proxy_orders o ON o.id = a.parent_id;

INSERT INTO proxy_allocations
SELECT id, order_id, line_id, user_id, sku, status, expires_at, uses, created_at, updated_at
FROM (
  SELECT *, NULL AS id, NULL AS order_id, NULL AS line_id, NULL AS user_id,
    NULL AS sku, NULL AS expires_at, NULL AS uses, NULL AS created_at, NULL AS updated_at
  FROM previous_shop_allocations
)
WHERE id IS NOT NULL;

INSERT INTO proxy_allocations (id, order_id, line_id, user_id, sku, status, expires_at, uses, created_at, updated_at)
SELECT l.allocation_id, l.order_id, l.line_id, o.user_id, l.sku, 'unverified', '1970-01-01T00:00:00.000Z',
  (SELECT COUNT(*) FROM proxy_order_lines r WHERE r.allocation_id = l.allocation_id AND r.line_status = 'fulfilled') - 1,
  o.created_at, o.updated_at
FROM proxy_order_lines l JOIN proxy_orders o ON o.id = l.order_id
WHERE l.line_status = 'fulfilled' AND json_extract(o.request_fingerprint, '$.allocationId') IS NULL
  AND EXISTS (SELECT 1 FROM (SELECT *, NULL AS sub_id FROM previous_shop_allocations) a WHERE a.sub_id = l.line_id);

DROP TABLE previous_shop_lines;
DROP TABLE previous_shop_allocations;
DROP TABLE previous_shop_orders;
DROP TABLE proxy_catalog;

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
