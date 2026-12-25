-- Five statuses, for services and products: operational, updating, down, maintenance, limited.
-- 'unknown' stays for services whose status nobody has set yet.

-- SQLite can't change a CHECK in place, so the table is rebuilt.
CREATE TABLE status_components_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (state IN ('unknown', 'operational', 'updating', 'down', 'maintenance', 'limited')),
  message TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

INSERT INTO status_components_new (id, name, state, message, sort_order, updated_at)
SELECT id, name,
  CASE state WHEN 'degraded' THEN 'limited' WHEN 'outage' THEN 'down' ELSE state END,
  -- The page now says this itself, so the starter note would only repeat it.
  CASE message WHEN 'Status has not been set yet.' THEN '' ELSE message END,
  sort_order, updated_at
FROM status_components;

DROP TABLE status_components;
ALTER TABLE status_components_new RENAME TO status_components;

ALTER TABLE products ADD COLUMN status TEXT NOT NULL DEFAULT 'operational'
  CHECK (status IN ('operational', 'updating', 'down', 'maintenance', 'limited'));
