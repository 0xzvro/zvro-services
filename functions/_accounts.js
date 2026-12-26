import { nowIso } from "./_shared.js";

/** An account that only has an email address. Every other account id is a Discord id. */
export const isEmailOnly = (userId) => userId.startsWith("email:");

/** The account an address opens, or null. */
async function ownerOf(env, email) {
  // Accounts made between migration 0006 and the code that uses it are only in users.email.
  await env.DB.prepare(
    "INSERT OR IGNORE INTO email_logins (email, user_id, created_at) SELECT email, discord_id, created_at FROM users WHERE email = ?"
  ).bind(email).run();
  return (await env.DB.prepare("SELECT user_id FROM email_logins WHERE email = ?").bind(email).first())?.user_id || null;
}

const newEmailUser = (env, userId, email, timestamp) => env.DB.prepare(
  "INSERT INTO users (discord_id, username, avatar, is_admin, created_at, updated_at) VALUES (?1, ?2, '', 0, ?3, ?3)"
).bind(userId, email, timestamp);

/** The account for a proven address. Makes one the first time. */
export async function accountForEmail(env, email) {
  const owner = await ownerOf(env, email);
  if (owner) return owner;
  const userId = `email:${crypto.randomUUID()}`;
  const timestamp = nowIso();
  try {
    await env.DB.batch([
      newEmailUser(env, userId, email, timestamp),
      env.DB.prepare("INSERT INTO email_logins (email, user_id, created_at) VALUES (?, ?, ?)").bind(email, userId, timestamp),
    ]);
    return userId;
  } catch (cause) {
    // Another sign-in made the account at the same moment. The batch left nothing behind.
    const winner = await ownerOf(env, email);
    if (winner) return winner;
    throw cause;
  }
}

/**
 * Lets a proven address open a Discord account. Only call this once the customer has proven both.
 * If the address has an email-only account, its orders and balance move over and that account ends.
 * Returns { ok, moved } or { ok: false, reason }: "has-email" when the Discord account has another
 * address, "taken" when the address belongs to another Discord account.
 */
export async function linkEmail(env, discordId, email) {
  const current = await env.DB.prepare("SELECT email FROM email_logins WHERE user_id = ?").bind(discordId).first();
  if (current) return current.email === email ? { ok: true, moved: 0 } : { ok: false, reason: "has-email" };
  const owner = await ownerOf(env, email);
  if (owner && !isEmailOnly(owner)) return { ok: false, reason: "taken" };
  const timestamp = nowIso();
  if (!owner) {
    await env.DB.prepare("INSERT INTO email_logins (email, user_id, created_at) VALUES (?, ?, ?)").bind(email, discordId, timestamp).run();
    return { ok: true, moved: 0 };
  }
  // One transaction: either everything moves or nothing does. The orders, the balance and the address have to
  // move first, because deleting a user clears its orders' customer and removes its address and sessions.
  const [orders] = await env.DB.batch([
    env.DB.prepare("UPDATE orders SET discord_id = ? WHERE discord_id = ?").bind(discordId, owner),
    env.DB.prepare("UPDATE balance_entries SET user_id = ? WHERE user_id = ?").bind(discordId, owner),
    env.DB.prepare("UPDATE email_logins SET user_id = ? WHERE user_id = ?").bind(discordId, owner),
    env.DB.prepare("DELETE FROM users WHERE discord_id = ?").bind(owner),
  ]);
  return { ok: true, moved: orders.meta.changes };
}

/** The address stops opening the account, also where it is signed in now. Discord still does. */
export async function removeEmail(env, discordId) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM email_logins WHERE user_id = ?").bind(discordId),
    env.DB.prepare("DELETE FROM sessions WHERE discord_id = ? AND method = 'email'").bind(discordId),
  ]);
}

/** Discord stops opening the account. Its orders, balance and email sessions carry on under a new email-only account. */
export async function removeDiscord(env, discordId, email) {
  const userId = `email:${crypto.randomUUID()}`;
  await env.DB.batch([
    newEmailUser(env, userId, email, nowIso()),
    env.DB.prepare("UPDATE orders SET discord_id = ? WHERE discord_id = ?").bind(userId, discordId),
    env.DB.prepare("UPDATE balance_entries SET user_id = ? WHERE user_id = ?").bind(userId, discordId),
    env.DB.prepare("UPDATE email_logins SET user_id = ? WHERE user_id = ?").bind(userId, discordId),
    env.DB.prepare("UPDATE sessions SET discord_id = ? WHERE discord_id = ? AND method = 'email'").bind(userId, discordId),
    env.DB.prepare("DELETE FROM users WHERE discord_id = ?").bind(discordId),
  ]);
}
