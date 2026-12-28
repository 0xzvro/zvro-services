import { readLoaderApp } from "../../_loader-app.js";
import { bool, error, getUser, siteUrl } from "../../_shared.js";

/** Zvro Loader itself, for signed-in customers with a paid order. Emails and messages link here too. */
export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.MEDIA) return error("Downloads are not connected yet.", 503);
  // The account page explains what happened, or starts the download again after the customer signs in.
  const toAccount = (download) => new Response(null, {
    status: 302,
    headers: { location: `${siteUrl(env, request)}/account?download=${download}`, "cache-control": "no-store" },
  });
  const user = await getUser(request, env);
  if (!user) return toAccount("loader");
  const customer = bool(user.is_admin)
    || await env.DB.prepare("SELECT 1 FROM orders WHERE discord_id = ? AND state = 'paid' AND kind = 'purchase' LIMIT 1").bind(user.id).first();
  const app = customer ? await readLoaderApp(env) : null;
  if (!app) return toAccount("unavailable");
  return new Response(app.data, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${app.name}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
