import { withDelivery } from "../_delivery.js";
import { error, getUser, json } from "../_shared.js";

/** The signed-in customer's own orders. The customer comes from the session, never from the request. */
export async function onRequestGet({ request, env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  if (!user) return error("Sign in to see your orders.", 401);
  // A pending order without a payment is a checkout that was opened and left, so it is not listed.
  const [orders, items] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, amount_cents, currency, state, created_at FROM orders
        WHERE discord_id = ? AND (state IN ('paid', 'refunded') OR (state = 'pending' AND payment_intent_id <> ''))
        ORDER BY created_at DESC LIMIT 100`
    ).bind(user.id),
    env.DB.prepare(
      `SELECT order_items.* FROM order_items JOIN orders ON orders.id = order_items.order_id
        WHERE orders.id IN (
          SELECT id FROM orders
           WHERE discord_id = ? AND (state IN ('paid', 'refunded') OR (state = 'pending' AND payment_intent_id <> ''))
           ORDER BY created_at DESC LIMIT 100)
        ORDER BY order_items.position`
    ).bind(user.id),
  ]);
  const paid = new Set(orders.results.filter((order) => order.state === "paid").map((order) => order.id));
  const lines = await withDelivery(env, items.results);
  return json({
    orders: orders.results.map((order) => ({
      id: order.id,
      amountCents: Number(order.amount_cents),
      currency: order.currency,
      state: order.state,
      createdAt: order.created_at,
      items: lines.filter((item) => item.order_id === order.id).map((item) => ({
        title: item.title,
        unitAmountCents: Number(item.unit_amount_cents),
        quantity: Number(item.quantity),
        deliveredAt: item.delivered_at,
        ...(paid.has(order.id) && item.delivered_at
          ? { keys: item.keys, downloadUrl: item.downloadUrl, fileName: item.fileName, fileSize: item.fileSize, details: item.delivery_details }
          : { keys: [], downloadUrl: "", fileName: "", fileSize: 0, details: "" }),
      })),
    })),
  });
}
