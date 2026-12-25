import { LINK_STATE } from "./callback.js";
import { cookie, error, randomToken, siteUrl } from "../../../_shared.js";

async function challengeFor(verifier) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_CLIENT_ID) return error("Discord sign-in is not configured yet.", 503);
  // The state comes back in the callback, so it also carries what this trip to Discord is for.
  const linking = new URL(request.url).searchParams.has("link");
  const state = `${linking ? LINK_STATE : ""}${randomToken(24)}`;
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
