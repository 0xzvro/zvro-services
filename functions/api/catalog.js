import { categoryView, error, json, productView } from "../_shared.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const [categoryRows, productRows] = await Promise.all([
    env.DB.prepare("SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order, title").all(),
    env.DB.prepare(
      `SELECT products.*, categories.default_image
         FROM products JOIN categories ON categories.id = products.category_id
        WHERE products.is_active = 1 AND categories.is_active = 1
        ORDER BY products.sort_order, products.title`
    ).all(),
  ]);
  const products = productRows.results.map(productView);
  return json({
    categories: categoryRows.results.map((row) => ({
      ...categoryView(row),
      products: products.filter((product) => product.categoryId === row.id),
    })),
  }, 200, { "cache-control": "public, max-age=30, s-maxage=60" });
}
