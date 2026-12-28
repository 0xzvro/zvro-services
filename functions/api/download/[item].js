import { LOADER_ONLY } from "../../_loader.js";
import { error, getUser, siteUrl } from "../../_shared.js";

/** Sends the browser to the account page, which explains what happened. */
function toAccount(env, request, download) {
  return new Response(null, {
    status: 302,
    headers: { location: `${siteUrl(env, request)}/account?download=${encodeURIComponent(download)}`, "cache-control": "no-store" },
  });
}

function attachment(name) {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const full = encodeURIComponent(name).replace(/['()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${plain}"; filename*=UTF-8''${full}`;
}

/**
 * The uploaded file of one delivered order line. The address is not a secret: every download checks
 * that the signed-in customer owns the line, that it is paid, and that it has been delivered.
 * Files that belong to Zvro Loader are never given out here.
 */
export async function onRequestGet({ request, env, params }) {
  if (!env.DB || !env.MEDIA) return error("Downloads are not connected yet.", 503);
  const itemId = String(params.item || "");
  if (!/^[\w-]{1,80}$/.test(itemId)) return error("Download not found.", 404);
  const user = await getUser(request, env);
  // The account page starts the download again after the customer signs in.
  if (!user) return toAccount(env, request, itemId);
  const file = await env.DB.prepare(
    `SELECT product_delivery.file_key, product_delivery.file_name FROM order_items
       JOIN orders ON orders.id = order_items.order_id
       JOIN product_delivery ON product_delivery.product_id = order_items.product_id
      WHERE order_items.id = ? AND orders.discord_id = ? AND orders.state = 'paid'
        AND order_items.delivered_at IS NOT NULL AND product_delivery.file_key IS NOT NULL
        AND NOT ${LOADER_ONLY}`
  ).bind(itemId, user.id).first();
  if (!file) return toAccount(env, request, "unavailable");

  // A paused download may only carry on if the file is still the same one.
  let partial = request.headers.has("Range");
  const expected = request.headers.get("If-Range");
  if (partial && expected) partial = (await env.MEDIA.head(file.file_key))?.httpEtag === expected;
  let object;
  try {
    object = await env.MEDIA.get(file.file_key, partial ? { range: request.headers } : undefined);
  } catch (cause) {
    if (partial && /10039/.test(String(cause?.message))) return error("That part of the file does not exist.", 416);
    throw cause;
  }
  if (!object) return toAccount(env, request, "unavailable");

  const start = (partial && object.range?.offset) || 0;
  const length = partial ? object.range?.length ?? object.size - start : object.size;
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "content-disposition": attachment(file.file_name),
    "content-length": String(length),
    "accept-ranges": "bytes",
    etag: object.httpEtag,
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  });
  if (length === object.size) return new Response(object.body, { headers });
  headers.set("content-range", `bytes ${start}-${start + length - 1}/${object.size}`);
  return new Response(object.body, { status: 206, headers });
}
