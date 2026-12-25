import { error, json, nowIso, sameOrigin, siteUrl, text } from "../_shared.js";

export async function onRequestPost({ request, env }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.DB || !env.STRIPE_SECRET_KEY) return error("Checkout is not connected yet. Please try again later.", 503);
  let body;
  try { body = await request.json(); } catch { return error("Choose a product to check out."); }
  const id = text(body.productId, 80);
  const quantity = Number(body.quantity || 1);
  if (!id || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) return error("Choose a valid product and quantity.");
  const product = await env.DB.prepare(
    `SELECT products.*, categories.slug AS category_slug
       FROM products JOIN categories ON categories.id = products.category_id
      WHERE products.id = ? AND products.is_active = 1 AND categories.is_active = 1 LIMIT 1`
  ).bind(id).first();
  if (!product) return error("This product is no longer available.", 404);
  if (Number(product.price_cents) <= 0) return error("This product does not have a checkout price yet.", 409);

  const base = siteUrl(env, request);
  const payload = new URLSearchParams({
    mode: "payment",
    success_url: `${base}/checkout/success.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/category.html?slug=${encodeURIComponent(product.category_slug)}&checkout=cancelled`,
    "line_items[0][quantity]": String(quantity),
    "line_items[0][price_data][currency]": String(product.currency || "usd").toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(product.price_cents),
    "line_items[0][price_data][product_data][name]": String(product.title),
    "line_items[0][price_data][product_data][description]": String(product.description || product.title).slice(0, 500),
    "metadata[product_id]": String(product.id),
    "metadata[category_slug]": String(product.category_slug),
  });
  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: payload,
  });
  const session = await stripeResponse.json();
  if (!stripeResponse.ok || !session.url) return error("Checkout could not be started. Please try again or contact support.", 502);
  const timestamp = nowIso();
  await env.DB.prepare(
    `INSERT INTO orders (id, product_id, stripe_session_id, amount_cents, currency, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(stripe_session_id) DO NOTHING`
  ).bind(crypto.randomUUID(), String(product.id), String(session.id), Number(product.price_cents) * quantity,
    String(product.currency || "usd").toLowerCase(), timestamp, timestamp).run();
  return json({ url: session.url });
}
