import { encryptProduct } from "../../_product-crypto.js";
import { error, json, nowIso, requireAdmin, sameOrigin, text } from "../../_shared.js";

// Cloudflare refuses requests over 100 MB, so the browser sends a file in parts and R2 joins them.
const PART_BYTES = 10 * 1024 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const FILE_KEY = /^file-[a-f0-9-]{36}$/;

async function check(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!env.MEDIA) return error("File storage is not connected yet.", 503);
  return null;
}

const readName = (value) => text(String(value ?? "").split(/[\\/]/).pop().replace(/\p{C}/gu, ""), 180);
const upload = (env, body) => (FILE_KEY.test(body?.key) && typeof body.uploadId === "string" && body.uploadId
  ? env.MEDIA.resumeMultipartUpload(body.key, body.uploadId) : null);

/**
 * { action: "start", productId, name, size }                  opens an upload and says how large each part is
 * { action: "finish", productId, name, size, key, uploadId, parts }  joins the parts and makes the file the product's download
 * { action: "cancel", key, uploadId }                         throws the parts away
 */
export async function onRequestPost({ request, env, waitUntil }) {
  const refused = await check(request, env);
  if (refused) return refused;
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }

  if (body.action === "cancel") {
    // R2 drops unfinished uploads after a week by itself, so a failure here costs nothing.
    try { await upload(env, body)?.abort(); } catch { /* Already finished or gone. */ }
    return json({ ok: true });
  }

  const productId = text(body.productId, 80);
  const product = productId ? await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(productId).first() : null;
  if (!product) return error("Choose an existing product.", 404);
  const name = readName(body.name);
  const size = Number(body.size);
  if (!name) return error("The file needs a name.");
  if (!Number.isInteger(size) || size < 1) return error("That file is empty.");
  if (size > MAX_FILE_BYTES) return error("That file is larger than 2 GB.", 413);

  if (body.action === "start") {
    const key = `file-${crypto.randomUUID()}`;
    const { uploadId } = await env.MEDIA.createMultipartUpload(key, { httpMetadata: { contentType: "application/octet-stream" } });
    return json({ key, uploadId, partBytes: PART_BYTES });
  }

  if (body.action !== "finish") return error("Choose what to do with the file.");
  const multipart = upload(env, body);
  const count = Math.ceil(size / PART_BYTES);
  const parts = Array.isArray(body.parts) ? body.parts : [];
  if (!multipart || parts.length !== count || parts.some((part, index) => part?.partNumber !== index + 1 || typeof part.etag !== "string")) {
    return error("The upload is incomplete. Please try again.", 409);
  }
  let object;
  try { object = await multipart.complete(parts.map(({ partNumber, etag }) => ({ partNumber, etag }))); } catch {
    return error("The parts could not be joined. Please try again.", 502);
  }

  // Only encrypt files for loader-only products (Keygen keys). Auto-delivery
  // products stay unencrypted so the regular download endpoint can serve them.
  // The loader decrypts in memory after downloading. If no key is configured,
  // the file is stored as-is and the loader skips decryption (backward compatible).
  let encryptedSize = object.size;
  const delivery = await env.DB.prepare(
    "SELECT uses_keys, key_source FROM product_delivery WHERE product_id = ?"
  ).bind(productId).first();
  const isLoaderOnly = delivery?.uses_keys && delivery.key_source === "keygen";
  const keyVersion = Number(env.PRODUCT_KEY_CURRENT || 0);
  const productKey = keyVersion ? env[`PRODUCT_KEY_V${keyVersion}`] : null;
  if (isLoaderOnly && productKey) {
    try {
      const raw = await env.MEDIA.get(body.key);
      if (!raw) throw new Error("File vanished after upload");
      const plainBytes = new Uint8Array(await raw.arrayBuffer());
      const encrypted = encryptProduct(plainBytes, productKey, keyVersion);
      await env.MEDIA.put(body.key, encrypted, { httpMetadata: { contentType: "application/octet-stream" } });
      encryptedSize = encrypted.byteLength;
    } catch (cause) {
      console.error("Product encryption failed:", cause.message);
      await env.MEDIA.delete(body.key);
      return error("The file could not be encrypted. Try uploading again.", 500);
    }
  }

  let previous;
  try {
    if (object.size !== size) throw new Error("Size mismatch");
    const timestamp = nowIso();
    [previous] = await env.DB.batch([
      env.DB.prepare("SELECT file_key FROM product_delivery WHERE product_id = ?").bind(productId),
      env.DB.prepare(
        `INSERT INTO product_delivery (product_id, file_key, file_name, file_size, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(product_id) DO UPDATE SET file_key = excluded.file_key, file_name = excluded.file_name,
           file_size = excluded.file_size, updated_at = excluded.updated_at`
      ).bind(productId, body.key, name, size, timestamp),
    ]);
  } catch {
    await env.MEDIA.delete(body.key);
    return error("The file could not be saved. The product still has what it had before.", 500);
  }
  const old = previous.results[0]?.file_key;
  if (old && old !== body.key) waitUntil(env.MEDIA.delete(old));
  return json({ ok: true, fileName: name, fileSize: size });
}

/** One part of the file, streamed straight to storage: ?key=…&uploadId=…&part=1 */
export async function onRequestPut({ request, env }) {
  const refused = await check(request, env);
  if (refused) return refused;
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const multipart = upload(env, query);
  const part = Number(query.part);
  const length = Number(request.headers.get("Content-Length"));
  if (!multipart || !Number.isInteger(part) || part < 1 || part > MAX_FILE_BYTES / PART_BYTES + 1) return error("Start the upload again.");
  if (!request.body || !(length > 0) || length > PART_BYTES) return error("That part has the wrong size.", 413);
  try {
    const { partNumber, etag } = await multipart.uploadPart(part, request.body);
    return json({ partNumber, etag });
  } catch {
    return error("Storage did not accept that part.", 502);
  }
}

/** { productId } removes the product's file. Customers who bought it can no longer download it. */
export async function onRequestDelete({ request, env }) {
  const refused = await check(request, env);
  if (refused) return refused;
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const productId = text(body.productId, 80);
  const [previous] = await env.DB.batch([
    env.DB.prepare("SELECT file_key FROM product_delivery WHERE product_id = ?").bind(productId),
    env.DB.prepare("UPDATE product_delivery SET file_key = NULL, file_name = '', file_size = 0, updated_at = ? WHERE product_id = ?").bind(nowIso(), productId),
  ]);
  const key = previous.results[0]?.file_key;
  if (!key) return error("This product has no file.", 404);
  await env.MEDIA.delete(key);
  return json({ ok: true });
}
