import { error, getUser, json } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  return json({ user: user ? { id: user.id, username: user.username, avatar: user.avatar, isAdmin: !!user.is_admin } : null });
}
