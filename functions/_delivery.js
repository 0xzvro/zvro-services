import { isEmailOnly } from "./_accounts.js";
import { emailReady, sendOrder } from "./_email.js";
import { MAX_KEYS_PER_RUN, makeKeys } from "./_keygen.js";
import { LOADER_ONLY } from "./_loader.js";
import { loaderAddress } from "./_loader-app.js";
import { nowIso, siteUrl } from "./_shared.js";
import { storeName } from "./_site.js";

const DISCORD_API = "https://discord.com/api/v10";
const FREE_KEYS = "SELECT COUNT(*) FROM product_keys WHERE product_id = ?2 AND license = ?5 AND order_item_id IS NULL";
const IS_PAID = "(SELECT orders.state FROM orders JOIN order_items ON order_items.order_id = orders.id WHERE order_items.id = ?1) = 'paid'";

/**
 * Delivers one line of a paid order from the product's keys for the length that was
 * bought, and its file or download link.
 * Safe to run twice or at the same time: both statements run in one transaction, a line
 * gets all of its keys or none, and a line that already has keys gets no more.
 */
function deliveryStatements(env, item, timestamp) {
  return [
    env.DB.prepare(
      `UPDATE product_keys SET order_item_id = ?1, assigned_at = ?4
        WHERE id IN (SELECT id FROM product_keys WHERE product_id = ?2 AND license = ?5 AND order_item_id IS NULL ORDER BY id LIMIT ?3)
          AND EXISTS (SELECT 1 FROM product_delivery WHERE product_id = ?2 AND uses_keys = 1 AND key_source = 'list')
          AND NOT EXISTS (SELECT 1 FROM product_keys WHERE order_item_id = ?1)
          AND EXISTS (SELECT 1 FROM order_items WHERE id = ?1 AND delivered_at IS NULL)
          AND ${IS_PAID}
          AND (${FREE_KEYS}) >= ?3`
    ).bind(item.id, item.product_id, item.quantity, timestamp, item.license),
    env.DB.prepare(
      `UPDATE order_items SET
          delivered_at = CASE WHEN uses.keys = 0 OR uses.held >= quantity THEN ?2 END,
          awaiting_stock = CASE WHEN uses.keys = 0 OR uses.held >= quantity THEN 0 ELSE 1 END
         FROM (SELECT product_delivery.uses_keys AS keys,
                      (SELECT COUNT(*) FROM product_keys WHERE order_item_id = ?1) AS held
                 FROM product_delivery WHERE product_id = ?3) AS uses
        WHERE id = ?1 AND delivered_at IS NULL AND ${IS_PAID}`
    ).bind(item.id, timestamp, item.product_id),
  ];
}

/** Whether a product_delivery row has something to hand out by itself. */
export const IS_AUTOMATIC = "(product_delivery.uses_keys = 1 OR product_delivery.download_url <> '' OR product_delivery.file_key IS NOT NULL)";

// Only products with a key, a file or a link set up are delivered automatically.
const DELIVERABLE = `SELECT order_items.id, order_items.order_id, order_items.product_id, order_items.license, order_items.quantity,
    product_delivery.uses_keys = 1 AND product_delivery.key_source = 'keygen' AS from_keygen
  FROM order_items
  JOIN orders ON orders.id = order_items.order_id
  JOIN product_delivery ON product_delivery.product_id = order_items.product_id
 WHERE orders.state = 'paid' AND order_items.delivered_at IS NULL
   AND ${IS_AUTOMATIC}`;

async function deliverItems(env, items) {
  // Keys from Keygen are made first. The statements below then find them already given to the line.
  let left = MAX_KEYS_PER_RUN;
  for (const item of items) if (item.from_keygen) left -= await makeKeys(env, item, left);
  const timestamp = nowIso();
  if (items.length) await env.DB.batch(items.flatMap((item) => deliveryStatements(env, item, timestamp)));
}

export async function deliverOrder(env, orderId) {
  const items = await env.DB.prepare(`${DELIVERABLE} AND order_items.order_id = ? ORDER BY order_items.position`).bind(orderId).all();
  await deliverItems(env, items.results);
}

