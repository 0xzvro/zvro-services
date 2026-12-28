import { commandState, connectCommands } from "../../_discord.js";
import { loaderInfo, MAX_LOADER_BYTES, removeLoaderApp, saveLoaderApp } from "../../_loader-app.js";
import { error, json, requireAdmin, sameOrigin, siteUrl } from "../../_shared.js";

async function check(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;
  return request.method === "GET" || (await sameOrigin(request)) ? null : error("Request origin was rejected.", 403);
}

/** The bot's commands and the uploaded Zvro Loader. */
export async function onRequestGet({ request, env }) {
  const refused = await check(request, env);
  if (refused) return refused;
  const bot = Boolean(env.DISCORD_BOT_TOKEN);
  const [loader, commands] = await Promise.all([
    loaderInfo(env),
    bot ? commandState(env, siteUrl(env, request)).catch((cause) => { console.error("Discord commands:", cause.message); return null; }) : null,
  ]);
  return json({ bot, loader, commands });
}

/** Adds the commands to the server, or updates them. */
export async function onRequestPost({ request, env }) {
  const refused = await check(request, env);
  if (refused) return refused;
  if (!env.DISCORD_BOT_TOKEN) return error("Add the DISCORD_BOT_TOKEN secret in Cloudflare first.", 409);
  const site = siteUrl(env, request);
  try {
    if ((await commandState(env, site)).elsewhere) {
      return error("Another program already answers this bot’s commands. Clear “Interactions Endpoint URL” in the Discord Developer Portal first, if you don’t need it any more.", 409);
    }
    await connectCommands(env, site);
    return json({ ok: true, commands: await commandState(env, site) });
  } catch (cause) {
    console.error("Discord commands:", cause.message);
    if (cause.status === 401) return error("Discord refused the bot token. Check DISCORD_BOT_TOKEN in Cloudflare.", 502);
    if (cause.status === 403 || cause.status === 404) return error("The bot may not add commands to your server. Invite it again with the “applications.commands” permission.", 502);
    return error(cause.status === 400 ? "Discord could not reach the store to test the commands. Try again in a minute." : "Discord didn’t answer. Try again in a minute.", 502);
  }
}

/** ?name=ZvroLoader.exe with the file as the body. It replaces the one before. */
export async function onRequestPut({ request, env }) {
  const refused = await check(request, env);
  if (refused) return refused;
  if (!env.MEDIA) return error("File storage is not connected yet.", 503);
  const name = new URL(request.url).searchParams.get("name") || "";
  // Discord changes other characters in a file's name.
  if (!/^[\w.-]{1,80}\.(exe|zip)$/i.test(name)) return error("Choose an .exe or .zip file with a plain name, such as ZvroLoader.exe.");
  if (Number(request.headers.get("Content-Length")) > MAX_LOADER_BYTES) return error("That file is larger than 9 MB, which is more than Discord lets the bot send.", 413);
  const data = await request.arrayBuffer();
  if (!data.byteLength) return error("That file is empty.");
  if (data.byteLength > MAX_LOADER_BYTES) return error("That file is larger than 9 MB, which is more than Discord lets the bot send.", 413);
  await saveLoaderApp(env, name, data);
  return json({ ok: true, loader: await loaderInfo(env) });
}

export async function onRequestDelete({ request, env }) {
  const refused = await check(request, env);
  if (refused) return refused;
  await removeLoaderApp(env);
  return json({ ok: true, loader: null });
}
