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

  // If the file is encrypted, peek at byte 0 for the key version and send the
  // matching decryption key in a header. Unencrypted files (starting with 'MZ')
  // are served without the header, so the loader skips decryption.
  const headers = {
    "content-type": "application/octet-stream",
    "content-length": String(object.size),
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  };
  if (object.size > 0) {
    const peek = await env.MEDIA.get(found.fileKey, { range: { offset: 0, length: 1 } });
    if (peek) {
      const first = new Uint8Array(await peek.arrayBuffer())[0];
      // A raw PE starts with 'M' (0x4D). Key versions are 1-255, so version bytes
      // 1-76 (0x01-0x4C) are unambiguously encrypted. That is plenty of room.
      if (first >= 1 && first <= 76) {
        const productKey = env[`PRODUCT_KEY_V${first}`];
        if (productKey) headers["x-product-key"] = productKey;
      }
    }
  }

  return new Response(object.body, { headers });
}
