-- One order can hold several products. Each line keeps the title and price it was
-- sold at, and records its delivery. orders.product_id stays as the first line's product.
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  unit_amount_cents INTEGER NOT NULL CHECK (unit_amount_cents >= 0),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  position INTEGER NOT NULL DEFAULT 0,
  -- Written by an admin, for anything delivered by hand.
  delivery_details TEXT NOT NULL DEFAULT '',
  delivered_at TEXT,
  -- 1 when the order was paid but there were not enough keys. New keys go to these lines first.
  awaiting_stock INTEGER NOT NULL DEFAULT 0,
  discord_state TEXT NOT NULL DEFAULT '' CHECK (discord_state IN ('', 'sending', 'sent', 'failed'))
);

CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items(order_id, position);
CREATE INDEX IF NOT EXISTS order_items_waiting_idx ON order_items(product_id, awaiting_stock);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders(discord_id, created_at);

-- What a customer gets automatically once their payment is confirmed. No row means delivery by hand.
CREATE TABLE IF NOT EXISTS product_delivery (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  uses_keys INTEGER NOT NULL DEFAULT 0,
  download_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- Key stock. A key with an order_item_id has been given out and is never given out again.
CREATE TABLE IF NOT EXISTS product_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  key_value TEXT NOT NULL,
  order_item_id TEXT REFERENCES order_items(id) ON DELETE RESTRICT,
  assigned_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (product_id, key_value)
);

CREATE INDEX IF NOT EXISTS product_keys_stock_idx ON product_keys(product_id, order_item_id);
CREATE INDEX IF NOT EXISTS product_keys_item_idx ON product_keys(order_item_id);

-- Earlier orders held one product and did not record the quantity, so the line carries the order total.
INSERT INTO order_items (id, order_id, product_id, title, unit_amount_cents, quantity, position)
SELECT 'item-' || orders.id, orders.id, orders.product_id, products.title, orders.amount_cents, 1, 0
  FROM orders JOIN products ON products.id = orders.product_id
 WHERE NOT EXISTS (SELECT 1 FROM order_items WHERE order_items.order_id = orders.id);
