import { LICENSES } from "../public/assets/js/licenses.js";

const API = "https://discord.com/api/v10";

export class DiscordError extends Error {
  constructor(status, code, detail = "") {
    super(`Discord answered ${status || "nothing"} ${code || ""} ${detail}`.trim());
    this.status = status;
    this.code = code;
  }
}

/** A request as the store's bot. */
export async function bot(env, method, path, body) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new DiscordError(0);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new DiscordError(response.status, Number(result.code) || 0, JSON.stringify(result.errors || "").slice(0, 300));
  return result;
}

/* Requests from Discord */

const hex = (value) => Uint8Array.from(value.match(/../g), (pair) => parseInt(pair, 16));
let publicKey = null;

/** The key that proves a request comes from Discord. It never changes, so it is read once and kept. */
async function discordKey(env) {
  if (!publicKey) {
    const { verify_key: value } = await bot(env, "GET", "/applications/@me");
    publicKey = await crypto.subtle.importKey("raw", hex(value), { name: "Ed25519" }, false, ["verify"]);
  }
  return publicKey;
}

/** Whether Discord signed this body within the last five minutes. */
export async function fromDiscord(request, env, body) {
  const signature = request.headers.get("X-Signature-Ed25519") || "";
  const timestamp = request.headers.get("X-Signature-Timestamp") || "";
  if (!/^[a-f0-9]{128}$/i.test(signature) || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  return crypto.subtle.verify({ name: "Ed25519" }, await discordKey(env), hex(signature), new TextEncoder().encode(timestamp + body));
}

/**
 * Fills in the private "thinking" message that a command was answered with. content is text, or a whole message
 * with embeds and buttons. file is { name, data }.
 * The interaction's own token allows this for 15 minutes.
 */
export async function finishReply(interaction, content, file) {
  const message = { ...(typeof content === "string" ? { content } : content), allowed_mentions: { parse: [] }, ...(file && { attachments: [{ id: 0, filename: file.name }] }) };
  let body = JSON.stringify(message);
  if (file) {
    body = new FormData();
    body.append("payload_json", JSON.stringify(message));
    body.append("files[0]", new Blob([file.data], { type: "application/octet-stream" }), file.name);
  }
  const response = await fetch(`${API}/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`, {
    method: "PATCH",
    headers: file ? {} : { "content-type": "application/json" },
    body,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new DiscordError(response.status, 0);
}

/* Roles */

const guildRoles = (env) => bot(env, "GET", `/guilds/${encodeURIComponent(env.DISCORD_GUILD_ID)}/roles`);

/** The customer role: CUSTOMER_ROLE_ID, or the role that is called Customer. */
export async function customerRole(env, roles) {
  const all = roles || (await guildRoles(env));
  return all.find((role) => (env.CUSTOMER_ROLE_ID ? role.id === String(env.CUSTOMER_ROLE_ID) : /^customers?$/i.test(role.name.trim()))) || null;
}

/* Setting up */

export const COMMANDS = { keys: "genkey", loader: "getloader", filter: "automod" };
const [STRING, INTEGER] = [3, 4];

// Administrator, Manage Server, Manage Roles, Ban, Kick, Manage Messages. Rarer ones first.
const STAFF_PERMISSIONS = [3n, 5n, 28n, 2n, 1n, 13n].map((bit) => 1n << bit);

/**
 * A permission that the admin role has and members don't. Discord then shows the command only to people
 * with it. null shows it to everyone. This is tidiness: the command itself always checks the role.
 */
function staffPermission(env, roles) {
  const permissions = (id) => BigInt(roles.find((role) => role.id === String(id))?.permissions || 0);
  const [admin, everyone] = [permissions(env.ADMIN_ROLE_ID), permissions(env.DISCORD_GUILD_ID)];
  const found = STAFF_PERMISSIONS.find((bit) => admin & bit && !(everyone & bit));
  return found ? String(found) : null;
}

export const endpointFor = (site) => `${site}/api/discord/interactions`;

/** What the Dev page shows: whether Discord sends commands to this store, and the customer role's name. */
export async function commandState(env, site) {
  const [app, roles] = await Promise.all([bot(env, "GET", "/applications/@me"), guildRoles(env)]);
  const commands = await bot(env, "GET", `/applications/${app.id}/guilds/${env.DISCORD_GUILD_ID}/commands`);
  return {
    connected: app.interactions_endpoint_url === endpointFor(site) && Object.values(COMMANDS).every((name) => commands.some((item) => item.name === name)),
    // Another program already answers this bot's commands. Taking over would break it.
    elsewhere: Boolean(app.interactions_endpoint_url) && app.interactions_endpoint_url !== endpointFor(site),
    customerRole: (await customerRole(env, roles))?.name || "",
  };
}

/** Adds the commands to the server, then tells Discord where to send them. Safe to run again. */
export async function connectCommands(env, site) {
  const [app, roles] = await Promise.all([bot(env, "GET", "/applications/@me"), guildRoles(env)]);
  const add = (command) => bot(env, "POST", `/applications/${app.id}/guilds/${env.DISCORD_GUILD_ID}/commands`, { type: 1, ...command });
  await add({
    name: COMMANDS.keys,
    description: "Staff only: make license keys for a product",
    default_member_permissions: staffPermission(env, roles),
    options: [
      { type: STRING, name: "product", description: "Which product", required: true, autocomplete: true },
      { type: STRING, name: "length", description: "How long the key works", required: true, autocomplete: true },
      { type: INTEGER, name: "amount", description: "How many keys, 1 if left out", min_value: 1, max_value: 10 },
    ],
  });
  await add({ name: COMMANDS.loader, description: "Get Zvro Loader. Only you see the reply.", default_member_permissions: null });
  await add({ name: COMMANDS.filter, description: "Staff only: see and change the blocked words", default_member_permissions: staffPermission(env, roles) });
  // Discord calls the address with a signed test before it accepts it.
  await bot(env, "PATCH", "/applications/@me", { interactions_endpoint_url: endpointFor(site) });
}

export const lengthName = (license) => (license ? LICENSES[license] : "No length");
