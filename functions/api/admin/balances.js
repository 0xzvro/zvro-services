import { adjustBalance, balanceHistory } from "../../_balance.js";
import { error, json, requireAdmin, sameOrigin, text } from "../../_shared.js";

const MAX_ADJUST_CENTS = 1_000_000;

/** Customers with a balance, or everyone who matches ?q=. ?user=<id> gives one customer's latest changes instead. */
export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const params = new URL(request.url).searchParams;
  const userId = text(params.get("user"), 80);
  if (userId) return json({ history: await balanceHistory(env, userId, 100) });
  const search = text(params.get("q"), 100).toLowerCase();
  const [customers, total] = await env.DB.batch([
    env.DB.prepare(
      `SELECT users.discord_id AS id, users.username, COALESCE(email_logins.email, users.email, '') AS email, COALESCE(held.cents, 0) AS cents
         FROM users LEFT JOIN email_logins ON email_logins.user_id = users.discord_id
         LEFT JOIN (SELECT user_id, SUM(amount_cents) AS cents FROM balance_entries GROUP BY user_id) AS held ON held.user_id = users.discord_id
        WHERE CASE WHEN ?1 = '' THEN held.cents > 0
              ELSE instr(lower(users.username), ?1) > 0 OR instr(lower(COALESCE(email_logins.email, users.email, '')), ?1) > 0 OR users.discord_id = ?1 END
        ORDER BY cents DESC, users.username LIMIT 100`
    ).bind(search),
    env.DB.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM balance_entries"),
  ]);
  return json({
    totalCents: Number(total.results[0].cents),
    customers: customers.results.map((row) => ({ id: row.id, username: row.username, email: row.email, balanceCents: Number(row.cents) })),
  });
}

/** { id, userId, amountCents, note } adds money, or takes it away when amountCents is below zero. id is a new UUID for each change. */
export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const id = text(body.id, 80);
  const cents = Number(body.amountCents);
  const note = text(body.note, 200);
  if (!/^[\da-f-]{36}$/i.test(id)) return error("Reload the page and try again.");
  if (!Number.isInteger(cents) || !cents || Math.abs(cents) > MAX_ADJUST_CENTS) return error(`Enter an amount up to $${(MAX_ADJUST_CENTS / 100).toLocaleString("en-US")}.`);
  if (!note) return error("Write a short note, so you and the customer know what this was for.");
  const userId = text(body.userId, 80);
  if (!(await env.DB.prepare("SELECT 1 FROM users WHERE discord_id = ?").bind(userId).first())) return error("Choose an existing customer. They may have just linked their accounts, so search again.", 404);
  const saved = await adjustBalance(env, { id, userId, cents, note, admin: auth.user.username });
  return saved ? json({ ok: true }) : error("The customer’s balance is lower than that, so nothing was taken.", 409);
}
