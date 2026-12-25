-- Customers can add money to a store balance with crypto and pay for orders from it.
--
-- The balance is never stored as a number. It is the sum of these rows, so every change has a record.
-- amount_cents is US cents: above zero adds money, below zero takes it away.
CREATE TABLE IF NOT EXISTS balance_entries (
  id TEXT PRIMARY KEY,
  -- No ON DELETE: an account can't be removed while money is still recorded on it.
  user_id TEXT NOT NULL REFERENCES users(discord_id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
  kind TEXT NOT NULL CHECK (kind IN ('topup', 'purchase', 'refund', 'adjustment')),
  order_id TEXT REFERENCES orders(id),
  -- For adjustments: what the customer reads, and the admin who made it.
  note TEXT NOT NULL DEFAULT '',
  admin TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS balance_entries_user_idx ON balance_entries(user_id, created_at);
CREATE INDEX IF NOT EXISTS balance_entries_order_idx ON balance_entries(order_id);
-- However often a payment is looked at, a top-up is added once and an order is paid for once.
CREATE UNIQUE INDEX IF NOT EXISTS balance_entries_once_idx ON balance_entries(order_id, kind) WHERE kind IN ('topup', 'purchase');

-- A top-up is an order without products, so it uses the same crypto payments as every other order.
ALTER TABLE orders ADD COLUMN kind TEXT NOT NULL DEFAULT 'purchase' CHECK (kind IN ('purchase', 'topup'));

-- orders.product_id can't be empty, so top-ups point at this hidden product. The Dev page leaves both rows out.
INSERT OR IGNORE INTO categories (id, slug, title, is_active, sort_order, created_at, updated_at)
VALUES ('store-balance', 'store-balance', 'Store balance', 0, 9999, datetime('now'), datetime('now'));
INSERT OR IGNORE INTO products (id, category_id, slug, title, is_active, sort_order, created_at, updated_at)
VALUES ('store-balance', 'store-balance', 'store-balance', 'Store balance', 0, 9999, datetime('now'), datetime('now'));
