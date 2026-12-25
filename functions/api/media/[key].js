import { error } from "../../_shared.js";

export async function onRequestGet({ env, params }) {
  if (!env.MEDIA) return error("Image storage is not connected yet.", 503);
  const key = String(params.key || "");
  if (!/^image-[a-f0-9-]+\.(webp|png|jpg)$/.test(key)) return error("Image not found.", 404);
  const object = await env.MEDIA.get(key);
  if (!object) return error("Image not found.", 404);
  // Every upload gets a new key, so a picture never changes.
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(object.body, { headers });
}
