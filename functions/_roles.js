// Confirmed answers are kept for a minute, so one visit to the Dev page asks Discord once.
const KEEP_MS = 60 * 1000;
const known = new Map();

export const isListedAdmin = (env, discordId) => String(env.ADMIN_DISCORD_IDS || "").split(/[\s,]+/).filter(Boolean).includes(discordId);

export const hasAdminRole = (env, member) => Boolean(env.ADMIN_ROLE_ID) && Array.isArray(member?.roles) && member.roles.includes(String(env.ADMIN_ROLE_ID));

/** How long a sign-in can open the Dev page. */
export const adminSeconds = (env) => Math.max(900, Math.min(12 * 60 * 60, Number(env.ADMIN_SESSION_TTL_SECONDS) || 60 * 60));

/**
 * Asks Discord, through the store's bot, whether an account has the admin role right now.
 * Returns true, false, or null when that can't be confirmed. Only true may open anything.
 */
export async function botConfirmsAdmin(env, discordId) {
  if (!/^\d+$/.test(discordId)) return false;
  if (isListedAdmin(env, discordId)) return true;
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID || !env.ADMIN_ROLE_ID) return null;
  const saved = known.get(discordId);
  if (saved && saved.until > Date.now()) return saved.admin;
  known.delete(discordId);

  let admin;
  try {
    const response = await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(env.DISCORD_GUILD_ID)}/members/${discordId}`, {
      headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(4000),
    });
    const result = await response.json();
    if (response.ok && Array.isArray(result.roles)) admin = hasAdminRole(env, result);
    // Unknown Member: the account has left the server. Any other refusal is a problem with the bot.
    else if (response.status === 404 && result.code === 10007) admin = false;
    else {
      console.error("Discord roles could not be read:", response.status, Number(result.code) || "");
      return null;
    }
  } catch {
    return null;
  }
  if (known.size > 500) known.clear();
  known.set(discordId, { admin, until: Date.now() + KEEP_MS });
  return admin;
}
