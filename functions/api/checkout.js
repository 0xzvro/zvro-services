import { LICENSES, withLicense } from "../../public/assets/js/licenses.js";
import { payFromBalance } from "../_balance.js";
import { coinsOnSale } from "../_chains.js";
import { deliver, startCryptoOrder } from "../_crypto.js";
import { keygenProblem } from "../_keygen.js";
import { canBuy, cardReady, error, getUser, json, nowIso, sameOrigin, siteUrl, text } from "../_shared.js";

const MAX_LINES = 20;
const MAX_QUANTITY = 10;

/** Reads { items: [{ productId, license, quantity }] }. Returns null when anything in it is not valid. */
function readItems(body) {
  if (!Array.isArray(body?.items) || !body.items.length || body.items.length > MAX_LINES) return null;
  const items = new Map();
  for (const item of body.items) {
    const productId = text(item?.productId, 80);
    const license = text(item?.license, 20);
    const quantity = Number(item?.quantity);
    const key = `${productId} ${license}`;
    if (!productId || (license && !Object.hasOwn(LICENSES, license)) || items.has(key)) return null;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null;
    items.set(key, { productId, license, quantity });
  }
  return [...items.values()];
}

function orderStatements(env, { orderId, user, lines, total, currency, reference }) {
  const timestamp = nowIso();
  return [
    env.DB.prepare(
      `INSERT INTO orders (id, product_id, discord_id, stripe_session_id, amount_cents, currency, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(orderId, lines[0].id, user.id, reference, total, currency, timestamp, timestamp),
    ...lines.map((line, index) => env.DB.prepare(
      `INSERT INTO order_items (id, order_id, product_id, license, title, unit_amount_cents, quantity, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), orderId, line.id, line.license, line.title, line.price_cents, line.quantity, index)),
  ];
}

/** Pays for the order from the customer's balance and delivers it at once. */
async function balanceCheckout(env, request, waitUntil, order) {
  const { orderId, user, total, currency, expected } = order;
  if (currency !== "usd") return error("Only products priced in US dollars can be paid for from your balance.", 409);
  // The money leaves right away, so the total has to be the one the customer was looking at.
  if (total !== expected) return error("A price in your cart has changed. Reload the page to see the new total.", 409);
  try {
    if (!(await payFromBalance(env, orderId, orderStatements(env, order)))) return error("Your balance is too low for this order. Add money on your account page.", 409);
  } catch (cause) {
    // The same try arrived twice at the same moment, and the other one paid.
    const paid = await balanceOrder(env, order.reference);
    if (paid) return json(paid);
    throw cause;
  }
  // The order is paid now. If delivery fails here, it stays on the Dev page as an order to deliver.
  try { await deliver(env, request, waitUntil, orderId); } catch (cause) { console.error("Delivery failed:", cause.message); }
  return json({ url: paidUrl(orderId), paid: true });
}

const paidUrl = (orderId) => `/account?paid=${orderId}#account-orders`;
async function balanceOrder(env, reference) {
  const order = await env.DB.prepare("SELECT id FROM orders WHERE stripe_session_id = ?").bind(reference).first();
  return order && { url: paidUrl(order.id), paid: true };
}

