import { savedHero } from "../../_hero.js";
import { error, json, nowIso, requireAdmin, sameOrigin, text } from "../../_shared.js";

const line = (value, max) => text(String(value ?? "").replace(/\s+/g, " "), max);
const size = (value) => (Number.isInteger(value) && value > 0 && value <= 20000 ? value : null);

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  try { return json({ hero: await savedHero(env) }); } catch { return error("The home page editor needs database migration 0004.", 503); }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const title = line(body?.title, 80);
  const buttonLabel = line(body?.buttonLabel, 30);
  if (!title || !buttonLabel) return error("The headline and button need some text.");
  const imageKey = text(body.imageKey, 180);
  if (imageKey && !/^image-[a-f0-9-]+\.(webp|png|jpg)$/.test(imageKey)) return error("Upload the picture again.");
  const sourceKey = imageKey ? text(body.sourceKey, 180) : "";
  try {
    await env.DB.prepare(
      `INSERT INTO home_hero (id, title, lede, button_label, image_key, source_key, image_width, image_height, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, lede = excluded.lede, button_label = excluded.button_label,
         image_key = excluded.image_key, source_key = excluded.source_key, image_width = excluded.image_width,
         image_height = excluded.image_height, updated_at = excluded.updated_at`
    ).bind(title, line(body.lede, 300), buttonLabel, imageKey || null, sourceKey || null,
      imageKey ? size(body.imageWidth) : null, imageKey ? size(body.imageHeight) : null, nowIso()).run();
    return json({ ok: true, hero: await savedHero(env) });
  } catch {
    return error("The home page change could not be saved.", 500);
  }
}

export async function onRequestDelete({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  try { await env.DB.prepare("DELETE FROM home_hero WHERE id = 1").run(); } catch { return error("The home page change could not be saved.", 500); }
  return json({ ok: true, hero: null });
}
