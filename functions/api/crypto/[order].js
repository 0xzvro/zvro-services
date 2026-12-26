import { COINS } from "../../_chains.js";
import { checkPayments, deliver, paymentView } from "../../_crypto.js";
import { error, getUser, json, text } from "../../_shared.js";

/** What to send for the customer's own crypto order or top-up, and whether it has arrived. The payment page asks every few seconds. */
export async function onRequestGet({ request, env, params, waitUntil }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  if (!user) return error("Sign in to see your order.", 401);
  const read = () => env.DB.prepare(
    `SELECT crypto_payments.*, orders.state, orders.kind, orders.amount_cents, orders.currency,
            (SELECT COUNT(*) FROM order_items WHERE order_id = orders.id AND delivered_at IS NULL) AS undelivered
       FROM crypto_payments JOIN orders ON orders.id = crypto_payments.order_id
      WHERE orders.id = ? AND orders.discord_id = ?`
  ).bind(text(params.order, 80), user.id).first();
  let order = await read();
  if (!order || !COINS[order.coin]) return error("Order not found.", 404);
  if (order.state === "pending") {
    await checkPayments(env, request, waitUntil, order.coin);
    order = await read();
  } else if (order.state === "paid" && Number(order.undelivered)) {
    // Picks up a delivery that was interrupted. It changes nothing for an order that is waiting for keys.
    await deliver(env, request, waitUntil, order.order_id);
    order = await read();
  }
  return json({
    ...paymentView(order),
    state: order.state,
    topUp: order.kind === "topup",
    delivered: Number(order.undelivered) === 0,
    amountCents: Number(order.amount_cents),
    currency: order.currency,
  });
}
