import { LICENSES } from "../public/assets/js/licenses.js";
import { saleBlock } from "../public/assets/js/statuses.js";
import { adminSeconds, botConfirmsAdmin } from "./_roles.js";

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
  });
}

export function error(message, status = 400, headers = {}) {
  return json({ error: message }, status, headers);
}

export function nowIso() {
  return new Date().toISOString();
}

export function siteUrl(env, request) {
  const requestOrigin = new URL(request.url).origin;
  // Pages deployments can be reached through *.pages.dev before a custom
  // domain is active. Keep OAuth and checkout redirects on the host in use.
  if (new URL(requestOrigin).hostname.endsWith(".pages.dev")) return requestOrigin;
  return String(env.SITE_URL || requestOrigin).replace(/\/$/, "");
}

export function slugify(value) {
  return String(value || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function text(value, max = 300) {
  return String(value ?? "").trim().slice(0, max);
}

export function bool(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function cookieValue(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const prefix = `${name}=`;
  const entry = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith(prefix));
  return entry ? decodeURIComponent(entry.slice(prefix.length)) : "";
}

export function cookie(name, value, maxAge, { httpOnly = true } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Lax${httpOnly ? "; HttpOnly" : ""}`;
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

export function randomToken(size = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

/** Signs an account in. Returns the cookie to send; the database only keeps a hash of its token. */
export async function createSession(env, userId, method, seconds) {
  const token = randomToken(32);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowIso()),
    env.DB.prepare("INSERT INTO sessions (token_hash, discord_id, method, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(await sha256(token), userId, method, nowIso(), new Date(Date.now() + seconds * 1000).toISOString()),
  ]);
  return cookie("__Host-zvro_session", token, seconds);
}

/**
 * The signed-in customer. method is how this session was opened, "discord" or "email", and email is
 * the address that opens the account, if it has one. is_admin is what Discord said at a Discord
 * sign-in. It is never true in an email session: use adminAccess() to decide on admin access.
 */
export async function getUser(request, env) {
  if (!env.DB) return null;
  const token = cookieValue(request, "__Host-zvro_session");
  if (!token) return null;
  const tokenHash = await sha256(token);
  return await env.DB.prepare(
    `SELECT users.discord_id AS id, users.username, users.avatar,
            users.is_admin AND sessions.method = 'discord' AS is_admin,
            CASE WHEN users.discord_id LIKE 'email:%' THEN 'email' ELSE sessions.method END AS method,
            COALESCE(email_logins.email, users.email, '') AS email,
            sessions.created_at AS signed_in_at
       FROM sessions JOIN users ON users.discord_id = sessions.discord_id
       LEFT JOIN email_logins ON email_logins.user_id = users.discord_id
      WHERE sessions.token_hash = ? AND sessions.expires_at > ? LIMIT 1`
  ).bind(tokenHash, nowIso()).first();
}

/**
 * Whether this session may use the Dev page: { ok: true }, or { ok: false, reason } to show.
 * A Discord session knows the role from signing in. An email session asks the store's bot about the
 * linked Discord account each time, and is refused whenever the role can't be confirmed.
 */
export async function adminAccess(env, user) {
  if (user.method === "discord") {
    return bool(user.is_admin) ? { ok: true } : { ok: false, reason: "This Discord account is not on the store admin list." };
  }
  if (user.id.startsWith("email:")) return { ok: false, reason: "The Dev page needs a Discord account with the admin role. Connect yours on your account page." };
  const admin = await botConfirmsAdmin(env, user.id);
  if (admin === null) return { ok: false, reason: "Your Discord roles couldn’t be checked. Sign out, then sign in with Discord." };
  if (!admin) return { ok: false, reason: "Your linked Discord account doesn’t have the store admin role." };
  // Email sessions last for days, but the Dev page closes as soon as it would after a Discord sign-in.
  if (!(Date.parse(user.signed_in_at) + adminSeconds(env) * 1000 > Date.now())) {
    return { ok: false, reason: "For safety, the Dev page closes a while after you sign in. Sign out, then sign in again to open it." };
  }
  return { ok: true };
}

export async function requireAdmin(request, env) {
  if (!env.DB) return { response: error("Store database is not connected yet.", 503) };
  const user = await getUser(request, env);
  if (!user) return { response: error("Sign in with Discord to continue.", 401) };
  const access = await adminAccess(env, user);
  return access.ok ? { user } : { response: error(access.reason, 403) };
}

/** Card payments need both secrets: without the webhook one, a customer could pay and never get the order. */
export function cardReady(env) {
  return env.CARD_PAYMENTS === "on" && Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

export function mediaUrl(key) {
  return key ? `/api/media/${encodeURIComponent(key)}` : "";
}

/** Most serious first. The storefront's names and descriptions are in public/assets/js/statuses.js. */
export const STATUSES = ["down", "limited", "maintenance", "updating", "operational"];
const OLD_STATUSES = { degraded: "limited", outage: "down" };

/** Reads a stored status, including the names used before migration 0002. */
export function statusOf(value, fallback = "unknown") {
  const status = OLD_STATUSES[value] || value;
  return STATUSES.includes(status) ? status : fallback;
}

/** One status for a whole list. A status nobody has set keeps the list from reading as fully operational. */
export function overallStatus(states) {
  const worst = STATUSES.find((status) => states.includes(status));
  if (!worst || (worst === "operational" && states.includes("unknown"))) return "unknown";
  return worst;
}

/** Products that are down or in maintenance can't be bought. Every other status stays on sale. */
export function canBuy(product) {
  return !saleBlock(statusOf(product.status, "operational"));
}

export function productView(row) {
  return {
    id: row.id,
    categoryId: row.category_id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    priceCents: Number(row.price_cents || 0),
    currency: row.currency || "usd",
    imageUrl: row.image_key ? mediaUrl(row.image_key) : row.default_image || "",
    status: statusOf(row.status, "operational"),
    active: bool(row.is_active),
    sortOrder: Number(row.sort_order || 0),
    updatedAt: row.updated_at,
  };
}

/** Every license length on sale as { productId: [{ license, priceCents }] }, shortest first. */
export async function licensePrices(env) {
  const order = Object.keys(LICENSES);
  const rows = await env.DB.prepare("SELECT product_id, license, price_cents FROM product_licenses").all();
  const prices = {};
  for (const row of rows.results.filter((item) => order.includes(item.license)).sort((a, b) => order.indexOf(a.license) - order.indexOf(b.license))) {
    (prices[row.product_id] ||= []).push({ license: row.license, priceCents: Number(row.price_cents) });
  }
  return prices;
}

export function categoryView(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    imageUrl: row.image_key ? mediaUrl(row.image_key) : row.default_image || "",
    active: bool(row.is_active),
    sortOrder: Number(row.sort_order || 0),
    updatedAt: row.updated_at,
  };
}
