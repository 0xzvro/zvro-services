-- Customers can sign in with an email address instead of Discord.
--
-- users.discord_id stays the account id that sessions and orders point at. A Discord account
-- keeps its Discord id there. An email account gets "email:<uuid>", which can never be a Discord id,
-- because those are only digits. The table is not rebuilt: dropping it would sign everyone out and
-- detach every order from its customer.
--
-- email is set only on email accounts, and the CHECK means such an account can never be an admin.
ALTER TABLE users ADD COLUMN email TEXT CHECK (email IS NULL OR is_admin = 0);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email);

-- One row for each code sent. Rows also count towards the sending limits, so they stay for a day
-- after use and are then removed by functions/api/auth/email/start.js.
CREATE TABLE IF NOT EXISTS email_codes (
  -- Hash of the token in the browser that asked. Only that browser can use the code.
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  -- Hash of the token and the code together, so the code can't be worked out from the database.
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  network TEXT NOT NULL DEFAULT '',
  used_at TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS email_codes_email_idx ON email_codes(email, created_at);
CREATE INDEX IF NOT EXISTS email_codes_network_idx ON email_codes(network, created_at);
CREATE INDEX IF NOT EXISTS email_codes_created_idx ON email_codes(created_at);

-- order_items.discord_state now holds the state of the delivery message however it is sent:
-- by Discord to a Discord account, by email to an email account.