/** { items } pays by card. With coin it is paid in crypto. With { balance: true, totalCents, attempt } it is paid from the balance. */
export async function onRequestPost({ request, env, waitUntil }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.DB) return error("Checkout is not connected yet. Please try again later.", 503);
  let body;
  try { body = await request.json(); } catch { return error("Your cart could not be read. Please try again."); }
  const coin = text(body?.coin, 10);
  const fromBalance = body?.balance === true;
  if (!fromBalance && (coin ? !coinsOnSale(env).includes(coin) : !cardReady(env))) return error("This way to pay is not available right now. Please choose another.", 503);
  const items = readItems(body);
  if (!items) return error("Choose valid products and quantities.");

  // Keys and downloads are delivered to the customer's profile, so an order always needs an account.
  const user = await getUser(request, env);
  if (!user) return error("Sign in to check out.", 401);
  // The page sends the same attempt again when an answer got lost, so that try can't pay twice.
  const attempt = text(body.attempt, 80);
  if (fromBalance && !/^[\da-f-]{36}$/i.test(attempt)) return error("Reload the page and try again.");
  const reference = `balance:${user.id}:${attempt}`;
  const earlier = fromBalance && (await balanceOrder(env, reference));
  if (earlier) return json(earlier);

  // One row for each cart line, with the price and stock of the length that was chosen.
  const found = await env.DB.prepare(
    `SELECT products.*, product_delivery.uses_keys, product_delivery.key_source, chosen.key AS line, product_licenses.price_cents AS license_cents,
            EXISTS (SELECT 1 FROM product_licenses WHERE product_id = products.id) AS has_licenses,
            (SELECT COUNT(*) FROM product_keys WHERE product_id = products.id AND license = chosen.value ->> 'license' AND order_item_id IS NULL) AS free_keys
       FROM json_each(?) AS chosen
       JOIN products ON products.id = chosen.value ->> 'productId'
       JOIN categories ON categories.id = products.category_id
       LEFT JOIN product_licenses ON product_licenses.product_id = products.id AND product_licenses.license = chosen.value ->> 'license'
       LEFT JOIN product_delivery ON product_delivery.product_id = products.id
      WHERE products.is_active = 1 AND categories.is_active = 1`
  ).bind(JSON.stringify(items)).all();
  const lines = items.map(({ license, quantity }, index) => {
    const product = found.results.find((row) => Number(row.line) === index);
    return product && {
      ...product, license, quantity,
      title: withLicense(product.title, license),
      price_cents: Number(license ? product.license_cents : product.price_cents),
    };
  });
  if (lines.some((line) => !line)) return error("A product in your cart is no longer available. Remove it to continue.", 409);
  const unchosen = lines.find((line) => line.has_licenses && !line.license);
  if (unchosen) return error(`${unchosen.title} now comes in license lengths. Remove it, then add the length you want.`, 409);
  const ended = lines.find((line) => line.license && line.license_cents === null);
  if (ended) return error(`${ended.title} is no longer sold. Remove it to continue.`, 409);
  const unpriced = lines.find((line) => line.price_cents <= 0);
  if (unpriced) return error(`${unpriced.title} does not have a checkout price yet. Remove it to continue.`, 409);
  const blocked = lines.find((line) => !canBuy(line));
  if (blocked) return error(`${blocked.title} is unavailable right now. Remove it to continue.`, 409);
  const fromKeygen = lines.find((line) => line.uses_keys && line.key_source === "keygen");
  if (fromKeygen && (await keygenProblem(env))) return error(`${fromKeygen.title} is out of stock. Remove it to continue.`, 409);
  const short = lines.find((line) => line.uses_keys && line.key_source === "list" && Number(line.free_keys) < line.quantity);
  if (short) {
    const left = Number(short.free_keys);
    return error(left ? `Only ${left} of ${short.title} left in stock. Lower the quantity to continue.` : `${short.title} is out of stock. Remove it to continue.`, 409);
  }
  const currency = String(lines[0].currency || "usd").toLowerCase();
  if (lines.some((line) => String(line.currency || "usd").toLowerCase() !== currency)) {
    return error("These products are priced in different currencies. Check out one currency at a time.", 409);
  }

  const orderId = crypto.randomUUID();
  const total = lines.reduce((sum, line) => sum + line.price_cents * line.quantity, 0);
  if (fromBalance) return balanceCheckout(env, request, waitUntil, { orderId, user, lines, total, currency, reference, expected: body.totalCents });
  if (coin) {
    if (currency !== "usd") return error("Only products priced in US dollars can be paid for with crypto.", 409);
    return startCryptoOrder(env, {
      orderId, userId: user.id, coin, cents: total,
      statements: orderStatements(env, { orderId, user, lines, total, currency, reference: `crypto:${orderId}` }),
    });
  }
  const base = siteUrl(env, request);
  const payload = new URLSearchParams({
    mode: "payment",
    client_reference_id: orderId,
    success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/cart?checkout=cancelled`,
    "metadata[order_id]": orderId,
  });
  if (user.email) payload.set("customer_email", user.email);
  lines.forEach((item, index) => {
    const line = `line_items[${index}]`;
    payload.set(`${line}[quantity]`, String(item.quantity));
    payload.set(`${line}[price_data][currency]`, currency);
    payload.set(`${line}[price_data][unit_amount]`, String(item.price_cents));
    payload.set(`${line}[price_data][product_data][name]`, String(item.title));
    payload.set(`${line}[price_data][product_data][description]`, String(item.description || item.title).slice(0, 500));
  });

  // The order is saved before Stripe is called, so nobody can pay for an order the store has no record of.
  await env.DB.batch(orderStatements(env, { orderId, user, lines, total, currency, reference: `starting:${orderId}` }));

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
