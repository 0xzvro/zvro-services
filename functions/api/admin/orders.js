import { error, json, requireAdmin } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const result = await env.DB.prepare(
    `SELECT orders.id, orders.customer_email, orders.amount_cents, orders.currency, orders.state,
            orders.created_at, products.title AS product_title
       FROM orders JOIN products ON products.id = orders.product_id
      ORDER BY orders.created_at DESC LIMIT 100`
  ).all();
  return json({ orders: result.results });
}
