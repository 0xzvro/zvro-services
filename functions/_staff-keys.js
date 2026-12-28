import { deliverItem } from "./_delivery.js";
import { setKeysActive } from "./_keygen.js";
import { licensePrices, nowIso } from "./_shared.js";
import { withLicense } from "../public/assets/js/licenses.js";

/**
 * Keys that staff make with the Discord command. They are saved as a paid order of $0, so they work in Zvro
 * Loader and are listed, searched and turned off on the Dev page like any other. stripe_session_id starts with
 * "staff:" and payment_intent_id says who made them.
 */
export const IS_STAFF_ORDER = "orders.stripe_session_id LIKE 'staff:%'";

/** Products that have keys, with the lengths on sale. A product without lengths has a single "". */
export async function keyProducts(env) {
  const [products, prices] = await Promise.all([
    env.DB.prepare(
      `SELECT products.id, products.title FROM products JOIN product_delivery ON product_delivery.product_id = products.id
        WHERE product_delivery.uses_keys = 1 ORDER BY products.sort_order, products.title`
    ).all(),
    licensePrices(env),
  ]);
  return products.results.map((product) => ({ ...product, licenses: prices[product.id]?.map((item) => item.license) || [""] }));
}

const PROBLEMS = {
  limit: "Your Keygen plan is full. Delete keys you don’t need in Keygen, or upgrade.",
  access: "Keygen refused the token. Check KEYGEN_TOKEN in Cloudflare.",
  unreachable: "Keygen didn’t answer. Try again in a minute.",
};

/** requestId makes sure one command can't make keys twice. Returns { keys, title, orderId } or { problem }. */
export async function makeStaffKeys(env, { product, license, amount, staffName, requestId }) {
  const orderId = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const title = withLicense(product.title, license);
  const timestamp = nowIso();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO orders (id, product_id, discord_id, stripe_session_id, payment_intent_id, amount_cents, currency, state, created_at, updated_at)
         VALUES (?1, ?2, NULL, ?3, ?4, 0, 'usd', 'paid', ?5, ?5)`
      ).bind(orderId, product.id, `staff:${requestId}`, staffName, timestamp),
      env.DB.prepare("INSERT INTO order_items (id, order_id, product_id, license, title, unit_amount_cents, quantity) VALUES (?, ?, ?, ?, ?, 0, ?)")
        .bind(itemId, orderId, product.id, license, title, amount),
    ]);
  } catch (cause) {
    if (/UNIQUE/.test(String(cause?.message))) return { problem: "Those keys were already made. Look under Orders on the Dev page." };
    throw cause;
  }
  await deliverItem(env, itemId);
  const [item, keys, waiting] = await env.DB.batch([
    env.DB.prepare("SELECT delivered_at FROM order_items WHERE id = ?").bind(itemId),
    env.DB.prepare("SELECT key_value FROM product_keys WHERE order_item_id = ? ORDER BY id").bind(itemId),
    env.DB.prepare("SELECT problem FROM keygen_keys WHERE order_item_id = ? AND keygen_id IS NULL ORDER BY problem DESC LIMIT 1").bind(itemId),
  ]);
  if (item.results[0].delivered_at) return { keys: keys.results.map((row) => row.key_value), title, orderId };

  // Nobody is waiting for these, so the order ends here. Keys that were already made in Keygen are turned off.
  await env.DB.prepare("UPDATE orders SET state = 'failed', updated_at = ? WHERE id = ?").bind(nowIso(), orderId).run();
  await setKeysActive(env, orderId, false);
  return { problem: waiting.results.length ? PROBLEMS[waiting.results[0].problem] || PROBLEMS.unreachable : "There are not enough unused keys in stock. Add keys under Automatic delivery on the Dev page." };
}
