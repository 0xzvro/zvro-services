import { coinsOnSale } from "../_chains.js";
import { checkPayments } from "../_crypto.js";
import { bool, categoryView, error, json, productView } from "../_shared.js";

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const [categoryRows, productRows] = await Promise.all([
    env.DB.prepare("SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order, title").all(),
    env.DB.prepare(
      `SELECT products.*, categories.default_image,
              EXISTS (SELECT 1 FROM product_delivery WHERE product_id = products.id AND uses_keys = 1)
                AND NOT EXISTS (SELECT 1 FROM product_keys WHERE product_id = products.id AND order_item_id IS NULL) AS sold_out
         FROM products JOIN categories ON categories.id = products.category_id
        WHERE products.is_active = 1 AND categories.is_active = 1
        ORDER BY products.sort_order, products.title`
    ).all(),
  ]);
  const products = productRows.results.map((row) => ({ ...productView(row), soldOut: bool(row.sold_out) }));
  // Finishes crypto orders whose customer has closed the payment page.
  if (coinsOnSale(env).length) waitUntil(checkPayments(env, request, waitUntil).catch(() => {}));
  return json({
    payments: { card: Boolean(env.STRIPE_SECRET_KEY), crypto: coinsOnSale(env) },
    categories: categoryRows.results.map((row) => ({
      ...categoryView(row),
      products: products.filter((product) => product.categoryId === row.id),
    })),
  }, 200, { "cache-control": "public, max-age=30, s-maxage=60" });
}
