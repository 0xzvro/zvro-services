import { deliverWaiting, messageCustomer } from "../../_delivery.js";
import { bool, error, json, nowIso, requireAdmin, sameOrigin, text } from "../../_shared.js";

const MAX_KEYS = 1000;
const MAX_KEY_LENGTH = 500;

const SUMMARY = `SELECT products.id AS productId, products.title, COALESCE(product_delivery.uses_keys, 0) AS usesKeys,
    COALESCE(product_delivery.download_url, '') AS downloadUrl,
    CASE WHEN product_delivery.file_key IS NULL THEN '' ELSE product_delivery.file_name END AS fileName,
    COALESCE(product_delivery.file_size, 0) AS fileSize,
    (SELECT COUNT(*) FROM product_keys WHERE product_id = products.id AND order_item_id IS NULL) AS freeKeys,
    (SELECT COUNT(*) FROM product_keys WHERE product_id = products.id AND order_item_id IS NOT NULL) AS usedKeys,
    (SELECT COUNT(*) FROM order_items JOIN orders ON orders.id = order_items.order_id
      WHERE order_items.product_id = products.id AND order_items.awaiting_stock = 1
        AND order_items.delivered_at IS NULL AND orders.state = 'paid') AS waiting
  FROM products LEFT JOIN product_delivery ON product_delivery.product_id = products.id`;

/** Stock counts for every product. The keys themselves are never sent back. */
export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const rows = await env.DB.prepare(`${SUMMARY} ORDER BY products.sort_order, products.title`).all();
  return json({ products: rows.results.map((row) => ({ ...row, usesKeys: bool(row.usesKeys) })) });
}

/** { productId, usesKeys, downloadUrl, keys: ["…"] } saves the setup, adds the keys, then serves waiting orders. */
export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const productId = text(body.productId, 80);
  const product = productId ? await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(productId).first() : null;
  if (!product) return error("Choose an existing product.", 404);
  const downloadUrl = text(body.downloadUrl, 2001);
  if (downloadUrl && (downloadUrl.length > 2000 || !/^https:\/\/[^\s]+$/i.test(downloadUrl) || !URL.canParse(downloadUrl))) {
    return error("The download link must be a full address that starts with https://");
  }
  const keys = [...new Set((Array.isArray(body.keys) ? body.keys : []).map((key) => String(key ?? "").trim()).filter(Boolean))];
  if (keys.length > MAX_KEYS) return error(`Add up to ${MAX_KEYS} keys at a time.`);
  if (keys.some((key) => key.length > MAX_KEY_LENGTH)) return error(`Each key can be up to ${MAX_KEY_LENGTH} characters. Put one key on each line.`);

  const timestamp = nowIso();
  const [, inserted] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO product_delivery (product_id, uses_keys, download_url, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(product_id) DO UPDATE SET uses_keys = excluded.uses_keys, download_url = excluded.download_url, updated_at = excluded.updated_at`
    ).bind(productId, bool(body.usesKeys) ? 1 : 0, downloadUrl, timestamp),
    // A key that was added before, used or not, is skipped, so it can't go out twice.
    env.DB.prepare(
      `INSERT INTO product_keys (product_id, key_value, created_at) SELECT ?, value, ? FROM json_each(?) WHERE true
       ON CONFLICT(product_id, key_value) DO NOTHING`
    ).bind(productId, timestamp, JSON.stringify(keys)),
  ]);
  const added = Number(inserted.meta?.changes || 0);
  const before = await env.DB.prepare(`${SUMMARY} WHERE products.id = ?`).bind(productId).first();
  const orders = before.waiting ? await deliverWaiting(env, productId) : [];
  if (orders.length) waitUntil(Promise.all(orders.map((id) => messageCustomer(env, request, id))));
  const after = orders.length ? await env.DB.prepare(`${SUMMARY} WHERE products.id = ?`).bind(productId).first() : before;
  return json({ ok: true, added, skipped: keys.length - added, delivered: before.waiting - after.waiting, waiting: after.waiting });
}

/** Removes the product's unused keys. Keys that customers already have stay. */
export async function onRequestDelete({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const productId = text(body.productId, 80);
  if (!productId) return error("Choose a product.");
  await env.DB.prepare("DELETE FROM product_keys WHERE product_id = ? AND order_item_id IS NULL").bind(productId).run();
  return json({ ok: true });
}
