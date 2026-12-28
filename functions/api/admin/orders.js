import { setRefunded } from "../../_balance.js";
import { IS_AUTOMATIC, deliverItem, messageCustomer, retryKeygen, withDelivery } from "../../_delivery.js";
import { COINS, coinsOnSale, formatUnits } from "../../_chains.js";
import { checkPayments, confirmPaid, paymentView } from "../../_crypto.js";
import { isEmailOnly } from "../../_accounts.js";
import { setKeysActive } from "../../_keygen.js";
import { emailReady } from "../../_email.js";
import { IS_STAFF_ORDER } from "../../_staff-keys.js";
import { bool, error, json, nowIso, requireAdmin, sameOrigin, text } from "../../_shared.js";

export async function onRequestGet({ request, env, waitUntil }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (coinsOnSale(env).length) waitUntil(checkPayments(env, request, waitUntil).catch(() => {}));
  waitUntil(retryKeygen(env, request, waitUntil).catch((cause) => console.error("Keygen retry failed:", cause.message)));
  // Looks in every order, not only the latest ones: customer name, email, or the start of the order number.
  const search = text(new URL(request.url).searchParams.get("q"), 100).toLowerCase();
  const orders = await env.DB.prepare(
      `SELECT orders.id, orders.discord_id, users.username, COALESCE(email_logins.email, users.email) AS account_email, orders.customer_email, orders.amount_cents, orders.currency,
              orders.state, orders.created_at, orders.kind, orders.stripe_session_id LIKE 'balance:%' AS from_balance,
              CASE WHEN ${IS_STAFF_ORDER} THEN COALESCE(orders.payment_intent_id, 'staff') END AS made_by
         FROM orders LEFT JOIN users ON users.discord_id = orders.discord_id
         LEFT JOIN email_logins ON email_logins.user_id = orders.discord_id
        WHERE ?1 = '' OR instr(orders.id, ?1) = 1 OR instr(lower(COALESCE(users.username, '')), ?1) > 0
           OR instr(lower(COALESCE(email_logins.email, users.email, orders.customer_email, '')), ?1) > 0
           -- A key someone was given, or who made it with the Discord command.
           OR (${IS_STAFF_ORDER} AND instr(lower(orders.payment_intent_id), ?1) > 0)
           OR EXISTS (SELECT 1 FROM order_items JOIN product_keys ON product_keys.order_item_id = order_items.id
                       WHERE order_items.order_id = orders.id AND lower(product_keys.key_value) = ?1)
        ORDER BY orders.created_at DESC LIMIT 100`
  ).bind(search).all();
  const ids = JSON.stringify(orders.results.map((order) => order.id));
  const [items, payments, unmatched, totals] = await env.DB.batch([
    env.DB.prepare(
    `SELECT order_items.id, order_id, title, unit_amount_cents, quantity, delivery_details, delivered_at, awaiting_stock, discord_state,
              EXISTS (SELECT 1 FROM product_delivery WHERE product_id = order_items.product_id AND ${IS_AUTOMATIC}) AS automatic,
              COALESCE((SELECT problem FROM keygen_keys WHERE order_item_id = order_items.id AND keygen_id IS NULL ORDER BY problem DESC LIMIT 1), '') AS keygen_problem
         FROM order_items WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY position`
    ).bind(ids),
    env.DB.prepare("SELECT * FROM crypto_payments WHERE order_id IN (SELECT value FROM json_each(?))").bind(ids),
    env.DB.prepare("SELECT coin, txid, amount_units, block_time FROM crypto_transactions WHERE order_id IS NULL AND dismissed = 0 AND amount_units > 0 ORDER BY block_time DESC LIMIT 100"),
    // Money added to a balance counts as a sale when it is spent, so it isn't counted twice.
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM orders WHERE state = 'paid' AND kind = 'purchase' AND NOT ${IS_STAFF_ORDER} AND created_at > ?1) AS sales,
              (SELECT COALESCE(SUM(amount_cents), 0) FROM orders WHERE state = 'paid' AND kind = 'purchase' AND currency = 'usd' AND created_at > ?1) AS cents,
              (SELECT COUNT(*) FROM orders WHERE state = 'paid'
                AND EXISTS (SELECT 1 FROM order_items WHERE order_id = orders.id AND delivered_at IS NULL)) AS to_deliver`
    ).bind(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
  ]);
  const lines = await withDelivery(env, items.results);
  const cryptoFor = (orderId) => {
    const row = payments.results.find((payment) => payment.order_id === orderId);
    if (!row || !COINS[row.coin]) return null;
    const { amount, symbol, transactionUrl } = paymentView(row);
    return { amount: `${amount} ${symbol}`, transactionUrl };
  };
  return json({
    discordMessages: Boolean(env.DISCORD_BOT_TOKEN),
    emailMessages: emailReady(env),
    month: { sales: Number(totals.results[0].sales), cents: Number(totals.results[0].cents) },
    toDeliver: Number(totals.results[0].to_deliver),
    // Strangers send tiny amounts to public addresses as spam, so those are left out.
    unmatched: unmatched.results.filter((row) => COINS[row.coin] && row.amount_units >= COINS[row.coin].smallest).map((row) => ({
      coin: row.coin, txid: row.txid, receivedAt: row.block_time,
      amount: `${formatUnits(row.amount_units, COINS[row.coin].decimals)} ${COINS[row.coin].symbol}`,
      transactionUrl: COINS[row.coin].transactionUrl(row.txid),
    })),
    orders: orders.results.map((order) => ({ ...order, crypto: cryptoFor(order.id), items: lines.filter((item) => item.order_id === order.id) })),
  });
}

/**
 * { action: "save", itemId, details, delivered }  records a delivery made by hand
 * { action: "automatic", itemId }                 delivers from the product's keys and its file or link
 * { action: "message", itemId }                   sends the order's Discord message or email again
 * { action: "paid", orderId }                     confirms a crypto payment the store could not match
 * { action: "refunded", orderId, undo }          records a refund the owner made, or takes that back. Keygen keys go off or on with it, and money from or on a balance moves back
 * { action: "dismiss", coin, txid }               hides money that belongs to no order
 */
export async function onRequestPost({ request, env, waitUntil }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  if (body.action === "paid") {
    const orderId = text(body.orderId, 80);
    const order = await env.DB.prepare(
      "SELECT orders.state, txid FROM orders JOIN crypto_payments ON crypto_payments.order_id = orders.id WHERE orders.id = ?"
    ).bind(orderId).first();
    if (!order) return error("Choose an order that is paid with crypto.", 404);
    if (!["pending", "failed"].includes(order.state)) return error("This order is already paid.", 409);
    await confirmPaid(env, request, waitUntil, orderId, order.txid || "");
    return json({ ok: true });
  }
  if (body.action === "refunded") {
    const orderId = text(body.orderId, 80);
    const undo = bool(body.undo);
    const outcome = await setRefunded(env, orderId, undo);
    if (outcome === "ok") return json({ ok: true, keysChanged: await setKeysActive(env, orderId, undo) });
    if (outcome === "spent") return error("The customer has already spent this money from their balance, so it can’t be taken off. Nothing was changed.", 409);
    return error("This order has changed. Reload the page and look again.", 409);
  }
  if (body.action === "dismiss") {
    await env.DB.prepare("UPDATE crypto_transactions SET dismissed = 1 WHERE coin = ? AND txid = ? AND order_id IS NULL")
      .bind(text(body.coin, 10), text(body.txid, 120)).run();
    return json({ ok: true });
  }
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
    if (!(await read()).delivered_at) {
      const waiting = await env.DB.prepare("SELECT 1 FROM keygen_keys WHERE order_item_id = ? AND keygen_id IS NULL").bind(id).first();
      return error(waiting ? "Keygen didn’t make the key. The order below says why." : "There are not enough keys in stock for this order.", 409);
    }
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
