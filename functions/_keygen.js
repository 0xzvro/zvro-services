import { LICENSE_SECONDS, LICENSES } from "../public/assets/js/licenses.js";
import { nowIso } from "./_shared.js";

const API = "https://api.keygen.sh/v1/accounts";
// Cloudflare limits how many requests one visit can make. The rest are made on the next try.
export const MAX_KEYS_PER_RUN = 10;

/** Keygen needs the account id in wrangler.toml and the KEYGEN_TOKEN secret. */
export function keygenReady(env) {
  return Boolean(env.KEYGEN_ACCOUNT_ID && env.KEYGEN_TOKEN);
}

/** reason: "limit" for a full plan, "access" for a refused token, "missing", "refused" or "unreachable". */
class KeygenError extends Error {
  constructor(reason, message, codes = []) {
    super(message);
    this.reason = reason;
    this.codes = codes;
  }
}

function reasonFor(status, codes) {
  if (status === 402 || codes.some((code) => /LIMIT_EXCEEDED/.test(code))) return "limit";
  if (status === 401 || status === 403) return "access";
  if (status === 404) return "missing";
  return status === 429 || status >= 500 ? "unreachable" : "refused";
}

async function call(env, method, path, data) {
  let response;
  try {
    response = await fetch(`${API}/${encodeURIComponent(env.KEYGEN_ACCOUNT_ID)}/${path}`, {
      method,
      headers: { authorization: `Bearer ${env.KEYGEN_TOKEN}`, accept: "application/vnd.api+json", ...(data && { "content-type": "application/vnd.api+json" }) },
      body: data && JSON.stringify({ data }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new KeygenError("unreachable", "Keygen did not answer");
  }
  const body = await response.json().catch(() => ({}));
  if (response.ok) return body.data;
  const errors = Array.isArray(body.errors) ? body.errors : [];
  const codes = errors.map((item) => String(item.code || ""));
  throw new KeygenError(reasonFor(response.status, codes), `Keygen answered ${response.status} ${codes.join(" ")} ${errors[0]?.source?.pointer || ""}`.trim(), codes);
}

const linked = (type, id) => ({ data: { type, id } });

/** The Keygen product for a store product. It is made the first time. */
async function productFor(env, productId) {
  const saved = await env.DB.prepare("SELECT keygen_id FROM keygen_products WHERE product_id = ?").bind(productId).first();
  if (saved) return saved.keygen_id;
  const { title } = await env.DB.prepare("SELECT title FROM products WHERE id = ?").bind(productId).first();
  const code = `zvro-${productId}`;
  let product;
  try {
    product = await call(env, "POST", "products", { type: "products", attributes: { name: title, code } });
  } catch (cause) {
    if (cause.reason !== "refused") throw cause;
    // The code is taken when an earlier try made the product and its answer got lost.
    product = (await call(env, "GET", "products?limit=100")).find((item) => item.attributes.code === code);
    if (!product) throw cause;
  }
  await env.DB.prepare("INSERT INTO keygen_products (product_id, keygen_id) VALUES (?1, ?2) ON CONFLICT(product_id) DO UPDATE SET keygen_id = ?2")
    .bind(productId, product.id).run();
  return product.id;
}

// The licence clock starts when the key is first activated on a PC, not when it is bought or merely checked.
const EXPIRATION_BASIS = "FROM_FIRST_ACTIVATION";

/** The Keygen policy for one length of a product. It holds how long a key works. */
async function policyFor(env, productId, license) {
  const saved = await env.DB.prepare("SELECT keygen_id FROM keygen_policies WHERE product_id = ? AND license = ?").bind(productId, license).first();
  if (saved) return saved.keygen_id;
  const keygenProduct = await productFor(env, productId);
  let policy;
  try {
    policy = await call(env, "POST", "policies", {
      type: "policies",
      attributes: {
        name: LICENSES[license] || "Lifetime",
        duration: LICENSE_SECONDS[license] ?? null,
        // The time starts when the key is first activated on a PC (see EXPIRATION_BASIS), not when it is bought.
        expirationBasis: EXPIRATION_BASIS,
        // A program has to say which product it is, so a key for one product can't open another.
        requireProductScope: true,
      },
      relationships: { product: linked("products", keygenProduct) },
    });
  } catch (cause) {
    // Someone deleted the product in Keygen. The next try makes it again.
    if (cause.reason === "missing") await env.DB.prepare("DELETE FROM keygen_products WHERE product_id = ?").bind(productId).run();
    throw cause;
  }
  await env.DB.prepare("INSERT INTO keygen_policies (product_id, license, keygen_id) VALUES (?1, ?2, ?3) ON CONFLICT(product_id, license) DO NOTHING")
    .bind(productId, license, policy.id).run();
  return policy.id;
}

/** Makes what Keygen needs before the first sale, so a wrong token shows up on the Dev page and not in an order. */
export async function prepareProduct(env, productId, licenses) {
  for (const license of licenses) {
    const policyId = await policyFor(env, productId, license);
    // Bring a policy made by an older version into line, so re-saving a product fixes its timers.
    await call(env, "PATCH", `policies/${policyId}`, { type: "policies", attributes: { expirationBasis: EXPIRATION_BASIS } });
  }
}

// No 0, O, 1, I or L, so a key can be typed. 25 of these are about 124 bits.
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newKey() {
  const picks = [];
  while (picks.length < 25) {
    // Bytes past the last full round are left out, so every letter is equally likely.
    picks.push(...[...crypto.getRandomValues(new Uint8Array(40))].filter((byte) => byte < 256 - (256 % LETTERS.length)).map((byte) => LETTERS[byte % LETTERS.length]));
  }
  return `ZVRO-${picks.slice(0, 25).join("").match(/.{5}/g).join("-")}`;
}

async function makeKey(env, item, policyId, key) {
  try {
    const license = await call(env, "POST", "licenses", {
      type: "licenses",
      // Nothing about the customer is sent, only the order number.
      attributes: { name: `Order ${item.order_id.slice(0, 8)}`, key, metadata: { orderId: item.order_id } },
      relationships: { policy: linked("policies", policyId) },
    });
    return license.id;
  } catch (cause) {
    if (cause.reason !== "refused" && cause.reason !== "missing") throw cause;
    // An earlier try may have made this key and lost the answer.
    const made = await call(env, "GET", `licenses/${encodeURIComponent(key)}`).catch(() => null);
    if (made?.attributes?.key === key) return made.id;
    // Otherwise the policy may have been deleted in Keygen. The next try makes it again.
    await env.DB.prepare("DELETE FROM keygen_policies WHERE product_id = ? AND license = ?").bind(item.product_id, item.license).run();
    throw cause;
  }
}

/**
 * Makes the keys of one paid order line in Keygen and gives them to it, all at once when every one exists.
 * Safe to run twice or at the same time. Returns how many keys it asked for. A failure is saved with the
 * line, and it is tried again later.
 */
export async function makeKeys(env, item, limit) {
  const timestamp = nowIso();
  const statement = env.DB.prepare("INSERT OR IGNORE INTO keygen_keys (order_item_id, position, key_value, tried_at) VALUES (?, ?, ?, ?)");
  await env.DB.batch(Array.from({ length: item.quantity }, (_, position) => statement.bind(item.id, position, newKey(), timestamp)));
  const open = (await env.DB.prepare("SELECT position, key_value FROM keygen_keys WHERE order_item_id = ? AND keygen_id IS NULL ORDER BY position LIMIT ?")
    .bind(item.id, limit).all()).results;
  let problem = "";
  try {
    if (open.length) {
      if (!keygenReady(env)) throw new KeygenError("access", "KEYGEN_TOKEN is not set");
      const policyId = await policyFor(env, item.product_id, item.license);
      const results = await Promise.allSettled(open.map(async ({ position, key_value: key }) => {
        const id = await makeKey(env, item, policyId, key);
        await env.DB.prepare("UPDATE keygen_keys SET keygen_id = ?, problem = '' WHERE order_item_id = ? AND position = ?").bind(id, item.id, position).run();
      }));
      const failed = results.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
    }
  } catch (cause) {
    console.error("Keygen:", cause.message);
    problem = ["limit", "access"].includes(cause.reason) ? cause.reason : "unreachable";
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE keygen_keys SET tried_at = ?2, problem = ?3 WHERE order_item_id = ?1 AND keygen_id IS NULL").bind(item.id, nowIso(), problem),
    env.DB.prepare(
      `INSERT OR IGNORE INTO product_keys (product_id, license, key_value, order_item_id, assigned_at, created_at)
       SELECT ?2, ?3, key_value, ?1, ?4, ?4 FROM keygen_keys
        WHERE order_item_id = ?1 AND NOT EXISTS (SELECT 1 FROM keygen_keys WHERE order_item_id = ?1 AND keygen_id IS NULL)
          AND NOT EXISTS (SELECT 1 FROM product_keys WHERE order_item_id = ?1)
          AND EXISTS (SELECT 1 FROM order_items JOIN orders ON orders.id = order_items.order_id
                       WHERE order_items.id = ?1 AND order_items.delivered_at IS NULL AND orders.state = 'paid')
        ORDER BY position`
    ).bind(item.id, item.product_id, item.license, nowIso()),
  ]);
  return open.length;
}

/**
 * What stops Keygen from making keys right now: "limit", "access" or "". It comes from paid orders that are
 * still waiting, so it clears itself once their keys are made. Nothing more is sold until then.
 */
export async function keygenProblem(env) {
  if (!keygenReady(env)) return "access";
  const row = await env.DB.prepare(
    `SELECT keygen_keys.problem FROM keygen_keys
       JOIN order_items ON order_items.id = keygen_keys.order_item_id JOIN orders ON orders.id = order_items.order_id
      WHERE keygen_keys.keygen_id IS NULL AND keygen_keys.problem IN ('limit', 'access')
        AND order_items.delivered_at IS NULL AND orders.state = 'paid' LIMIT 1`
  ).first();
  return row?.problem || "";
}

/** Turns the order's keys off after a refund, or on again. Returns false when Keygen didn't confirm all of them. */
export async function setKeysActive(env, orderId, active) {
  const keys = (await env.DB.prepare(
    "SELECT keygen_keys.keygen_id FROM keygen_keys JOIN order_items ON order_items.id = keygen_keys.order_item_id WHERE order_items.order_id = ? AND keygen_keys.keygen_id IS NOT NULL"
  ).bind(orderId).all()).results;
  const results = await Promise.allSettled(keys.map(async ({ keygen_id: id }) => {
    try {
      await call(env, "POST", `licenses/${id}/actions/${active ? "reinstate" : "suspend"}`);
    } catch (cause) {
      // Keygen refuses a key that is already in that state, so look before calling it a failure.
      const license = await call(env, "GET", `licenses/${id}`);
      if (license.attributes.suspended === active) throw cause;
    }
  }));
  return results.every((result) => result.status === "fulfilled");
}

/** Links a key to one PC for Zvro Loader. Returns "ok", "taken" (on another PC), "plan" (no device room on the plan), or "failed". */
export async function linkDevice(env, licenseId, fingerprint, name) {
  try {
    await call(env, "POST", "machines", {
      type: "machines",
      attributes: { fingerprint, platform: "Windows", ...(name && { name }) },
      relationships: { license: linked("licenses", licenseId) },
    });
    return "ok";
  } catch (cause) {
    if (cause.codes?.includes("FINGERPRINT_TAKEN")) return "ok"; // Linked before.
    if (cause.codes?.includes("MACHINE_LIMIT_EXCEEDED")) return "taken";
    if (cause.reason === "limit") return "plan"; // the account's Keygen plan is out of device room
    console.error("Keygen device:", cause.message);
    return "failed:" + String(cause.message || cause.reason || "unknown").slice(0, 120);
  }
}

/** Asks Keygen about a key for one product on one PC. Returns its code, "VALID" when it works, or "UNREACHABLE". */
export async function checkKey(env, key, product, fingerprint) {
  try {
    const response = await fetch(`${API}/${encodeURIComponent(env.KEYGEN_ACCOUNT_ID)}/licenses/actions/validate-key`, {
      method: "POST",
      headers: { accept: "application/vnd.api+json", "content-type": "application/vnd.api+json" },
      body: JSON.stringify({ meta: { key, scope: { product, fingerprint } } }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return "UNREACHABLE";
    const { meta } = await response.json();
    return meta.valid === true ? "VALID" : String(meta.code || "INVALID");
  } catch {
    return "UNREACHABLE";
  }
}
