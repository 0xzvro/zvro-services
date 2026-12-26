import { creditTopUp } from "./_balance.js";
import { COINS, coinAddress, dollarPrice, formatUnits } from "./_chains.js";
import { deliverOrder, messageCustomer } from "./_delivery.js";
import { error, json, nowIso } from "./_shared.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const QUOTE_MINUTES = 60;
// An amount is not used again for this long, so a late payment can't be taken for someone else's.
const AMOUNT_RESERVED = 3 * DAY;
// A Bitcoin payment with a low fee can wait this long for its first confirmation.
const UNCONFIRMED_LIMIT = 14 * DAY;
const MAX_OPEN = 10;

const isoIn = (milliseconds) => new Date(Date.now() + milliseconds).toISOString();
const WAITING = "crypto_payments JOIN orders ON orders.id = crypto_payments.order_id WHERE orders.state = 'pending'";

/** How many amounts the customer could still pay right now. */
async function openCount(env, userId) {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS open FROM ${WAITING} AND orders.discord_id = ? AND accept_until > ?`)
    .bind(userId, nowIso()).first();
  return Number(row.open);
}

/** The price in the coin's smallest unit, rounded up to a whole step. */
async function unitsFor(coin, cents) {
  const { decimals, step } = COINS[coin];
  return Math.ceil(((cents / 100 / (await dollarPrice(coin))) * 10 ** decimals) / step) * step;
}

/** Saves what the customer has to send for an order that is already stored. False when no free amount was found. */
async function startPayment(env, orderId, coin, units) {
  const { step, slots, acceptMinutes } = COINS[coin];
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const amount = units + step * (1 + (crypto.getRandomValues(new Uint32Array(1))[0] % slots));
    const saved = await env.DB.prepare(
      `INSERT INTO crypto_payments (order_id, coin, address, amount_units, quote_until, accept_until, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE NOT EXISTS (SELECT 1 FROM crypto_payments WHERE coin = ?2 AND amount_units = ?4 AND created_at > ?8)`
    ).bind(orderId, coin, coinAddress(env, coin), amount, isoIn(QUOTE_MINUTES * MINUTE), isoIn(acceptMinutes * MINUTE), nowIso(), isoIn(-AMOUNT_RESERVED)).run();
    if (saved.meta.changes) return true;
  }
  return false;
}

/**
 * Saves an order with the statements it is given, asks for its payment in crypto, and answers with the
 * payment page. cents is the price in US dollars.
 */
export async function startCryptoOrder(env, { orderId, userId, coin, cents, statements }) {
  if ((await openCount(env, userId)) >= MAX_OPEN) {
    return error("You have several crypto payments waiting. Finish one from your profile, or try again later.", 429);
  }
  let units;
  try { units = await unitsFor(coin, cents); } catch { return error("The current crypto price could not be loaded. Please try again in a minute.", 502); }
  await env.DB.batch(statements);
  if (!(await startPayment(env, orderId, coin, units))) {
    await env.DB.prepare("UPDATE orders SET state = 'failed', updated_at = ? WHERE id = ?").bind(nowIso(), orderId).run();
    return error("Too many people are paying this way right now. Try another coin.", 409);
  }
  return json({ url: `/checkout/crypto?order=${orderId}` });
}

/** Hands out what a paid order holds. A top-up holds no products, and its money is added when it is marked as paid. */
export async function deliver(env, request, waitUntil, orderId) {
  await deliverOrder(env, orderId);
  waitUntil(messageCustomer(env, request, orderId));
}

/** An admin confirms a payment the store could not match itself. */
export async function confirmPaid(env, request, waitUntil, orderId, txid) {
  await env.DB.batch([
    env.DB.prepare("UPDATE orders SET state = 'paid', payment_intent_id = ?, updated_at = ? WHERE id = ? AND state IN ('pending', 'failed')")
      .bind(txid, nowIso(), orderId),
    creditTopUp(env, orderId),
  ]);
  await deliver(env, request, waitUntil, orderId);
}

/** Records one confirmed transaction and returns the order it pays for, if any. */
async function recordPayment(env, coin, payment, open) {
  const slack = COINS[coin].clockSlackMinutes * MINUTE;
  const match = payment.units > 0 && open.find((order) => order.amount_units === payment.units && (
    order.txid === payment.txid
    || (payment.time >= Date.parse(order.created_at) - slack && payment.time <= Date.parse(order.accept_until))
  ));
  const orderId = match ? match.order_id : null;
  const timestamp = nowIso();
  // One transaction, so an order can't be left unpaid with its payment already used. Only the run that
  // records the payment first links it, and only if nothing else has paid for the order.
  const [saved] = await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO crypto_transactions (coin, txid, amount_units, order_id, block_time, created_at)
       VALUES (?1, ?2, ?3, (SELECT id FROM orders WHERE id = ?4 AND state = 'pending'
         AND NOT EXISTS (SELECT 1 FROM crypto_transactions WHERE order_id = ?4)), ?5, ?6)
       RETURNING order_id`
    ).bind(coin, payment.txid, payment.units, orderId, new Date(payment.time).toISOString(), timestamp),
    env.DB.prepare("UPDATE crypto_payments SET txid = ?1 WHERE order_id = (SELECT order_id FROM crypto_transactions WHERE coin = ?2 AND txid = ?1)")
      .bind(payment.txid, coin),
    env.DB.prepare(
      `UPDATE orders SET state = 'paid', payment_intent_id = ?1, updated_at = ?3
        WHERE state = 'pending' AND id = (SELECT order_id FROM crypto_transactions WHERE coin = ?2 AND txid = ?1)`
    ).bind(payment.txid, coin, timestamp),
    creditTopUp(env, orderId),
  ]);
  return saved.results[0]?.order_id;
}

