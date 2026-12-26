import { changedParts, cleanSite, fullSite } from "../../../public/assets/js/site-content.js";
import { savedSite } from "../../_site.js";
import { error, json, nowIso, requireAdmin, sameOrigin } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  try { return json({ site: fullSite(await savedSite(env)) }); } catch { return error("The storefront editor needs database migration 0012.", 503); }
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
  const changed = changedParts(site);
  try {
    await (changed
      ? env.DB.prepare(
        `INSERT INTO site_content (id, content, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`
      ).bind(JSON.stringify(changed), nowIso())
      : env.DB.prepare("DELETE FROM site_content WHERE id = 1")).run();
    return json({ ok: true, site });
  } catch {
    return error("The storefront change could not be saved.", 500);
  }
}
