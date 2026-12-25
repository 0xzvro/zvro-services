import { isEmailOnly, removeDiscord, removeEmail } from "../../_accounts.js";
import { error, getUser, json, sameOrigin } from "../../_shared.js";

/**
 * { remove: "email" | "discord" } takes away one of two ways to sign in. Only the way that is not in
 * use right now can go, so the customer always keeps one that they have just shown works.
 */
export async function onRequestPost({ request, env }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  if (!user) return error("Sign in again to continue.", 401);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  if (!["email", "discord"].includes(body?.remove)) return error("Choose what to remove.");
  if (isEmailOnly(user.id) || !user.email) return error("This is the only way to sign in to your account, so it can’t be removed.", 409);
  if (body.remove === user.method) {
    return error(`You’re signed in with ${user.method === "email" ? "this email" : "Discord"} now. Sign in the other way to remove it.`, 409);
  }
  if (body.remove === "email") await removeEmail(env, user.id);
  else await removeDiscord(env, user.id, user.email);
  return json({ ok: true });
}
