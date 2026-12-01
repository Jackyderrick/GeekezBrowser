CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  max_profiles INTEGER NOT NULL,
  max_devices INTEGER NOT NULL,
  allow_platform_r2 INTEGER NOT NULL,
  allow_byoc_r2 INTEGER NOT NULL,
  storage_quota_mb INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  role TEXT NOT NULL DEFAULT 'user',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  plan_id TEXT NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'active',
  expires_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  os TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  UNIQUE(user_id, device_id)
);

CREATE TABLE IF NOT EXISTS redeem_codes (
  code TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  days INTEGER NOT NULL,
  used_by TEXT REFERENCES users(id),
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_usage (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  object_count INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  action TEXT NOT NULL,
  ip TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO plans (id, name, max_profiles, max_devices, allow_platform_r2, allow_byoc_r2, storage_quota_mb, created_at) VALUES
  ('free', '免费版', 5,   1, 0, 1, 0,    strftime('%s','now')),
  ('pro',  '专业版', 50,  3, 1, 1, 512,  strftime('%s','now')),
  ('max',  '旗舰版', 300, 10, 1, 1, 2048, strftime('%s','now'));
