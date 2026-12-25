import { error, json, requireAdmin, sameOrigin } from "../../_shared.js";

const MAX_PREVIEW_BYTES = 16 * 1024 * 1024;
const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
const imageTypes = new Map([
  ["image/webp", "webp"],
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
]);

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.MEDIA) return error("Product image storage is not connected yet.", 503);
  let form;
  try { form = await request.formData(); } catch { return error("Upload a valid image file."); }
  const preview = form.get("preview");
  const source = form.get("source");
  if (!(preview instanceof File) || preview.size < 1 || preview.size > MAX_PREVIEW_BYTES) {
    return error("The preview image is missing or is larger than 16 MB.");
  }
  const extension = imageTypes.get(preview.type);
  if (!extension) return error("Use PNG, JPG, or WebP for the product preview.");
  const previewKey = `image-${crypto.randomUUID()}.${extension}`;
  await env.MEDIA.put(previewKey, preview.stream(), {
    httpMetadata: { contentType: preview.type, cacheControl: "public, max-age=3600" },
    customMetadata: { uploadedBy: auth.user.id },
  });

  let sourceKey = "";
  if (source instanceof File && source.size > 0) {
    const isPsd = source.name.toLowerCase().endsWith(".psd");
    const sourceType = isPsd ? "application/octet-stream" : source.type;
    if (source.size > MAX_SOURCE_BYTES || (!isPsd && !imageTypes.has(source.type))) {
      await env.MEDIA.delete(previewKey);
      return error("The editable source must be a PSD or an image under 40 MB.");
    }
    const sourceExtension = isPsd ? "psd" : imageTypes.get(sourceType);
    sourceKey = `source-${crypto.randomUUID()}.${sourceExtension}`;
    await env.MEDIA.put(sourceKey, source.stream(), {
      httpMetadata: { contentType: sourceType },
      customMetadata: { uploadedBy: auth.user.id },
    });
  }
  return json({ imageKey: previewKey, sourceKey, imageUrl: `/api/media/${encodeURIComponent(previewKey)}` });
}
