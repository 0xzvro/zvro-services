import { cookie, cookieValue, error, json, randomToken, sha256, siteUrl } from "../../../_shared.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    return error("Discord sign-in or the store database is not configured yet.", 503);
  }
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const savedState = cookieValue(request, "zvro_oauth_state");
  const verifier = cookieValue(request, "zvro_oauth_verifier");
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
  const isAdmin = adminIds.includes(String(discordUser.id)) || hasAdminRole ? 1 : 0;
  const avatar = discordUser.avatar
    ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=96`
    : "";
  const timestamp = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO users (discord_id, username, avatar, is_admin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(discord_id) DO UPDATE SET username = excluded.username, avatar = excluded.avatar,
       is_admin = excluded.is_admin, updated_at = excluded.updated_at`
  ).bind(String(discordUser.id), String(discordUser.username || "Discord user"), avatar, isAdmin, timestamp, timestamp).run();

  const sessionToken = randomToken(32);
  const sessionTtl = Math.max(900, Math.min(12 * 60 * 60, Number(env.ADMIN_SESSION_TTL_SECONDS) || 60 * 60));
  const expiresAt = new Date(Date.now() + sessionTtl * 1000).toISOString();
  await env.DB.prepare("INSERT INTO sessions (token_hash, discord_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(sessionToken), String(discordUser.id), timestamp, expiresAt).run();
  const headers = new Headers({ location: `${siteUrl(env, request)}/account.html` });
  headers.append("Set-Cookie", cookie("__Host-zvro_session", sessionToken, sessionTtl));
  headers.append("Set-Cookie", cookie("zvro_oauth_state", "", 0));
  headers.append("Set-Cookie", cookie("zvro_oauth_verifier", "", 0));
  return new Response(null, { status: 302, headers });
}
