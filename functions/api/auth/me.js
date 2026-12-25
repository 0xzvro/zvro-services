import { isEmailOnly } from "../../_accounts.js";
import { emailReady } from "../../_email.js";
import { balanceOf } from "../../_balance.js";
import { adminAccess, error, getUser, json } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  return json({
    user: user ? {
      id: user.id, username: user.username, avatar: user.avatar, isAdmin: (await adminAccess(env, user)).ok,
      email: user.email, hasDiscord: !isEmailOnly(user.id), method: user.method,
      balanceCents: await balanceOf(env, user.id),
    } : null,
    // Tells the pages whether to offer email next to Discord.
    emailSignIn: emailReady(env),
  });
}
