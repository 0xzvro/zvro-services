import { mediaUrl } from "./_shared.js";

/** The saved top section of the home page, or null when the built-in one is in use. */
export async function savedHero(env) {
  const row = await env.DB.prepare("SELECT * FROM home_hero WHERE id = 1").first();
  if (!row) return null;
  return {
    title: row.title,
    lede: row.lede,
    buttonLabel: row.button_label,
    imageKey: row.image_key || "",
    sourceKey: row.source_key || "",
    imageUrl: mediaUrl(row.image_key),
    imageWidth: row.image_width,
    imageHeight: row.image_height,
  };
}
