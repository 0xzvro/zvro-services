import { withDelivery } from "../_delivery.js";
import { error, getUser, json } from "../_shared.js";

// A crypto order is listed while it can still be paid, so the customer can get back to its payment page.
const CRYPTO_OPEN = "EXISTS (SELECT 1 FROM crypto_payments WHERE order_id = orders.id AND accept_until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";

/** The signed-in customer's own orders. Top-ups are in /api/balance. The customer comes from the session, never from the request. */
export async function onRequestGet({ request, env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  if (!user) return error("Sign in to see your orders.", 401);
  // A pending order without a payment is a checkout that was opened and left, so it is not listed.
  const [orders, items] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, amount_cents, currency, state, created_at, COALESCE(payment_intent_id, '') = '' AS unpaid,
              EXISTS (SELECT 1 FROM crypto_payments WHERE order_id = orders.id) AS crypto,
              stripe_session_id LIKE 'balance:%' AS from_balance FROM orders
        WHERE discord_id = ? AND kind = 'purchase' AND (state IN ('paid', 'refunded') OR (state = 'pending' AND (payment_intent_id <> '' OR ${CRYPTO_OPEN})))
        ORDER BY created_at DESC LIMIT 100`
    ).bind(user.id),
    env.DB.prepare(
      `SELECT order_items.* FROM order_items JOIN orders ON orders.id = order_items.order_id
        WHERE orders.id IN (
          SELECT id FROM orders
           WHERE discord_id = ? AND kind = 'purchase' AND (state IN ('paid', 'refunded') OR (state = 'pending' AND (payment_intent_id <> '' OR ${CRYPTO_OPEN})))
           ORDER BY created_at DESC LIMIT 100)
        ORDER BY order_items.position`
    ).bind(user.id),
  ]);
  const paid = new Set(orders.results.filter((order) => order.state === "paid").map((order) => order.id));
  const lines = await withDelivery(env, items.results);
  return json({
    loaderUrl: lines.find((item) => item.loaderUrl)?.loaderUrl || "",
    orders: orders.results.map((order) => ({
      id: order.id,
      amountCents: Number(order.amount_cents),
      currency: order.currency,
      state: order.state,
      fromBalance: Boolean(order.from_balance),
      createdAt: order.created_at,
      payUrl: order.crypto && order.state === "pending" ? `/checkout/crypto?order=${order.id}` : "",
      awaitingPayment: Boolean(order.crypto && order.state === "pending" && order.unpaid),
      items: lines.filter((item) => item.order_id === order.id).map((item) => ({
        title: item.title,
        unitAmountCents: Number(item.unit_amount_cents),
        quantity: Number(item.quantity),
        deliveredAt: item.delivered_at,
        ...(paid.has(order.id) && item.delivered_at
          ? { keys: item.keys, downloadUrl: item.downloadUrl, fileName: item.fileName, fileSize: item.fileSize, inLoader: item.inLoader, details: item.delivery_details }
          : { keys: [], downloadUrl: "", fileName: "", fileSize: 0, inLoader: false, details: "" }),
      })),
    })),
  });
}
