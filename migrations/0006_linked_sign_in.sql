-- One account can be opened with Discord and with an email address.
--
-- An account with Discord always has the Discord id as its users.discord_id, whether or not an email
-- was added. An account with only an email has "email:<uuid>". Linking the two keeps the Discord
-- account and moves the email account's orders and address to it.
CREATE TABLE IF NOT EXISTS email_logins (
  email TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(discord_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

-- users.email from migration 0005 is only read for accounts made before this table was in use.
INSERT OR IGNORE INTO email_logins (email, user_id, created_at)
SELECT email, discord_id, created_at FROM users WHERE email IS NOT NULL;

-- How this session was opened. The Dev page only accepts 'discord', so a mailbox can't open it.
ALTER TABLE sessions ADD COLUMN method TEXT NOT NULL DEFAULT 'discord' CHECK (method IN ('discord', 'email'));

CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(discord_id);
