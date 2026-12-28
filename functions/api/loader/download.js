import { checkKey, keygenReady } from "../../_keygen.js";
import { readLoaderRequest } from "../../_loader.js";
import { error } from "../../_shared.js";

/**
 * { key, device } answers with the product's file itself. There is no address that can be shared: every
 * download asks Keygen whether this key is valid for this product on this PC.
 */
export async function onRequestPost({ request, env }) {
  const found = await readLoaderRequest(request, env);
  if (found.response) return found.response;
  if (!env.MEDIA || !keygenReady(env)) return error("Downloads are not connected yet.", 503);
  if (!found.fileKey) return error("There is no file for this product yet.", 404);
  const code = await checkKey(env, found.key, found.keygenProduct, found.device);
  if (code === "UNREACHABLE") return error("Keys can’t be checked right now. Try again in a minute.", 503);
  if (code !== "VALID") return error(code === "EXPIRED" ? "This key has expired." : "This key is not active on this PC.", 403);
  const object = await env.MEDIA.get(found.fileKey);
  if (!object) return error("There is no file for this product yet.", 404);
  return new Response(object.body, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(object.size),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
