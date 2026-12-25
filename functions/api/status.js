import { error, json, overallStatus, statusOf } from "../_shared.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return error("Status data is not connected yet.", 503);
  const [components, products, incidents] = await Promise.all([
    env.DB.prepare("SELECT id, name, state, message, updated_at FROM status_components ORDER BY sort_order, name").all(),
    env.DB.prepare(
      `SELECT products.*, categories.title AS category_title
         FROM products JOIN categories ON categories.id = products.category_id
        WHERE products.is_active = 1 AND categories.is_active = 1
        ORDER BY categories.sort_order, categories.title, products.sort_order, products.title`
    ).all(),
    env.DB.prepare("SELECT id, title, message, state, created_at, updated_at, resolved_at FROM status_incidents ORDER BY created_at DESC LIMIT 25").all(),
  ]);
  const rows = components.results.map((row) => ({ ...row, state: statusOf(row.state) }));
  return json({
    state: overallStatus(rows.map((row) => row.state)),
    components: rows,
    products: products.results.map((row) => ({
      id: row.id, title: row.title, category: row.category_title, status: statusOf(row.status, "operational"),
    })),
    incidents: incidents.results,
  });
}
