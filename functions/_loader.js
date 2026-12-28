import { error, text } from "./_shared.js";

/**
 * Files of products with Keygen keys are handed out only by Zvro Loader, the Windows app, and never as a
 * link. The rule, for a product_delivery row. A product with a pasted key list or no key keeps its link.
 */
export const LOADER_ONLY = "(product_delivery.file_key IS NOT NULL AND product_delivery.uses_keys = 1 AND product_delivery.key_source = 'keygen')";

/** Reads { key, device } from the app. device is a SHA-256 the app makes from the Windows installation. */
export async function readLoaderRequest(request, env) {
  if (!env.DB) return { response: error("The store is not connected yet.", 503) };
  let body;
  try { body = await request.json(); } catch { return { response: error("Send valid JSON.") }; }
  const key = text(body?.key, 200);
  const device = text(body?.device, 64);
  if (!key || !/^[a-f0-9]{64}$/.test(device)) return { response: error("The request is incomplete.") };
  // Only keys this store made are passed on to Keygen, so guessing keys can't use up its daily requests.
  const row = await env.DB.prepare(
    `SELECT keygen_keys.keygen_id AS licenseId, keygen_products.keygen_id AS keygenProduct, orders.state,
            product_delivery.file_key AS fileKey
       FROM keygen_keys
       JOIN order_items ON order_items.id = keygen_keys.order_item_id
       JOIN orders ON orders.id = order_items.order_id
       JOIN keygen_products ON keygen_products.product_id = order_items.product_id
       LEFT JOIN product_delivery ON product_delivery.product_id = order_items.product_id
      WHERE keygen_keys.key_value = ? AND keygen_keys.keygen_id IS NOT NULL`
  ).bind(key).first();
  if (!row) return { response: error("That key was not found. Check it for typos.", 404) };
  if (row.state !== "paid") return { response: error("This key is no longer active.", 403) };
  return { key, device, name: text(body?.name, 60), ...row };
}