async function checkCoin(env, request, waitUntil, coin) {
  // One claim every few seconds for the whole store, however many people have a payment page open.
  const claimed = await env.DB.prepare(
    `INSERT INTO crypto_checks (coin, checked_at) VALUES (?1, ?2)
     ON CONFLICT (coin) DO UPDATE SET checked_at = ?2 WHERE checked_at < ?3 RETURNING coin`
  ).bind(coin, nowIso(), isoIn(-COINS[coin].checkSeconds * 1000)).first();
  if (!claimed) return;

  const open = (await env.DB.prepare(`SELECT crypto_payments.* FROM ${WAITING} AND coin = ?`).bind(coin).all()).results;
  const { incoming } = COINS[coin];
  const slack = COINS[coin].clockSlackMinutes * MINUTE;
  const checkedAt = Date.now();
  // The address in wrangler.toml can change while orders for the old one are open.
  for (const address of new Set(open.map((order) => order.address))) {
    const orders = open.filter((order) => order.address === address);
    const since = Math.min(...orders.map((order) => Date.parse(order.created_at))) - slack;
    const recorded = await env.DB.prepare("SELECT txid FROM crypto_transactions WHERE coin = ? AND block_time >= ?")
      .bind(coin, new Date(since - DAY).toISOString()).all();
    const { payments, complete } = await incoming(env, address, { since, known: new Set(recorded.results.map((row) => row.txid)) });
    for (const payment of payments) {
      if (payment.confirmed) {
        if (payment.time < since) continue;
        const orderId = await recordPayment(env, coin, payment, orders);
        if (orderId) await deliver(env, request, waitUntil, orderId);
        continue;
      }
      const seen = payment.units > 0 && orders.find((order) => order.amount_units === payment.units && Date.parse(order.accept_until) > Date.now());
      if (seen) {
        await env.DB.batch([
          env.DB.prepare("UPDATE crypto_payments SET txid = ? WHERE order_id = ?").bind(payment.txid, seen.order_id),
          env.DB.prepare("UPDATE orders SET payment_intent_id = ?, updated_at = ? WHERE id = ? AND state = 'pending'").bind(payment.txid, nowIso(), seen.order_id),
        ]);
      }
    }
    // Orders only end after a look at everything up to their last minute, however long that took to happen.
    if (complete) await endUnpaid(env, orders, checkedAt - slack);
  }
}

async function endUnpaid(env, orders, until) {
  const ended = orders.filter((order) => Date.parse(order.accept_until) < until).map((order) => order.order_id);
  if (!ended.length) return;
  await env.DB.prepare(
    `UPDATE orders SET state = 'failed', updated_at = ?1 WHERE state = 'pending' AND id IN (
       SELECT order_id FROM crypto_payments WHERE order_id IN (SELECT value FROM json_each(?2)) AND (txid IS NULL OR created_at < ?3))`
  ).bind(nowIso(), JSON.stringify(ended), isoIn(-UNCONFIRMED_LIMIT)).run();
}

/**
 * Looks for payments to open orders, delivers what has been paid, and ends orders nobody paid for.
 * The payment page calls it for its own order. Visits to the store call it too, so an order is still
 * delivered when the customer has closed the page. Does nothing when no crypto order is open.
 */
export async function checkPayments(env, request, waitUntil, onlyCoin = "") {
  const open = await env.DB.prepare(`SELECT DISTINCT coin FROM ${WAITING}`).all();
  const coins = open.results.map((row) => row.coin).filter((coin) => COINS[coin] && (!onlyCoin || coin === onlyCoin));
  // One coin's service being down must not hold up the others. The next check tries again.
  const results = await Promise.allSettled(coins.map((coin) => checkCoin(env, request, waitUntil, coin)));
  for (const result of results) if (result.status === "rejected") console.error("Crypto check failed:", result.reason?.message);
}

export function paymentView(row) {
  const coin = COINS[row.coin];
  const amount = formatUnits(row.amount_units, coin.decimals);
  return {
    coin: row.coin, name: coin.name, symbol: coin.symbol, network: coin.network, address: row.address, amount,
    link: coin.link(row.address, amount),
    quoteUntil: row.quote_until, acceptUntil: row.accept_until,
    transactionUrl: row.txid ? coin.transactionUrl(row.txid) : "",
  };
}
