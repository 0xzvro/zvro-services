import { categoryPath } from "./_category.js";
import { siteUrl } from "./_shared.js";

const escape = (value) => value.replace(/[&<>"']/g, (mark) => `&#${mark.charCodeAt(0)};`);

/** Every public page, for search engines. */
export async function onRequestGet({ request, env }) {
  const site = siteUrl(env, request);
  const paths = ["/", "/status"];
  if (env.DB) {
    const [categories, products] = await env.DB.batch([
      env.DB.prepare("SELECT slug FROM categories WHERE is_active = 1 ORDER BY sort_order, title"),
      env.DB.prepare(
        `SELECT products.slug FROM products JOIN categories ON categories.id = products.category_id
          WHERE products.is_active = 1 AND categories.is_active = 1 ORDER BY products.sort_order, products.title`
      ),
    ]);
    paths.push(...categories.results.map((row) => categoryPath(row.slug)),
      ...products.results.map((row) => `/product?slug=${encodeURIComponent(row.slug)}`));
  }
  const urls = paths.map((path) => `  <url><loc>${escape(site + path)}</loc></url>`).join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
