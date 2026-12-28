import { fileSize } from "./file-size.js";

// The Loader and Discord bot panel on the Dev page. admin.js passes in its shared helpers.
const byId = (id) => document.getElementById(id);
const API = "/api/admin/discord";
const MAX_BYTES = 9 * 1024 * 1024; // The same limit as functions/_loader-app.js.

export function createDiscordPanel({ el, button, pill, shortDate, request, post, remove, notice, confirmAction }) {
  let state = null;

  function row(title, detail, badge, ...actions) {
    const item = el("article", "admin-row");
    const main = el("div", "admin-row-main");
    main.append(el("strong", "", title), el("small", "", detail));
    const buttons = el("div", "admin-row-actions");
    buttons.append(...actions);
    item.append(main, badge, buttons);
    return item;
  }

  async function act(control, working, run, done) {
    control.disabled = true;
    notice("discord", working);
    try { Object.assign(state, await run()); render(); notice("discord", done); } catch (error) { notice("discord", error.message, true); control.disabled = false; }
  }

  function commandsRow() {
    const { bot, commands } = state;
    if (!bot) return row("Commands", "Add the DISCORD_BOT_TOKEN secret in Cloudflare first.", pill("Off", "off"));
    const connect = button(commands?.connected ? "Update commands" : "Add to server", commands?.connected ? "secondary" : "", () =>
      act(connect, "Setting up the commands…", () => post(API, {}), "The commands are in your server. If you don’t see them, restart Discord."));
    if (!commands) return row("Commands", "Discord couldn’t be asked. Reload the page to try again.", pill("Not known", "warn"), connect);
    const who = commands.customerRole ? `staff, the ${commands.customerRole} role and anyone with a paid order` : "staff and anyone with a paid order. There is no role called Customer in your server";
    return row("Commands", `/genkey makes keys and /automod changes the blocked words, both for staff only. /getloader sends Zvro Loader to ${who}.`, commands.connected ? pill("On", "on") : pill("Off", "off"), connect);
  }

  function loaderRow() {
    const { loader } = state;
    const picker = el("input");
    Object.assign(picker, { type: "file", accept: ".exe,.zip", hidden: true });
    const choose = button(loader ? "Replace" : "Upload", loader ? "secondary" : "", () => picker.click(), `${loader ? "Replace" : "Upload"} Zvro Loader`);
    picker.addEventListener("change", () => {
      const [file] = picker.files;
      if (!file) return;
      if (file.size > MAX_BYTES) { notice("discord", `That file is ${fileSize(file.size)}. Discord lets the bot send up to 9 MB.`, true); return; }
      void act(choose, `Uploading ${file.name}…`, () => request(`${API}?${new URLSearchParams({ name: file.name })}`, { method: "PUT", body: file, headers: { "content-type": "application/octet-stream" } }), `${file.name} uploaded. Orders and /getloader use it from now on.`);
    });
    const actions = [choose, picker];
    if (loader) {
      const drop = button("Remove", "danger", async () => {
        if (await confirmAction("Remove Zvro Loader?", "Orders and /getloader can’t hand it out any more until you upload it again. Copies that customers have keep working.", "Remove")) await act(drop, "Removing…", () => remove(API, {}), "Zvro Loader removed.");
      }, "Remove Zvro Loader");
      actions.push(drop);
    }
    return row("Zvro Loader", loader ? `${loader.name}, ${fileSize(loader.size)}, uploaded ${shortDate(loader.updatedAt)}` : "Upload the .exe that customers get with their order and from /getloader.", loader ? pill("Ready", "on") : pill("Missing", "warn"), ...actions);
  }

  const render = () => byId("discord-list").replaceChildren(commandsRow(), loaderRow());

  /** Its own request, so a slow answer from Discord never holds up the rest of the page. */
  async function refresh() {
    try { state = await request(API); render(); } catch (error) { byId("discord-list").replaceChildren(); notice("discord", error.message, true); }
  }
  return { refresh };
}
