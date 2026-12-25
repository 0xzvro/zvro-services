import { isEmailOnly, linkEmail } from "../../../_accounts.js";
import { cookie, cookieValue, createSession, error, getUser, siteUrl } from "../../../_shared.js";

/** Marks a sign-in that connects Discord to the email account that is signed in. */
export const LINK_STATE = "link.";

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    return error("Discord sign-in or the store database is not configured yet.", 503);
  }
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const savedState = cookieValue(request, "zvro_oauth_state");
  const verifier = cookieValue(request, "zvro_oauth_verifier");
  const linking = savedState.startsWith(LINK_STATE);
  const toAccount = (result, ...cookies) => {
    const headers = new Headers({ location: `${siteUrl(env, request)}/account.html${result ? `?link=${result}` : ""}` });
    for (const value of [...cookies, cookie("zvro_oauth_state", "", 0), cookie("zvro_oauth_verifier", "", 0)]) headers.append("Set-Cookie", value);
    return new Response(null, { status: 302, headers });
  };
  if (linking && state === savedState && url.searchParams.has("error")) return toAccount("cancelled");
  if (!code || !state || !savedState || state !== savedState || !verifier) {
    return error("Discord sign-in could not be verified. Please try again.", 400, {
      "set-cookie": cookie("zvro_oauth_state", "", 0),
    });
  }

  const callback = `${siteUrl(env, request)}/api/auth/discord/callback`;
  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: callback,
      code_verifier: verifier,
    }),
  });
  if (!tokenResponse.ok) return error("Discord could not complete sign-in. Please try again.", 502);
  const token = await tokenResponse.json();
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { authorization: `Bearer ${token.access_token}` },
  });
  if (!userResponse.ok) return error("Discord account details could not be read.", 502);
  const discordUser = await userResponse.json();
  const discordId = String(discordUser.id);

  // The email session and this trip to Discord together prove that both are theirs.
  const emailUser = linking ? await getUser(request, env) : null;
  if (linking) {
    if (emailUser?.method !== "email") return toAccount("expired");
    if (!isEmailOnly(emailUser.id) && emailUser.id !== discordId) return toAccount("other-discord");
    const linked = await env.DB.prepare("SELECT email FROM email_logins WHERE user_id = ?").bind(discordId).first();
    if (linked && linked.email !== emailUser.email) return toAccount("has-email");
  }
  const adminIds = String(env.ADMIN_DISCORD_IDS || "").split(/[\s,]+/).filter(Boolean);
  let hasAdminRole = false;
  if (env.DISCORD_GUILD_ID && env.ADMIN_ROLE_ID) {
    const memberResponse = await fetch(`https://discord.com/api/users/@me/guilds/${encodeURIComponent(env.DISCORD_GUILD_ID)}/member`, {
      headers: { authorization: `Bearer ${token.access_token}` },
    });
    if (memberResponse.ok) {
      const member = await memberResponse.json();
      hasAdminRole = Array.isArray(member.roles) && member.roles.includes(String(env.ADMIN_ROLE_ID));
    }
  }
  const isAdmin = adminIds.includes(discordId) || hasAdminRole ? 1 : 0;
  const avatar = discordUser.avatar
    ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=96`
    : "";
  const timestamp = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO users (discord_id, username, avatar, is_admin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(discord_id) DO UPDATE SET username = excluded.username, avatar = excluded.avatar,
       is_admin = excluded.is_admin, updated_at = excluded.updated_at`
  ).bind(discordId, String(discordUser.username || "Discord user"), avatar, isAdmin, timestamp, timestamp).run();

  const sessionTtl = Math.max(900, Math.min(12 * 60 * 60, Number(env.ADMIN_SESSION_TTL_SECONDS) || 60 * 60));
  let result = "";
  if (linking) {
    const link = await linkEmail(env, discordId, emailUser.email);
    if (!link.ok) return toAccount(link.reason);
    result = "connected";
  }
  return toAccount(result, await createSession(env, discordId, "discord", sessionTtl));
}
