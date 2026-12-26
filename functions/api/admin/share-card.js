import { error, json, nowIso, requireAdmin, sameOrigin } from "../../_shared.js";

/** Stores the picture for shared links that the Dev page drew from the home page (admin-share.js). */
export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const { key, made } = body?.card || {};
  if (!/^image-[a-f0-9-]+\.jpg$/.test(key) || !/^[a-f0-9]{64}$/.test(made)) return error("Send the picture that was uploaded.");
  const card = { key, made };
  try {
    // Lives beside the storefront's text, which functions/api/admin/site.js saves without touching it.
    await env.DB.prepare(
      `INSERT INTO site_content (id, content, updated_at) VALUES (1, json_object('card', json(?1)), ?2)
       ON CONFLICT(id) DO UPDATE SET content = json_set(content, '$.card', json(?1)), updated_at = excluded.updated_at`
    ).bind(JSON.stringify(card), nowIso()).run();
    return json({ ok: true, card });
  } catch {
    return error("The picture for shared links could not be saved.", 500);
  }
}
