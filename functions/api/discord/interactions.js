import { COMMANDS, customerRole, finishReply, fromDiscord, lengthName } from "../../_discord.js";
import { readLoaderApp } from "../../_loader-app.js";
import { hasAdminRole, isListedAdmin } from "../../_roles.js";
import { error, json, siteUrl } from "../../_shared.js";
import { keyProducts, makeStaffKeys } from "../../_staff-keys.js";

const [PING, COMMAND, AUTOCOMPLETE] = [1, 2, 4];
const [PONG, MESSAGE, THINKING, CHOICES] = [1, 4, 5, 8];
const ONLY_YOU = 64;
// Stands for a product that is sold without lengths, because Discord wants an answer.
const NO_LENGTH = "none";

const say = (content) => json({ type: MESSAGE, data: { content, flags: ONLY_YOU, allowed_mentions: { parse: [] } } });
const isStaff = (env, member) => isListedAdmin(env, member.user.id) || hasAdminRole(env, member);

/** Discord sends every command here. The signature is checked first, so nobody else can. */
export async function onRequestPost({ request, env, waitUntil }) {
  if (!env.DB || !env.DISCORD_BOT_TOKEN) return error("Discord commands are not set up yet.", 503);
  const body = await request.text();
  let signed = false;
  try { signed = await fromDiscord(request, env, body); } catch (cause) { console.error("Discord signature:", cause.message); }
  if (!signed) return error("The request was not signed by Discord.", 401);
  const interaction = JSON.parse(body);
  if (interaction.type === PING) return json({ type: PONG });

  const { member, data } = interaction;
  if (interaction.guild_id !== String(env.DISCORD_GUILD_ID) || !member?.user?.id) return say("Use this in the Zvro server.");
  const options = Object.fromEntries((data?.options || []).map((option) => [option.name, option]));

  if (interaction.type === AUTOCOMPLETE) {
    return json({ type: CHOICES, data: { choices: data.name === COMMANDS.keys && isStaff(env, member) ? await suggest(env, options) : [] } });
  }
  if (interaction.type !== COMMAND) return say("That isn’t something this bot can do.");

  let work;
  if (data.name === COMMANDS.keys) {
    // The roles are part of what Discord signed, so they are the member's roles right now.
    if (!isStaff(env, member)) return say("Only staff can make keys.");
    work = () => generate(env, interaction, options);
  } else if (data.name === COMMANDS.loader) {
    work = () => sendLoader(env, request, interaction);
  } else return say("That command is no longer in use.");

  // Discord waits three seconds for an answer, and Keygen can take longer. The message is filled in after.
  waitUntil(work().catch(async (cause) => {
    console.error(`/${data.name}:`, cause.message);
    await finishReply(interaction, "Something went wrong. Try again in a minute.").catch(() => {});
  }));
  return json({ type: THINKING, data: { flags: ONLY_YOU } });
}

async function suggest(env, options) {
  const products = await keyProducts(env);
  const focused = Object.values(options).find((option) => option.focused);
  const typed = String(focused?.value || "").toLowerCase();
  const all = focused?.name === "length"
    ? (products.find((product) => product.id === options.product?.value)?.licenses || []).map((license) => ({ name: lengthName(license), value: license || NO_LENGTH }))
    : products.map((product) => ({ name: product.title.slice(0, 100), value: product.id }));
  return all.filter((choice) => choice.name.toLowerCase().includes(typed)).slice(0, 25);
}

/** /genkey */
async function generate(env, interaction, options) {
  const reply = (content) => finishReply(interaction, content);
  const products = await keyProducts(env);
  const same = (a, b) => a.toLowerCase() === String(b ?? "").trim().toLowerCase();
  // Someone can type a name and press enter without picking it from the list.
  const product = products.find((item) => item.id === options.product?.value || same(item.title, options.product?.value));
  if (!product) return reply("Pick a product from the list. Only products with keys set up under Automatic delivery on the Dev page are in it.");
  const chosen = options.length?.value;
  const license = product.licenses.find((item) => (item || NO_LENGTH) === chosen || same(lengthName(item), chosen));
  if (license === undefined) return reply(`Pick a length that ${product.title} is sold for: ${product.licenses.map(lengthName).join(", ")}.`);
  const amount = options.amount?.value ?? 1;
  if (!Number.isInteger(amount) || amount < 1 || amount > 10) return reply("Make between 1 and 10 keys at a time.");

  const { user } = interaction.member;
  const made = await makeStaffKeys(env, { product, license, amount, staffName: user.username, requestId: interaction.id });
  if (made.problem) return reply(`No keys were made. ${made.problem}`);
  return reply([
    `**${made.title}**${made.keys.length > 1 ? `, ${made.keys.length} keys` : ""}`,
    `\`\`\`\n${made.keys.join("\n")}\n\`\`\``,
    `Only you can see this. To turn ${made.keys.length > 1 ? "them" : "it"} off later, find order ${made.orderId.slice(0, 8)} on the Dev page.`,
  ].join("\n").slice(0, 2000));
}

/** Staff, people with the customer role, and anyone with a paid order. */
async function mayHaveLoader(env, member) {
  if (isStaff(env, member)) return true;
  const paid = await env.DB.prepare("SELECT 1 FROM orders WHERE discord_id = ? AND state = 'paid' AND kind = 'purchase' LIMIT 1").bind(member.user.id).first();
  if (paid) return true;
  const role = await customerRole(env).catch(() => null);
  return Boolean(role) && member.roles.includes(role.id);
}

/** /getloader */
async function sendLoader(env, request, interaction) {
  if (!(await mayHaveLoader(env, interaction.member))) {
    return finishReply(interaction, `Zvro Loader is for customers. Buy a product at ${siteUrl(env, request)}, signed in with this Discord account, then run this again.`);
  }
  const app = await readLoaderApp(env);
  if (!app) return finishReply(interaction, "Zvro Loader isn’t available yet. Ask staff to upload it.");
  return finishReply(interaction, "Here is **Zvro Loader**. Download it, open it, create an account and enter your key. Only you can see this message.", app);
}