export async function deliverItem(env, itemId) {
  const items = await env.DB.prepare(`${DELIVERABLE} AND order_items.id = ?`).bind(itemId).all();
  await deliverItems(env, items.results);
}

/** Gives new stock to paid orders that ran out of keys, oldest first. Returns the ids of the orders it tried. */
export async function deliverWaiting(env, productId) {
  const items = await env.DB.prepare(
    `${DELIVERABLE} AND order_items.product_id = ? AND order_items.awaiting_stock = 1
       -- Orders for a length that has no keys must not hold up the others.
       AND (product_delivery.uses_keys = 0 OR product_delivery.key_source = 'keygen' OR EXISTS (SELECT 1 FROM product_keys
         WHERE product_id = order_items.product_id AND license = order_items.license AND order_item_id IS NULL))
     ORDER BY orders.created_at LIMIT 25`
  ).bind(productId).all();
  await deliverItems(env, items.results);
  return [...new Set(items.results.map((item) => item.order_id))];
}

/**
 * Tries Keygen again for paid orders whose keys it couldn't make, at most once a minute for each. Visits to
 * the store and the Dev page call it. Does nothing when no order is waiting for Keygen.
 */
export async function retryKeygen(env, request, waitUntil) {
  const claimed = await env.DB.prepare(
    `UPDATE keygen_keys SET tried_at = ?1 WHERE tried_at < ?2 AND (order_item_id, position) IN (
       SELECT order_items.id, 0 FROM order_items JOIN orders ON orders.id = order_items.order_id
         JOIN product_delivery ON product_delivery.product_id = order_items.product_id
         JOIN keygen_keys AS first ON first.order_item_id = order_items.id AND first.position = 0
        WHERE orders.state = 'paid' AND order_items.delivered_at IS NULL AND product_delivery.uses_keys = 1
          AND product_delivery.key_source = 'keygen' ORDER BY first.tried_at LIMIT 5)
     RETURNING order_item_id`
  ).bind(nowIso(), new Date(Date.now() - 60_000).toISOString()).all();
  if (!claimed.results.length) return;
  const items = await env.DB.prepare(`${DELIVERABLE} AND order_items.id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(claimed.results.map((row) => row.order_item_id))).all();
  await deliverItems(env, items.results);
  for (const orderId of new Set(items.results.map((item) => item.order_id))) waitUntil(messageCustomer(env, request, orderId));
}

/**
 * Adds the keys and the current download to delivered lines. Every other line gets none.
 * An uploaded file becomes a link to /api/download, which checks the customer each time; site is
 * put in front of it for messages that are read outside the store. inLoader is set instead of a link
 * when the file only comes through Zvro Loader, and loaderUrl is where to get that.
 */
export async function withDelivery(env, items, site = "") {
  const ids = JSON.stringify(items.map((item) => item.id));
  const [keys, links] = await env.DB.batch([
    env.DB.prepare("SELECT order_item_id, key_value FROM product_keys WHERE order_item_id IN (SELECT value FROM json_each(?)) ORDER BY id").bind(ids),
    env.DB.prepare(
      `SELECT order_items.id, download_url, file_key IS NOT NULL AS has_file, ${LOADER_ONLY} AS in_loader, file_name, file_size FROM order_items
         JOIN product_delivery ON product_delivery.product_id = order_items.product_id
        WHERE order_items.id IN (SELECT value FROM json_each(?))`
    ).bind(ids),
  ]);
  const loaderUrl = links.results.some((row) => row.in_loader) ? await loaderAddress(env, site).catch(() => "") : "";
  return items.map((item) => {
    const link = item.delivered_at ? links.results.find((row) => row.id === item.id) : null;
    if (link?.in_loader) Object.assign(link, { has_file: 0, download_url: "" });
    return {
      ...item,
      keys: item.delivered_at ? keys.results.filter((key) => key.order_item_id === item.id).map((key) => key.key_value) : [],
      downloadUrl: link?.has_file ? `${site}/api/download/${item.id}` : link?.download_url || "",
      fileName: link?.has_file ? link.file_name : "",
      fileSize: link?.has_file ? Number(link.file_size) : 0,
      inLoader: Boolean(link?.in_loader),
      loaderUrl: link?.in_loader ? loaderUrl : "",
    };
  });
}

function messageFor(store, items, profileUrl) {
  const blocks = items.map((item) => [
    `**${item.title}**`,
    ...item.keys.map((key) => `Key: ||\`${key.replaceAll("`", "'")}\`||`),
    item.keys.some((key) => key.includes("`")) ? "Copy the exact key from your profile." : "",
    item.downloadUrl ? `Download: ${item.downloadUrl}` : "",
    item.inLoader ? "Enter your key in Zvro Loader to start it." : "",
    item.loaderUrl ? `Download Zvro Loader: ${item.loaderUrl}` : "",
    item.delivery_details,
  ].filter(Boolean).join("\n"));
  const ending = `Your orders are always on your profile: ${profileUrl}`;
  const full = [`Your ${store} order is ready.`, ...blocks, ending].join("\n\n");
  // Discord rejects messages over 2,000 characters.
  return full.length <= 2000 ? full : `Your ${store} order is ready.\n\n${ending}`;
}

