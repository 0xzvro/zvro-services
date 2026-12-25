import { error, json, nowIso, requireAdmin, sameOrigin, STATUSES, statusOf, text } from "../../_shared.js";

const validStates = new Set(["unknown", ...STATUSES]);
const validIncidentStates = new Set(["investigating", "identified", "monitoring", "resolved"]);

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  const [components, incidents] = await Promise.all([
    env.DB.prepare("SELECT id, name, state, message, sort_order, updated_at FROM status_components ORDER BY sort_order, name").all(),
    env.DB.prepare("SELECT id, title, message, state, created_at, updated_at, resolved_at FROM status_incidents ORDER BY created_at DESC LIMIT 100").all(),
  ]);
  return json({ components: components.results.map((row) => ({ ...row, state: statusOf(row.state) })), incidents: incidents.results });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const timestamp = nowIso();
  if (Array.isArray(body.components)) {
    const rows = body.components.slice(0, 30);
    for (const row of rows) {
      const id = text(row.id, 80);
      const name = text(row.name, 100);
      const state = text(row.state, 20);
      if (!id || !name || !validStates.has(state)) return error("Each component needs a name and valid status.");
    }
    await env.DB.batch(rows.map((row) => env.DB.prepare(
      `INSERT INTO status_components (id, name, state, message, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, state = excluded.state, message = excluded.message,
         sort_order = excluded.sort_order, updated_at = excluded.updated_at`
    ).bind(text(row.id, 80), text(row.name, 100), text(row.state, 20), text(row.message, 300),
      Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0, timestamp)));
  }
  if (body.incident) {
    const incident = body.incident;
    const title = text(incident.title, 140);
    const message = text(incident.message, 2000);
    const state = text(incident.state, 24);
    if (!title || !message || !validIncidentStates.has(state)) return error("Incident title, update, and status are required.");
    const id = text(incident.id, 80) || crypto.randomUUID();
    const previous = incident.id ? await env.DB.prepare("SELECT created_at FROM status_incidents WHERE id = ?").bind(id).first() : null;
    const resolvedAt = state === "resolved" ? timestamp : null;
    await env.DB.prepare(
      `INSERT INTO status_incidents (id, title, message, state, created_at, updated_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, message = excluded.message, state = excluded.state,
         updated_at = excluded.updated_at, resolved_at = excluded.resolved_at`
    ).bind(id, title, message, state, previous?.created_at || timestamp, timestamp, resolvedAt).run();
  }
  return json({ ok: true });
}

/** { id } removes an incident. { kind: "component", id } removes a service. */
export async function onRequestDelete({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const id = text(body.id, 80);
  if (!id) return error("Choose what to remove.");
  const table = body.kind === "component" ? "status_components" : "status_incidents";
  await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
  return json({ ok: true });
}
