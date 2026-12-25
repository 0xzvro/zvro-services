import { cookie, error, randomToken, siteUrl } from "../../../_shared.js";

async function challengeFor(verifier) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_CLIENT_ID) return error("Discord sign-in is not configured yet.", 503);
  const state = randomToken(24);
  const verifier = randomToken(48);
  const callback = `${siteUrl(env, request)}/api/auth/discord/callback`;
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "identify guilds.members.read");
  url.searchParams.set("redirect_uri", callback);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", await challengeFor(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  const headers = new Headers({ location: url.toString() });
  headers.append("Set-Cookie", cookie("zvro_oauth_state", state, 600));
  headers.append("Set-Cookie", cookie("zvro_oauth_verifier", verifier, 600));
  return new Response(null, { status: 302, headers });
}
