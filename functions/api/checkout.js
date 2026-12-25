import { coinsOnSale } from "../_chains.js";
import { MAX_OPEN, openCount, startPayment, unitsFor } from "../_crypto.js";
import { canBuy, cardReady, error, getUser, json, nowIso, sameOrigin, siteUrl, text } from "../_shared.js";

const MAX_LINES = 20;
const MAX_QUANTITY = 10;

/** Reads { items: [{ productId, quantity }] }. Returns null when anything in it is not valid. */
function readItems(body) {
  if (!Array.isArray(body?.items) || !body.items.length || body.items.length > MAX_LINES) return null;
  const quantities = new Map();
  for (const item of body.items) {
    const id = text(item?.productId, 80);
    const quantity = Number(item?.quantity);
    if (!id || quantities.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null;
    quantities.set(id, quantity);
  }
  return quantities;
}

function orderStatements(env, { orderId, user, products, quantities, total, currency, reference }) {
  const timestamp = nowIso();
  return [
    env.DB.prepare(
      `INSERT INTO orders (id, product_id, discord_id, stripe_session_id, amount_cents, currency, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(orderId, products[0].id, user.id, reference, total, currency, timestamp, timestamp),
    ...products.map((product, index) => env.DB.prepare(
      `INSERT INTO order_items (id, order_id, product_id, title, unit_amount_cents, quantity, position) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), orderId, product.id, product.title, Number(product.price_cents), quantities.get(product.id), index)),
  ];
}

async function cryptoCheckout(env, order) {
  const { orderId, user, total, currency, coin } = order;
  if (currency !== "usd") return error("Only products priced in US dollars can be paid for with crypto.", 409);
  if ((await openCount(env, user.id)) >= MAX_OPEN) {
    return error("You have several crypto orders waiting for payment. Pay one from your profile, or try again later.", 429);
  }
  let units;
  try { units = await unitsFor(coin, total); } catch { return error("The current crypto price could not be loaded. Please try again in a minute.", 502); }
  await env.DB.batch(orderStatements(env, { ...order, reference: `crypto:${orderId}` }));
  if (!(await startPayment(env, orderId, coin, units))) {
    await env.DB.prepare("UPDATE orders SET state = 'failed', updated_at = ? WHERE id = ?").bind(nowIso(), orderId).run();
    return error("Too many people are paying this way right now. Try another coin.", 409);
  }
  return json({ url: `/checkout/crypto.html?order=${orderId}` });
}

export async function onRequestPost({ request, env }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.DB) return error("Checkout is not connected yet. Please try again later.", 503);
  let body;
  try { body = await request.json(); } catch { return error("Your cart could not be read. Please try again."); }
  const coin = text(body?.coin, 10);
  if (coin ? !coinsOnSale(env).includes(coin) : !cardReady(env)) return error("This way to pay is not available right now. Please choose another.", 503);
  const quantities = readItems(body);
  if (!quantities) return error("Choose valid products and quantities.");

  // Keys and downloads are delivered to the customer's profile, so an order always needs an account.
  const user = await getUser(request, env);
  if (!user) return error("Sign in to check out.", 401);

  const ids = [...quantities.keys()];
  const found = await env.DB.prepare(
    `SELECT products.*, product_delivery.uses_keys,
            (SELECT COUNT(*) FROM product_keys WHERE product_id = products.id AND order_item_id IS NULL) AS free_keys
       FROM products JOIN categories ON categories.id = products.category_id
       LEFT JOIN product_delivery ON product_delivery.product_id = products.id
      WHERE products.id IN (${ids.map(() => "?").join(", ")}) AND products.is_active = 1 AND categories.is_active = 1`
  ).bind(...ids).all();
  const products = ids.map((id) => found.results.find((row) => row.id === id));
  if (products.some((product) => !product)) return error("A product in your cart is no longer available. Remove it to continue.", 409);
  const unpriced = products.find((product) => Number(product.price_cents) <= 0);
  if (unpriced) return error(`${unpriced.title} does not have a checkout price yet. Remove it to continue.`, 409);
  const blocked = products.find((product) => !canBuy(product));
  if (blocked) return error(`${blocked.title} is unavailable right now. Remove it to continue.`, 409);
  const short = products.find((product) => product.uses_keys && Number(product.free_keys) < quantities.get(product.id));
  if (short) {
    const left = Number(short.free_keys);
    return error(left ? `Only ${left} of ${short.title} left in stock. Lower the quantity to continue.` : `${short.title} is out of stock. Remove it to continue.`, 409);
  }
  const currency = String(products[0].currency || "usd").toLowerCase();
  if (products.some((product) => String(product.currency || "usd").toLowerCase() !== currency)) {
    return error("These products are priced in different currencies. Check out one currency at a time.", 409);
  }

  const orderId = crypto.randomUUID();
  const total = products.reduce((sum, product) => sum + Number(product.price_cents) * quantities.get(product.id), 0);
  if (coin) return cryptoCheckout(env, { orderId, user, products, quantities, total, currency, coin });
  const base = siteUrl(env, request);
  const payload = new URLSearchParams({
    mode: "payment",
    client_reference_id: orderId,
    success_url: `${base}/checkout/success.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/cart.html?checkout=cancelled`,
    "metadata[order_id]": orderId,
  });
  if (user.email) payload.set("customer_email", user.email);
  products.forEach((product, index) => {
    const line = `line_items[${index}]`;
    payload.set(`${line}[quantity]`, String(quantities.get(product.id)));
    payload.set(`${line}[price_data][currency]`, currency);
    payload.set(`${line}[price_data][unit_amount]`, String(product.price_cents));
    payload.set(`${line}[price_data][product_data][name]`, String(product.title));
    payload.set(`${line}[price_data][product_data][description]`, String(product.description || product.title).slice(0, 500));
  });

  // The order is saved before Stripe is called, so nobody can pay for an order the store has no record of.
  await env.DB.batch(orderStatements(env, { orderId, user, products, quantities, total, currency, reference: `starting:${orderId}` }));

  let session = null;
  try {
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
      body: payload,
    });
    const result = await response.json();
    if (response.ok && result.url) session = result;
  } catch {
    // Handled below, the same way as a refusal from Stripe.
  }
  if (!session) {
    await env.DB.prepare("UPDATE orders SET state = 'failed', updated_at = ? WHERE id = ?").bind(nowIso(), orderId).run();
    return error("Checkout could not be started. Please try again or contact support.", 502);
  }
  await env.DB.prepare("UPDATE orders SET stripe_session_id = ? WHERE id = ?").bind(String(session.id), orderId).run();
  return json({ url: session.url });
}

/** Lets the return page follow the customer's own order after Stripe sends them back. */
export async function onRequestGet({ request, env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  if (!user) return error("Sign in to see your order.", 401);
  const order = await env.DB.prepare(
    `SELECT state, (SELECT COUNT(*) FROM order_items WHERE order_id = orders.id AND delivered_at IS NULL) AS undelivered
       FROM orders WHERE stripe_session_id = ? AND discord_id = ?`
  ).bind(text(new URL(request.url).searchParams.get("session_id"), 200), user.id).first();
  if (!order) return error("Checkout not found.", 404);
  return json({ state: order.state, delivered: Number(order.undelivered) === 0 });
}