async function discord(env, path, body) {
  const response = await fetch(`${DISCORD_API}${path}`, {
    method: "POST",
    headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Discord answered ${response.status}`);
  return response.json();
}

/**
 * Sends the customer their delivered lines on Discord and by email, whichever the account has. It is
 * an extra copy: the profile already has everything, so a failure is recorded for
 * the Dev page (in discord_state, for both kinds) and changes nothing else. With two ways, one
 * arriving is enough. Does nothing until the RESEND_API_KEY or DISCORD_BOT_TOKEN secret is set.
 */
export async function messageCustomer(env, request, orderId, { again = false } = {}) {
  const order = await env.DB.prepare(
    `SELECT users.discord_id, COALESCE(email_logins.email, users.email) AS email
       FROM orders JOIN users ON users.discord_id = orders.discord_id
       LEFT JOIN email_logins ON email_logins.user_id = users.discord_id
      WHERE orders.id = ? AND orders.state = 'paid'`
  ).bind(orderId).first();
  if (!order) return "off";
  const byEmail = order.email && emailReady(env);
  const byDiscord = !isEmailOnly(order.discord_id) && env.DISCORD_BOT_TOKEN;
  if (!byEmail && !byDiscord) return "off";
  // Claiming the lines first means two runs at once cannot both send the message.
  const claimed = await env.DB.prepare(
    `UPDATE order_items SET discord_state = 'sending'
      WHERE order_id = ? AND delivered_at IS NOT NULL ${again ? "" : "AND discord_state = ''"}
      RETURNING id, title, delivery_details, delivered_at`
  ).bind(orderId).all();
  if (!claimed.results.length) return "off";
  let outcome = "failed";
  try {
    const site = siteUrl(env, request);
    const items = await withDelivery(env, claimed.results, site);
    const profileUrl = `${site}/account`;
    const sendDiscord = async () => {
      const channel = await discord(env, "/users/@me/channels", { recipient_id: order.discord_id });
      await discord(env, `/channels/${channel.id}/messages`, {
        content: messageFor(await storeName(env), items, profileUrl),
        allowed_mentions: { parse: [] },
      });
    };
    const results = await Promise.allSettled([
      // Always the address they proved is theirs, never one typed at checkout.
      ...(byEmail ? [sendOrder(env, order.email, orderId, items, profileUrl)] : []),
      ...(byDiscord ? [sendDiscord()] : []),
    ]);
    if (results.some((result) => result.status === "fulfilled")) outcome = "sent";
  } catch {
    // Stays "failed".
  }
  await env.DB.prepare("UPDATE order_items SET discord_state = ? WHERE id IN (SELECT value FROM json_each(?))")
    .bind(outcome, JSON.stringify(claimed.results.map((item) => item.id))).run();
  return outcome;
}
