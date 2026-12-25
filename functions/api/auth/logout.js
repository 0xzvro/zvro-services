import { cookie, cookieValue, json, sha256 } from "../../_shared.js";

export async function onRequestPost({ request, env }) {
  const token = cookieValue(request, "__Host-zvro_session");
  if (token && env.DB) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "set-cookie": cookie("__Host-zvro_session", "", 0) });
}
