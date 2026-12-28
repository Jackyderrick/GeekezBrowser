CREATE TABLE proxy_catalog (
  sku TEXT NOT NULL,
  days INTEGER NOT NULL,
  cents INTEGER NOT NULL,
  PRIMARY KEY (sku, days)
);
INSERT INTO proxy_catalog VALUES ('us_res_static',30,6000),('us_res_static',90,15000),('us_res_static',365,50000);

CREATE TABLE proxy_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  days INTEGER NOT NULL,
  region TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  renew_id TEXT,
  status TEXT NOT NULL DEFAULT 'locking',
  trade TEXT UNIQUE,
  deadline INTEGER NOT NULL,
  UNIQUE(user_id,request_id)
);
CREATE TABLE proxy_allocations (
  sub_id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL REFERENCES proxy_orders(id),
  allocation_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved'
);
CREATE INDEX proxy_parent ON proxy_allocations(parent_id);
CREATE INDEX proxy_owner ON proxy_orders(user_id,deadline);
