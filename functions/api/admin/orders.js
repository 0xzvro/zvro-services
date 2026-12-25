import { IS_AUTOMATIC, deliverItem, messageCustomer, withDelivery } from "../../_delivery.js";
import { isEmailOnly } from "../../_accounts.js";
import { emailReady } from "../../_email.js";
import { bool, error, json, nowIso, requireAdmin, sameOrigin, text } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const [orders, items] = await env.DB.batch([
    env.DB.prepare(
      `SELECT orders.id, orders.discord_id, users.username, COALESCE(email_logins.email, users.email) AS account_email, orders.customer_email, orders.amount_cents, orders.currency,
              orders.state, orders.created_at
         FROM orders LEFT JOIN users ON users.discord_id = orders.discord_id
         LEFT JOIN email_logins ON email_logins.user_id = orders.discord_id
        ORDER BY orders.created_at DESC LIMIT 100`
    ),
    env.DB.prepare(
      `SELECT order_items.id, order_id, title, unit_amount_cents, quantity, delivery_details, delivered_at, awaiting_stock, discord_state,
              EXISTS (SELECT 1 FROM product_delivery WHERE product_id = order_items.product_id AND ${IS_AUTOMATIC}) AS automatic
         FROM order_items WHERE order_id IN (SELECT id FROM orders ORDER BY created_at DESC LIMIT 100) ORDER BY position`
    ),
  ]);
  const lines = await withDelivery(env, items.results);
  return json({
    discordMessages: Boolean(env.DISCORD_BOT_TOKEN),
    emailMessages: emailReady(env),
    orders: orders.results.map((order) => ({ ...order, items: lines.filter((item) => item.order_id === order.id) })),
  });
}

/**
 * { action: "save", itemId, details, delivered }  records a delivery made by hand
 * { action: "automatic", itemId }                 delivers from the product's keys and its file or link
 * { action: "message", itemId }                   sends the order's Discord message or email again
 */
export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const id = text(body.itemId, 80);
  const read = () => env.DB.prepare(
    `SELECT order_items.order_id, order_items.delivered_at, orders.state, orders.discord_id,
              COALESCE(email_logins.email, users.email) AS email,
            EXISTS (SELECT 1 FROM product_keys WHERE order_item_id = order_items.id) AS has_keys
       FROM order_items JOIN orders ON orders.id = order_items.order_id
       LEFT JOIN users ON users.discord_id = orders.discord_id
       LEFT JOIN email_logins ON email_logins.user_id = orders.discord_id WHERE order_items.id = ?`
  ).bind(id).first();
  const item = await read();
  if (!item) return error("Choose a product in an existing order.", 404);
  if (item.state !== "paid") return error("Only a paid order can be delivered.", 409);

  if (body.action === "message") {
    if (!(item.email && emailReady(env)) && !(env.DISCORD_BOT_TOKEN && item.discord_id && !isEmailOnly(item.discord_id))) {
      return error("Messages for this customer are not set up yet.", 409);
    }
    const outcome = await messageCustomer(env, request, item.order_id, { again: true });
    if (outcome === "sent") return json({ ok: true });
    if (outcome === "failed" && item.email && emailReady(env)) {
      return error("The message could not be sent. Your Resend limit for today may be used up. The customer’s profile still has everything.", 409);
    }
    return error(outcome === "failed"
      ? "Discord could not deliver the message. The customer may not be in your server, or may have direct messages closed. Their profile still has everything."
      : "There is nothing to send for this order yet.", 409);
  }
  if (body.action === "automatic") {
    await deliverItem(env, id);
    if (!(await read()).delivered_at) return error("There are not enough keys in stock for this order.", 409);
  } else if (body.action === "save") {
    const delivered = bool(body.delivered);
    if (!delivered && item.has_keys) return error("This order already has its keys, so it stays delivered.", 409);
    // Correcting the details later keeps the original delivery time.
    await env.DB.prepare("UPDATE order_items SET delivery_details = ?, delivered_at = ?, awaiting_stock = 0 WHERE id = ?")
      .bind(text(body.details, 4000), delivered ? item.delivered_at || nowIso() : null, id).run();
  } else {
    return error("Choose what to do with this order.");
  }
  waitUntil(messageCustomer(env, request, item.order_id));
  return json({ ok: true });
}
