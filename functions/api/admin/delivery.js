import { LICENSES } from "../../../public/assets/js/licenses.js";
import { BALANCE_PRODUCT } from "../../_balance.js";
import { keygenProblem, keygenReady, prepareProduct } from "../../_keygen.js";
import { deliverWaiting, messageCustomer } from "../../_delivery.js";
import { bool, error, json, licensePrices, nowIso, requireAdmin, sameOrigin, text } from "../../_shared.js";

const MAX_KEYS = 1000;
const MAX_KEY_LENGTH = 500;

/**
 * Every product's delivery setup, or one product's. stock has an entry for each license length on sale,
 * or a single "" for a product without lengths. A length that is no longer sold stays in the list
 * while it has unused keys or a customer waiting.
 */
async function setups(env, productId = "") {
  const [products, keys, waiting, prices] = await Promise.all([
    env.DB.prepare(
      `SELECT products.id AS productId, products.title, COALESCE(product_delivery.uses_keys, 0) AS usesKeys,
              COALESCE(product_delivery.key_source, 'list') AS keySource,
              COALESCE((SELECT keygen_id FROM keygen_products WHERE product_id = products.id), '') AS keygenId,
              COALESCE(product_delivery.download_url, '') AS downloadUrl,
              CASE WHEN product_delivery.file_key IS NULL THEN '' ELSE product_delivery.file_name END AS fileName,
              COALESCE(product_delivery.file_size, 0) AS fileSize
         FROM products LEFT JOIN product_delivery ON product_delivery.product_id = products.id
        WHERE products.id <> ?2 AND (?1 = '' OR products.id = ?1) ORDER BY products.sort_order, products.title`
    ).bind(productId, BALANCE_PRODUCT).all(),
    env.DB.prepare(
      `SELECT product_id, license, SUM(order_item_id IS NULL) AS free, SUM(order_item_id IS NOT NULL) AS used
         FROM product_keys WHERE ?1 = '' OR product_id = ?1 GROUP BY product_id, license`
    ).bind(productId).all(),
    env.DB.prepare(
      `SELECT order_items.product_id, order_items.license, COUNT(*) AS waiting
         FROM order_items JOIN orders ON orders.id = order_items.order_id
        WHERE order_items.awaiting_stock = 1 AND order_items.delivered_at IS NULL AND orders.state = 'paid'
          AND (?1 = '' OR order_items.product_id = ?1)
        GROUP BY order_items.product_id, order_items.license`
    ).bind(productId).all(),
    licensePrices(env),
  ]);
  return products.results.map((product) => {
    const find = (rows, license) => rows.results.find((row) => row.product_id === product.productId && row.license === license);
    const onSale = prices[product.productId]?.map((item) => item.license) || [""];
    const stock = ["", ...Object.keys(LICENSES)].map((license) => ({
      license,
      onSale: onSale.includes(license),
      freeKeys: Number(find(keys, license)?.free || 0),
      usedKeys: Number(find(keys, license)?.used || 0),
      waiting: Number(find(waiting, license)?.waiting || 0),
    }));
    const total = (name) => stock.reduce((sum, item) => sum + item[name], 0);
    return {
      ...product, keySource: bool(product.usesKeys) ? product.keySource : "none", usedKeys: total("usedKeys"), waiting: total("waiting"),
      stock: stock.filter((item) => item.onSale || item.freeKeys || item.waiting),
    };
  });
}

/** Stock counts for every product. The keys themselves are never sent back. */
export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const ready = keygenReady(env);
  return json({ products: await setups(env), keygen: { ready, problem: ready ? await keygenProblem(env) : "" } });
}

/**
 * { productId, keySource, downloadUrl, keys: { "1w": ["…"] } } saves the setup, adds the keys, then serves
 * waiting orders. keySource is "none", "list" for the pasted keys, or "keygen". Keys are listed by license length, under "" for a product without lengths.
 */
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
  const batches = Object.entries(body.keys ?? {});
  if (batches.some(([license, list]) => (license && !Object.hasOwn(LICENSES, license)) || !Array.isArray(list))) {
    return error("These keys could not be read. Reload the page and try again.");
  }
  const keys = batches.flatMap(([license, list]) => list.map((key) => ({ license, key: String(key ?? "").trim() }))).filter((item) => item.key);
  if (keys.length > MAX_KEYS) return error(`Add up to ${MAX_KEYS} keys at a time.`);
  if (keys.some(({ key }) => key.length > MAX_KEY_LENGTH)) return error(`Each key can be up to ${MAX_KEY_LENGTH} characters. Put one key on each line.`);

  const { keySource } = body;
  if (!["none", "list", "keygen"].includes(keySource)) return error("Choose where the keys come from.");
  if (keySource === "keygen") {
    if (!keygenReady(env)) return error("Add the KEYGEN_TOKEN secret in Cloudflare first.", 409);
    const prices = (await licensePrices(env))[productId];
    try {
      await prepareProduct(env, productId, prices ? prices.map((item) => item.license) : [""]);
    } catch (cause) {
      console.error("Keygen setup:", cause.message);
      return error({
        access: "Keygen refused the token. Check that it is an admin token of the right account.",
        limit: "Your Keygen plan is full. Delete keys you don’t need in Keygen, or upgrade.",
        unreachable: "Keygen didn’t answer. Try again in a minute.",
      }[cause.reason] || "Keygen didn’t accept the setup. Save again, and check your Keygen account if it keeps happening.", 502);
    }
  }

  const timestamp = nowIso();
  const [, inserted] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO product_delivery (product_id, uses_keys, key_source, download_url, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(product_id) DO UPDATE SET uses_keys = excluded.uses_keys, key_source = excluded.key_source, download_url = excluded.download_url, updated_at = excluded.updated_at`
    ).bind(productId, keySource === "none" ? 0 : 1, keySource === "keygen" ? "keygen" : "list", downloadUrl, timestamp),
    // A key that was added before, used or not, is skipped, so it can't go out twice.
    env.DB.prepare(
      `INSERT INTO product_keys (product_id, license, key_value, created_at)
       SELECT ?, value ->> 'license', value ->> 'key', ? FROM json_each(?) WHERE true
       ON CONFLICT(product_id, key_value) DO NOTHING`
    ).bind(productId, timestamp, JSON.stringify(keys)),
  ]);
  const added = Number(inserted.meta?.changes || 0);
  const [before] = await setups(env, productId);
  const orders = before.waiting ? await deliverWaiting(env, productId) : [];
  if (orders.length) waitUntil(Promise.all(orders.map((id) => messageCustomer(env, request, id))));
  const [after] = orders.length ? await setups(env, productId) : [before];
  return json({ ok: true, added, skipped: keys.length - added, delivered: before.waiting - after.waiting, waiting: after.waiting });
}

/** { productId, license } removes the unused keys of one length. Keys that customers already have stay. */
export async function onRequestDelete({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const productId = text(body.productId, 80);
  if (!productId) return error("Choose a product.");
  await env.DB.prepare("DELETE FROM product_keys WHERE product_id = ? AND license = ? AND order_item_id IS NULL")
    .bind(productId, text(body.license, 20)).run();
  return json({ ok: true });
}
