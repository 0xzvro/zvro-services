import { describePage, freshPage, missingPage, nameOfStore, readPage } from "./_page.js";
import { mediaUrl, text } from "./_shared.js";

const price = (cents, currency) => new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

/** /product?slug=… with the product's name, price and picture for link previews. */
export async function onRequestGet(context) {
  const { request, env } = context;
  const page = await readPage(context);
  const slug = text(new URL(request.url).searchParams.get("slug"), 80);
  if (!page.ok || !slug) return page;
  let product;
  try {
    product = await env.DB.prepare(
      `SELECT products.*, categories.title AS category,
              EXISTS (SELECT 1 FROM product_licenses WHERE product_id = products.id) AS has_licenses
         FROM products JOIN categories ON categories.id = products.category_id
        WHERE products.slug = ? AND products.is_active = 1 AND categories.is_active = 1`
    ).bind(slug).first();
  } catch { return page; } // Without the database, the page's script says what is wrong.
  if (!product) return missingPage(page);
  const cost = Number(product.price_cents) > 0 ? `${product.has_licenses ? "From " : ""}${price(Number(product.price_cents), product.currency)}` : "";
  const about = product.description.replace(/\s+/g, " ").trim() || `${product.category} product from ${nameOfStore(context)}.`;
  return freshPage(describePage(context, page, {
    title: product.title,
    description: text([cost, about].filter(Boolean).join(" · "), 200),
    path: `/product?slug=${encodeURIComponent(product.slug)}`,
    imageUrl: product.image_key ? mediaUrl(product.image_key) : "",
  }));
}
