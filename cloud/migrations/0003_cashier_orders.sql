CREATE TABLE IF NOT EXISTS plan_offers (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  name TEXT NOT NULL,
  days INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY',
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_orders (
  order_no TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  offer_id TEXT NOT NULL REFERENCES plan_offers(id),
  plan_id TEXT NOT NULL REFERENCES plans(id),
  offer_name TEXT NOT NULL,
  days INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY',
  payment_channel TEXT NOT NULL DEFAULT 'cashier',
  status TEXT NOT NULL DEFAULT 'pending',
  provider_trade_no TEXT,
  paid_at INTEGER,
  granted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user_created
  ON payment_orders(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_orders_status_created
  ON payment_orders(status, created_at DESC);

INSERT OR IGNORE INTO plan_offers (id, plan_id, name, days, amount_cents, currency, enabled, sort_order, updated_at) VALUES
  ('pro_monthly',   'pro', '专业版 · 月付', 30,  2900,  'CNY', 1, 10, strftime('%s','now')),
  ('pro_quarterly', 'pro', '专业版 · 季付', 90,  7900,  'CNY', 1, 20, strftime('%s','now')),
  ('pro_yearly',    'pro', '专业版 · 年付', 365, 29900, 'CNY', 1, 30, strftime('%s','now')),
  ('max_monthly',   'max', '旗舰版 · 月付', 30,  9900,  'CNY', 1, 40, strftime('%s','now')),
  ('max_quarterly', 'max', '旗舰版 · 季付', 90,  26900, 'CNY', 1, 50, strftime('%s','now')),
  ('max_yearly',    'max', '旗舰版 · 年付', 365, 99900, 'CNY', 1, 60, strftime('%s','now'));
