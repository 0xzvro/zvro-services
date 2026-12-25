import { BALANCE_PRODUCT, MAX_TOP_UP_CENTS, MIN_TOP_UP_CENTS, balanceHistory, balanceOf } from "../_balance.js";
import { coinsOnSale } from "../_chains.js";
import { startCryptoOrder } from "../_crypto.js";
import { error, getUser, json, nowIso, sameOrigin, text } from "../_shared.js";

/** The signed-in customer's balance, its latest changes, and top-ups that can still be paid. */
export async function onRequestGet({ request, env }) {
  if (!env.DB) return error("Store database is not connected yet.", 503);
  const user = await getUser(request, env);
  if (!user) return error("Sign in to see your balance.", 401);
  const [cents, history, open] = await Promise.all([
    balanceOf(env, user.id),
    balanceHistory(env, user.id),
    env.DB.prepare(
      `SELECT orders.id, orders.amount_cents, orders.created_at, crypto_payments.coin, crypto_payments.txid FROM orders
         JOIN crypto_payments ON crypto_payments.order_id = orders.id
        WHERE orders.discord_id = ? AND orders.kind = 'topup' AND orders.state = 'pending' AND (crypto_payments.txid IS NOT NULL OR accept_until > ?)
        ORDER BY orders.created_at DESC`
    ).bind(user.id, nowIso()).all(),
  ]);
  return json({
    balanceCents: cents,
    minCents: MIN_TOP_UP_CENTS,
    maxCents: MAX_TOP_UP_CENTS,
    coins: coinsOnSale(env),
    // Who made a correction is only for the Dev page.
    history: history.map(({ admin, ...entry }) => entry),
    open: open.results.map((row) => ({
      amountCents: Number(row.amount_cents), coin: row.coin, createdAt: row.created_at, seen: Boolean(row.txid),
      payUrl: `/checkout/crypto?order=${row.id}`,
    })),
  });
}

/** { amountCents, coin } starts a top-up. The money is added when the crypto payment is confirmed. */
export async function onRequestPost({ request, env }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.DB) return error("Store database is not connected yet.", 503);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const user = await getUser(request, env);
  if (!user) return error("Sign in to add money.", 401);
  const coin = text(body?.coin, 10);
  if (!coinsOnSale(env).includes(coin)) return error("This way to pay is not available right now. Please choose another.", 503);
  const cents = Number(body.amountCents);
  if (!Number.isInteger(cents) || cents < MIN_TOP_UP_CENTS || cents > MAX_TOP_UP_CENTS) {
    return error(`Choose an amount from $${MIN_TOP_UP_CENTS / 100} to $${MAX_TOP_UP_CENTS / 100}.`);
  }
  const orderId = crypto.randomUUID();
  const timestamp = nowIso();
  return startCryptoOrder(env, {
    orderId, userId: user.id, coin, cents,
    statements: [env.DB.prepare(
      `INSERT INTO orders (id, kind, product_id, discord_id, stripe_session_id, amount_cents, currency, state, created_at, updated_at)
       VALUES (?1, 'topup', ?2, ?3, ?4, ?5, 'usd', 'pending', ?6, ?6)`
    ).bind(orderId, BALANCE_PRODUCT, user.id, `crypto:${orderId}`, cents, timestamp)],
  });
}
