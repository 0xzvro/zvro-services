import { error, json } from "../_shared.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return error("Status data is not connected yet.", 503);
  const [components, incidents] = await Promise.all([
    env.DB.prepare("SELECT id, name, state, message, updated_at FROM status_components ORDER BY sort_order, name").all(),
    env.DB.prepare("SELECT id, title, message, state, created_at, updated_at, resolved_at FROM status_incidents ORDER BY created_at DESC LIMIT 25").all(),
  ]);
  const rows = components.results;
  const state = rows.length === 0 || rows.every((row) => row.state === "unknown")
    ? "unknown"
    : rows.some((row) => row.state === "outage")
      ? "outage"
      : rows.some((row) => row.state === "degraded")
        ? "degraded"
        : rows.some((row) => row.state === "unknown")
          ? "unknown"
          : "operational";
  return json({ state, components: rows, incidents: incidents.results });
}
