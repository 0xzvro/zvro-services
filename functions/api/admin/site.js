import { changedParts, cleanSite, fullSite } from "../../../public/assets/js/site-content.js";
import { savedSite } from "../../_site.js";
import { error, json, nowIso, requireAdmin, sameOrigin } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  try {
    const saved = await savedSite(env);
    return json({ site: fullSite(saved), card: saved?.card || null });
  } catch { return error("The storefront editor needs database migration 0012.", 503); }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  if (!body?.site) return error("Send the storefront to save.");
  let site;
  try { site = cleanSite(body.site); } catch (problem) { return error(problem.message); }
  try {
    // The picture for shared links is kept in the same place, by share-card.js, and stays as it is.
    await env.DB.prepare(
      `INSERT INTO site_content (id, content, updated_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at,
         content = CASE WHEN json_type(content, '$.card') IS NULL THEN excluded.content
           ELSE json_set(excluded.content, '$.card', json(json_extract(content, '$.card'))) END`
    ).bind(JSON.stringify(changedParts(site)), nowIso()).run();
    return json({ ok: true, site });
  } catch {
    return error("The storefront change could not be saved.", 500);
  }
}
