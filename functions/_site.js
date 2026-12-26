import { BUILT_IN } from "../public/assets/js/site-content.js";

/** The parts of the storefront that were changed on the Dev page, or null when it is the original. */
export async function savedSite(env) {
  const row = await env.DB.prepare("SELECT content FROM site_content WHERE id = 1").first();
  return row ? JSON.parse(row.content) : null;
}

/** For emails and Discord messages, which must go out even if this can't be read. */
export async function storeName(env) {
  try { return (await savedSite(env))?.header?.name || BUILT_IN.header.name; } catch { return BUILT_IN.header.name; }
}
