import { nowIso } from "./_shared.js";

/** The hidden product and category that top-up orders point at. */
export const BALANCE_PRODUCT = "store-balance";
export const MIN_TOP_UP_CENTS = 500;
export const MAX_TOP_UP_CENTS = 50_000;

const TOTAL = "SELECT COALESCE(SUM(amount_cents), 0) FROM balance_entries WHERE user_id =";

/*
 * Every statement that takes money away checks the balance and records the change in one go. D1 runs one
 * write at a time, so two purchases at the same moment can't spend the same money.
 */

export async function balanceOf(env, userId) {
  return Number((await env.DB.prepare(`SELECT (${TOTAL} ?) AS cents`).bind(userId).first()).cents);
}

/** Adds a paid top-up to its customer's balance. Changes nothing for any other order, or the second time. */
export function creditTopUp(env, orderId) {
  return env.DB.prepare(
    `INSERT INTO balance_entries (id, user_id, amount_cents, kind, order_id, created_at)
     SELECT ?1, discord_id, amount_cents, 'topup', id, ?2 FROM orders
      WHERE id = ?3 AND kind = 'topup' AND state = 'paid' AND discord_id IS NOT NULL
     ON CONFLICT DO NOTHING`
  ).bind(crypto.randomUUID(), nowIso(), orderId);
}

/**
 * Saves an order and pays for it from the balance, or does neither. orderStatements are the ones that save
 * it as pending. Returns false when the balance is too low.
 */
export async function payFromBalance(env, orderId, orderStatements) {
  const timestamp = nowIso();
  const results = await env.DB.batch([
    ...orderStatements,
    env.DB.prepare(
      `INSERT INTO balance_entries (id, user_id, amount_cents, kind, order_id, created_at)
       SELECT ?1, discord_id, -amount_cents, 'purchase', id, ?2 FROM orders
        WHERE id = ?3 AND state = 'pending' AND (${TOTAL} orders.discord_id) >= orders.amount_cents`
    ).bind(crypto.randomUUID(), timestamp, orderId),
    env.DB.prepare(
      `UPDATE orders SET state = 'paid', updated_at = ?1
        WHERE id = ?2 AND state = 'pending' AND EXISTS (SELECT 1 FROM balance_entries WHERE order_id = ?2 AND kind = 'purchase')`
    ).bind(timestamp, orderId),
    env.DB.prepare("DELETE FROM orders WHERE id = ? AND state = 'pending'").bind(orderId),
  ]);
  return results.at(-2).meta.changes > 0;
}

/**
 * Marks an order as refunded, or takes that back, and moves its money on the balance with it: an order paid
 * from the balance gets its money back there, and a refunded top-up is taken off. A crypto purchase never
 * touched the balance, so nothing moves. Returns "ok", "changed" when the order is in another state, or
 * "spent" when the balance no longer holds the money that has to come off.
 */
export async function setRefunded(env, orderId, undo) {
  const [from, to] = undo ? ["refunded", "paid"] : ["paid", "refunded"];
  const timestamp = nowIso();
  // What the order still counts for on the balance. Its opposite is recorded, which brings it to zero.
  const moved = `(SELECT COALESCE(SUM(amount_cents), 0) FROM balance_entries WHERE order_id = orders.id ${undo ? "AND kind = 'refund'" : ""})`;
  const [, updated, order] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO balance_entries (id, user_id, amount_cents, kind, order_id, created_at)
       SELECT ?1, discord_id, -${moved}, 'refund', id, ?2 FROM orders
        WHERE id = ?3 AND state = ?4 AND ${moved} <> 0 AND (${TOTAL} orders.discord_id) >= ${moved}`
    ).bind(crypto.randomUUID(), timestamp, orderId, from),
    env.DB.prepare(`UPDATE orders SET state = ?1, updated_at = ?2 WHERE id = ?3 AND state = ?4 AND ${moved} = 0`)
      .bind(to, timestamp, orderId, from),
    env.DB.prepare("SELECT state FROM orders WHERE id = ?").bind(orderId),
  ]);
  if (updated.meta.changes) return "ok";
  return order.results[0]?.state === from ? "spent" : "changed";
}

/** An admin's own correction. id comes from the Dev page, so sending it twice changes the balance once. */
export async function adjustBalance(env, { id, userId, cents, note, admin }) {
  const [, saved] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO balance_entries (id, user_id, amount_cents, kind, note, admin, created_at)
       SELECT ?1, discord_id, ?2, 'adjustment', ?3, ?4, ?5 FROM users
        WHERE discord_id = ?6 AND (${TOTAL} users.discord_id) + ?2 >= 0
       ON CONFLICT (id) DO NOTHING`
    ).bind(id, cents, note, admin, nowIso(), userId),
    env.DB.prepare("SELECT 1 FROM balance_entries WHERE id = ? AND user_id = ? AND amount_cents = ?").bind(id, userId, cents),
  ]);
  return saved.results.length > 0;
}

/** The latest changes, newest first. */
export async function balanceHistory(env, userId, limit = 50) {
  const rows = await env.DB.prepare(
    `SELECT balance_entries.*, orders.kind AS order_kind, crypto_payments.coin FROM balance_entries
       LEFT JOIN orders ON orders.id = balance_entries.order_id
       LEFT JOIN crypto_payments ON crypto_payments.order_id = balance_entries.order_id
      WHERE user_id = ? ORDER BY balance_entries.created_at DESC, balance_entries.rowid DESC LIMIT ?`
  ).bind(userId, limit).all();
  return rows.results.map((row) => ({
    id: row.id, amountCents: Number(row.amount_cents), kind: row.kind, note: row.note, admin: row.admin, createdAt: row.created_at,
    orderId: row.order_id || "", isTopUp: row.order_kind === "topup", coin: row.coin || "",
  }));
}
