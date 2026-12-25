-- Crypto payments go straight to the store's own wallets. The addresses are in wrangler.toml.
-- Every order asks for a slightly different amount, and that amount is how its payment is recognized.
-- Amounts are whole numbers of the coin's smallest unit (satoshi, lamport, millionth of a USDT).
CREATE TABLE IF NOT EXISTS crypto_payments (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  coin TEXT NOT NULL,
  address TEXT NOT NULL,
  amount_units INTEGER NOT NULL CHECK (amount_units > 0),
  -- The customer is asked to pay before quote_until. Money that arrives before accept_until still counts.
  quote_until TEXT NOT NULL,
  accept_until TEXT NOT NULL,
  -- Set as soon as a payment is seen, which can be before it is confirmed.
  txid TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS crypto_payments_amount_idx ON crypto_payments(coin, amount_units, created_at);

-- Confirmed transactions that touched a store address. One transaction can pay for one order only.
-- amount_units is 0 for anything that did not bring money in, so it is not looked up again.
CREATE TABLE IF NOT EXISTS crypto_transactions (
  coin TEXT NOT NULL,
  txid TEXT NOT NULL,
  amount_units INTEGER NOT NULL,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  -- 1 when an admin has dealt with money that matched no order.
  dismissed INTEGER NOT NULL DEFAULT 0,
  block_time TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (coin, txid)
);

-- When each coin was last looked up, so many open pages do not flood the public block explorers.
CREATE TABLE IF NOT EXISTS crypto_checks (
  coin TEXT PRIMARY KEY,
  checked_at TEXT NOT NULL
);
