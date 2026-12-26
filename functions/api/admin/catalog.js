import { LICENSES } from "../../../public/assets/js/licenses.js";
import { BALANCE_PRODUCT } from "../../_balance.js";
import { bool, categoryView, error, json, licensePrices, mediaUrl, nowIso, productView, requireAdmin, sameOrigin, slugify, STATUSES, text } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const [categories, products, prices] = await Promise.all([
    env.DB.prepare("SELECT * FROM categories WHERE id <> ? ORDER BY sort_order, title").bind(BALANCE_PRODUCT).all(),
    env.DB.prepare(
      `SELECT products.*, categories.default_image
         FROM products JOIN categories ON categories.id = products.category_id
        WHERE products.id <> ? ORDER BY products.sort_order, products.title`
    ).bind(BALANCE_PRODUCT).all(),
    licensePrices(env),
  ]);
  return json({
    categories: categories.results.map((row) => ({ ...categoryView(row), imageKey: row.image_key || "" })),
    products: products.results.map((row) => ({ ...productView(row), licenses: prices[row.id] || [], imageKey: row.image_key || "", sourceKey: row.source_key || "" })),
    admin: { id: auth.user.id, username: auth.user.username, avatar: auth.user.avatar },
  });
}

/** Reads [{ license, priceCents }]. Returns null when anything in it is not valid. */
function readLicenses(list) {
  if (!Array.isArray(list)) return null;
  const valid = list.every((item) => typeof item?.license === "string" && Object.hasOwn(LICENSES, item.license)
    && Number.isInteger(item.priceCents) && item.priceCents > 0 && item.priceCents <= 99999999);
  return valid && new Set(list.map((item) => item.license)).size === list.length ? list : null;
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const kind = body.kind;
  const timestamp = nowIso();

  try {
    if (kind === "category") {
      const title = text(body.title, 100);
      const slug = slugify(body.slug || title);
      if (!title || !slug) return error("Category title and a usable slug are required.");
      const id = text(body.id, 80) || crypto.randomUUID();
      const record = {
        id,
        slug,
        title,
        description: text(body.description, 500),
        imageKey: text(body.imageKey, 180) || null,
        defaultImage: text(body.defaultImage, 300),
        active: bool(body.active) ? 1 : 0,
        sortOrder: Number.isFinite(Number(body.sortOrder)) ? Math.max(0, Math.min(9999, Number(body.sortOrder))) : 0,
      };
      await env.DB.prepare(
        `INSERT INTO categories (id, slug, title, description, image_key, default_image, is_active, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET slug = excluded.slug, title = excluded.title, description = excluded.description,
           image_key = excluded.image_key, default_image = excluded.default_image, is_active = excluded.is_active,
           sort_order = excluded.sort_order, updated_at = excluded.updated_at`
      ).bind(record.id, record.slug, record.title, record.description, record.imageKey, record.defaultImage, record.active,
        record.sortOrder, timestamp, timestamp).run();
      return json({ ok: true, id, imageUrl: record.imageKey ? mediaUrl(record.imageKey) : record.defaultImage });
    }

    if (kind === "product") {
      const title = text(body.title, 120);
      const slug = slugify(body.slug || title);
      const categoryId = text(body.categoryId, 80);
      const priceCents = Number(body.priceCents);
      // Left out means the lengths stay as they are. An empty list means the product has one price.
      const licenses = body.licenses === undefined ? [] : readLicenses(body.licenses);
      if (!licenses) return error("Give each license length a price above zero, or leave it empty.");
      const currency = text(body.currency || "usd", 3).toLowerCase();
      if (!title || !slug || !categoryId) return error("Product title, slug, and category are required.");
      if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 99999999) return error("Enter a valid price in cents.");
      if (!/^[a-z]{3}$/.test(currency)) return error("Currency must be a three-letter code.");
      const status = text(body.status || "operational", 20);
      if (!STATUSES.includes(status)) return error("Choose a valid product status.");
      const category = await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(categoryId).first();
      if (!category) return error("Choose an existing category.");
      const id = text(body.id, 80) || crypto.randomUUID();
      const record = {
        id, categoryId, slug, title,
        description: text(body.description, 2000),
        priceCents,
        currency,
        status,
        imageKey: text(body.imageKey, 180) || null,
        sourceKey: text(body.sourceKey, 180) || null,
        active: bool(body.active) ? 1 : 0,
        sortOrder: Number.isFinite(Number(body.sortOrder)) ? Math.max(0, Math.min(9999, Number(body.sortOrder))) : 0,
      };
      const saveProduct = env.DB.prepare(
        `INSERT INTO products (id, category_id, slug, title, description, price_cents, currency, status, image_key, source_key, is_active, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET category_id = excluded.category_id, slug = excluded.slug, title = excluded.title,
           description = excluded.description, price_cents = excluded.price_cents, currency = excluded.currency, status = excluded.status,
           image_key = excluded.image_key, source_key = excluded.source_key, is_active = excluded.is_active,
           sort_order = excluded.sort_order, updated_at = excluded.updated_at`
      ).bind(record.id, record.categoryId, record.slug, record.title, record.description, record.priceCents, record.currency, record.status,
        record.imageKey, record.sourceKey, record.active, record.sortOrder, timestamp, timestamp);
      await env.DB.batch([
        saveProduct,
        ...(body.licenses === undefined ? [] : [env.DB.prepare("DELETE FROM product_licenses WHERE product_id = ?").bind(id)]),
        ...licenses.map((item) => env.DB.prepare("INSERT INTO product_licenses (product_id, license, price_cents) VALUES (?, ?, ?)")
          .bind(id, item.license, item.priceCents)),
        // The product's own price is then the lowest one, for everything that shows "from".
        env.DB.prepare("UPDATE products SET price_cents = COALESCE((SELECT MIN(price_cents) FROM product_licenses WHERE product_id = ?1), price_cents) WHERE id = ?1").bind(id),
      ]);
      return json({ ok: true, id, imageUrl: record.imageKey ? mediaUrl(record.imageKey) : "" });
    }
  } catch (cause) {
    if (String(cause?.message || cause).includes("UNIQUE constraint failed")) return error("That slug is already in use. Choose a different one.", 409);
    return error("The catalog change could not be saved.", 500);
  }
  return error("Choose a category or product record type.");
}

export async function onRequestDelete({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const id = text(body.id, 80);
  if (!id) return error("Choose a record to remove.");
  if (body.kind === "category") {
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM products WHERE category_id = ?").bind(id).first();
    if (Number(count?.count || 0) > 0) return error("Move or remove the products in this category first.", 409);
    await env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  if (body.kind === "product") {
    // Orders keep a link to the product, and through it to the keys customers were given.
    const sold = await env.DB.prepare(
      "SELECT EXISTS (SELECT 1 FROM orders WHERE product_id = ?1) OR EXISTS (SELECT 1 FROM order_items WHERE product_id = ?1) AS sold"
    ).bind(id).first();
    if (sold?.sold) return error("This product has orders, so it can’t be deleted. Edit it and turn off “Show in store” instead.", 409);
    const file = await env.DB.prepare("SELECT file_key FROM product_delivery WHERE product_id = ?").bind(id).first();
    await env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
    if (file?.file_key && env.MEDIA) await env.MEDIA.delete(file.file_key);
    return json({ ok: true });
  }
  return error("Choose a category or product record type.");
}
