import { coinsOnSale } from "../_chains.js";
import { checkPayments } from "../_crypto.js";
import { retryKeygen } from "../_delivery.js";
import { keygenProblem } from "../_keygen.js";
import { bool, cardReady, categoryView, error, json, licensePrices, productView } from "../_shared.js";

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const [categoryRows, productRows, prices, stock, problem] = await Promise.all([
    env.DB.prepare("SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order, title").all(),
    env.DB.prepare(
      `SELECT products.*, categories.default_image, COALESCE(product_delivery.uses_keys, 0) AS gives_key,
              COALESCE(product_delivery.key_source = 'keygen', 0) AS from_keygen,
              COALESCE(product_delivery.download_url <> '' OR product_delivery.file_key IS NOT NULL, 0) AS gives_download
         FROM products JOIN categories ON categories.id = products.category_id
         LEFT JOIN product_delivery ON product_delivery.product_id = products.id
        WHERE products.is_active = 1 AND categories.is_active = 1
        ORDER BY products.sort_order, products.title`
    ).all(),
    licensePrices(env),
    env.DB.prepare("SELECT DISTINCT product_id, license FROM product_keys WHERE order_item_id IS NULL").all(),
    keygenProblem(env),
  ]);
  const inStock = new Set(stock.results.map((row) => `${row.product_id} ${row.license}`));
  const products = productRows.results.map((row) => {
    const soldOut = (license) => bool(row.gives_key) && (bool(row.from_keygen) ? Boolean(problem) : !inStock.has(`${row.id} ${license}`));
    // With license lengths, each has its own price and stock, and priceCents is the lowest price.
    const licenses = (prices[row.id] || []).map((item) => ({ ...item, soldOut: soldOut(item.license) }));
    return {
      ...productView(row), licenses,
      soldOut: licenses.length ? licenses.every((item) => item.soldOut) : soldOut(""),
      // What arrives by itself after payment. Neither means an admin delivers it by hand.
      delivery: { key: bool(row.gives_key), download: bool(row.gives_download) },
    };
  });
  // Finishes crypto orders whose customer has closed the payment page.
  if (coinsOnSale(env).length) waitUntil(checkPayments(env, request, waitUntil).catch(() => {}));
  waitUntil(retryKeygen(env, request, waitUntil).catch((cause) => console.error("Keygen retry failed:", cause.message)));
  return json({
    payments: { card: cardReady(env), crypto: coinsOnSale(env) },
    categories: categoryRows.results.map((row) => ({
      ...categoryView(row),
      products: products.filter((product) => product.categoryId === row.id),
    })),
  }, 200, { "cache-control": "public, max-age=30, s-maxage=60" });
}
