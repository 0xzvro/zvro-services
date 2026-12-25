-- Keys can come from Keygen (keygen.sh), which makes one for each paid order, instead of a pasted list.
-- product_delivery.uses_keys still says whether the product gives a key at all.
ALTER TABLE product_delivery ADD COLUMN key_source TEXT NOT NULL DEFAULT 'list' CHECK (key_source IN ('list', 'keygen'));

-- The product in Keygen that stands for each store product, and its policy for each license length.
CREATE TABLE IF NOT EXISTS keygen_products (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  keygen_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS keygen_policies (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  license TEXT NOT NULL,
  keygen_id TEXT NOT NULL,
  PRIMARY KEY (product_id, license)
);

-- Every key asked for. The store picks the key and saves it here before it asks Keygen, so asking again
-- after a lost answer can't make a second one. keygen_id is empty until Keygen has made it.
CREATE TABLE IF NOT EXISTS keygen_keys (
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  key_value TEXT NOT NULL UNIQUE,
  keygen_id TEXT,
  -- Why the last try failed: 'limit', 'access' or 'unreachable'. Empty when it worked.
  problem TEXT NOT NULL DEFAULT '',
  tried_at TEXT NOT NULL,
  PRIMARY KEY (order_item_id, position)
);
CREATE INDEX IF NOT EXISTS keygen_keys_open_idx ON keygen_keys(tried_at) WHERE keygen_id IS NULL;
