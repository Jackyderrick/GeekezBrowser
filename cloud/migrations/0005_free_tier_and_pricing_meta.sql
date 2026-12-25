INSERT OR IGNORE INTO plans (id, name, max_profiles, max_devices, allow_platform_r2, allow_byoc_r2, storage_quota_mb, created_at) VALUES
  ('free', '免费版', 3, 1, 0, 1, 0, strftime('%s','now'));

UPDATE plans
SET max_profiles = 3
WHERE id = 'free' AND max_profiles != 3;
