import { bot, DiscordError } from "./_discord.js";

/*
 * The word filter is a rule of Discord's own AutoMod. Discord checks every message and blocks it before anyone
 * sees it, so no program has to read the chat. The rule is the only place the list is kept: the /automod panel
 * and Server Settings > AutoMod always show the same words.
 */
const RULE = "Zvro word filter";
const PRESET_RULE = "Zvro slur list";
const [KEYWORD, PRESET] = [1, 4];
const SLURS = 3; // Discord's own list, which it keeps up to date and doesn't show.
const NOTICE = "That word isn’t allowed in this server.";
const [MAX_WORDS, MAX_LENGTH, MAX_PATTERNS, MAX_PATTERN_LENGTH] = [1000, 60, 10, 260];
export const PAGE = 25; // The most a Discord menu can list.

/** What the filter starts with. Staff see and change it with /automod. A * matches any letters there. */
const STARTER = ["*nigger*", "faggot*", "fag", "fags", "chink", "chinks", "gook", "gooks", "spic", "spics", "kike", "kikes", "wetback*", "beaner*", "coon", "coons", "paki", "pakis", "raghead*", "towelhead*"];
// Harmless words that the starter list would catch. Editable in Server Settings > AutoMod.
const ALLOWED = ["snigger*"];

/* Spellings such as n1gg3r, or a letter typed many times or split by dots */

const LOOKALIKES = { a: "a@4", b: "b8", e: "e3", g: "g9q", i: "i1!l", l: "l1", o: "o0", s: "s5$", t: "t7" };

function pattern(word) {
  const letters = word.replace(/^\*|\*$/g, "");
  // Other letters, digits and spaces are left to the plain word, which always works.
  if (!/^[a-z]{3,}$/.test(letters)) return "";
  const body = [...letters].map((letter) => (LOOKALIKES[letter] ? `[${LOOKALIKES[letter]}]+` : `${letter}+`)).join("[._*-]*");
  return `${word.startsWith("*") ? "" : "\\b"}${body}${word.endsWith("*") ? "" : "\\b"}`;
}

/** As many words as fit in the ten patterns that Discord allows, first come first served. */
export function patterns(words) {
  const groups = [];
  for (const next of words.map(pattern).filter(Boolean)) {
    if (next.length + 6 > MAX_PATTERN_LENGTH) continue;
    const group = groups.find((items) => `(?i)(${[...items, next].join("|")})`.length <= MAX_PATTERN_LENGTH);
    if (group) group.push(next);
    else if (groups.length < MAX_PATTERNS) groups.push([next]);
  }
  return groups.map((items) => `(?i)(${items.join("|")})`);
}

/* The list */

const rulesPath = (env) => `/guilds/${encodeURIComponent(env.DISCORD_GUILD_ID)}/auto-moderation/rules`;

/** { on, words, slurList, exists }: the filter as it is in Discord right now. */
export async function readFilter(env) {
  const rules = await bot(env, "GET", rulesPath(env));
  const rule = rules.find((item) => item.trigger_type === KEYWORD && item.name === RULE);
  const preset = rules.find((item) => item.trigger_type === PRESET);
  return {
    rule, preset,
    exists: Boolean(rule),
    on: Boolean(rule?.enabled),
    words: rule ? rule.trigger_metadata.keyword_filter || [] : STARTER,
    slurList: Boolean(preset?.enabled && preset.trigger_metadata.presets?.includes(SLURS)),
  };
}

const settings = (env, name) => ({
  name,
  event_type: 1,
  actions: [{ type: 1, metadata: { custom_message: NOTICE } }],
  ...(env.ADMIN_ROLE_ID && { exempt_roles: [String(env.ADMIN_ROLE_ID)] }),
});

async function saveWords(env, { rule }, words, enabled) {
  const save = (regex) => {
    const body = { enabled, trigger_metadata: { keyword_filter: words, regex_patterns: regex, allow_list: rule ? rule.trigger_metadata.allow_list || [] : ALLOWED } };
    return rule ? bot(env, "PATCH", `${rulesPath(env)}/${rule.id}`, body) : bot(env, "POST", rulesPath(env), { ...settings(env, RULE), trigger_type: KEYWORD, ...body });
  };
  try { await save(patterns(words)); } catch (cause) {
    if (!(cause instanceof DiscordError) || cause.status !== 400) throw cause;
    // Without the patterns the words themselves are still blocked.
    console.error("AutoMod patterns:", cause.message);
    await save([]);
  }
}

/** Turns the filter on, with the starter list the first time, or off. The words are kept. */
export async function switchFilter(env, on) {
  const filter = await readFilter(env);
  await saveWords(env, filter, filter.words, on);
  if (on && !filter.exists && !filter.slurList) await switchSlurList(env, true);
}

/** Turns Discord's own slur list on or off, and leaves its other lists the way the server has them. */
export async function switchSlurList(env, on) {
  const { preset } = await readFilter(env);
  const others = preset?.enabled ? (preset.trigger_metadata.presets || []).filter((id) => id !== SLURS) : [];
  if (!preset) {
    if (on) await bot(env, "POST", rulesPath(env), { ...settings(env, PRESET_RULE), trigger_type: PRESET, trigger_metadata: { presets: [SLURS], allow_list: [] }, enabled: true });
    return;
  }
  const allowList = preset.trigger_metadata.allow_list || [];
  await bot(env, "PATCH", `${rulesPath(env)}/${preset.id}`, on || others.length
    ? { enabled: true, trigger_metadata: { presets: on ? [...others, SLURS] : others, allow_list: allowList } }
    : { enabled: false });
}

/** Adds words from what someone typed, separated by commas or lines. Returns what happened, to show them. */
export async function addWords(env, typed) {
  const filter = await readFilter(env);
  const given = [...new Set(String(typed || "").toLowerCase().split(/[,\n]/).map((word) => word.replace(/\s+/g, " ").trim()).filter(Boolean))];
  const refused = given.filter((word) => word.length > MAX_LENGTH || word.replace(/[*\s]/g, "").length < 2 || word.slice(1, -1).includes("*"));
  const added = given.filter((word) => !refused.includes(word) && !filter.words.includes(word));
  if (filter.words.length + added.length > MAX_WORDS) return `The list can hold ${MAX_WORDS} words. Nothing was added.`;
  if (added.length) await saveWords(env, filter, [...filter.words, ...added], filter.exists ? filter.on : true);
  return [
    added.length ? `Added ${added.length} ${added.length === 1 ? "word" : "words"}.` : "Nothing new to add.",
    refused.length ? `${refused.length} skipped: use 2 to ${MAX_LENGTH} letters, with * only at the start or end.` : "",
  ].filter(Boolean).join(" ");
}

export async function removeWords(env, chosen) {
  const filter = await readFilter(env);
  const left = filter.words.filter((word) => !chosen.includes(word));
  const count = filter.words.length - left.length;
  // Discord refuses a rule without any words, so the last one can only be switched off.
  if (!left.length) return "Keep at least one word, or turn the filter off instead.";
  if (count) await saveWords(env, filter, left, filter.on);
  return `Removed ${count} ${count === 1 ? "word" : "words"}.`;
}

/* The panel */

export const PREFIX = "automod:";
const [ROW, BUTTON, MENU, INPUT] = [1, 2, 3, 4];
const [BLUE, GRAY, GREEN, RED] = [1, 2, 3, 4];
const button = (label, id, style = GRAY, disabled = false) => ({ type: BUTTON, label, style, custom_id: PREFIX + id, disabled });

export function panel(filter, page = 0, notice = "") {
  const words = [...filter.words].sort((a, b) => a.replace("*", "").localeCompare(b.replace("*", "")));
  const pages = Math.max(1, Math.ceil(words.length / PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const shown = words.slice(at * PAGE, (at + 1) * PAGE);
  const embed = {
    title: "Auto-mod",
    color: filter.on ? 0x4ade80 : 0x8a8a8a,
    description: `${filter.exists ? "**Blocked words**" : "**Starter list.** Nothing is blocked until you turn it on."}\n\`\`\`\n${shown.join("\n").replaceAll("`", "'")}\n\`\`\`\n\`word\` blocks that word, \`word*\` anything starting with it, \`*word*\` anything containing it. Look-alike spellings are blocked too where they fit.`,
    fields: [
      { name: "Word filter", value: filter.on ? "On" : "Off", inline: true },
      { name: "Discord’s slur list", value: filter.slurList ? "On" : "Off", inline: true },
      { name: "Who", value: "Everyone except admins", inline: true },
    ],
    footer: { text: `${words.length} ${words.length === 1 ? "word" : "words"}${pages > 1 ? `, page ${at + 1} of ${pages}` : ""}` },
  };
  const rows = [];
  if (!filter.exists) rows.push([button("Turn on with this list", "on", GREEN)]);
  else {
    rows.push([{ type: MENU, custom_id: `${PREFIX}remove:${at}`, placeholder: "Pick words to remove", min_values: 1, max_values: shown.length, options: shown.map((word) => ({ label: word, value: word })) }]);
    rows.push([
      button("Add words", `add:${at}`, BLUE),
      filter.on ? button("Turn filter off", "off", RED) : button("Turn filter on", "on", GREEN),
      button(filter.slurList ? "Discord’s slur list: turn off" : "Discord’s slur list: turn on", filter.slurList ? "slurs-off" : "slurs-on"),
    ]);
    if (pages > 1) rows.push([button("Previous", `page:${at - 1}`, GRAY, at === 0), button("Next", `page:${at + 1}`, GRAY, at === pages - 1)]);
  }
  return { content: notice, embeds: [embed], components: rows.map((components) => ({ type: ROW, components })) };
}

/** The box that opens from "Add words". */
export const addForm = (page) => ({
  custom_id: `${PREFIX}added:${page}`,
  title: "Add blocked words",
  components: [{ type: ROW, components: [{ type: INPUT, custom_id: "words", label: "One on each line, or with commas between", style: 2, min_length: 2, max_length: 2000, required: true, placeholder: "word\nword*\n*word*" }] }],
});

/** Does what a button, menu or form asked for, and returns the panel to show after it. */
export async function runPanel(env, action, value, input) {
  let notice = "";
  try {
    if (action === "on" || action === "off") { await switchFilter(env, action === "on"); notice = `The word filter is ${action}.`; }
    if (action === "slurs-on" || action === "slurs-off") { await switchSlurList(env, action === "slurs-on"); notice = `Discord’s slur list is ${action.slice(6)}.`; }
    if (action === "remove") notice = await removeWords(env, input);
    if (action === "added") notice = await addWords(env, input);
    return panel(await readFilter(env), Number(value) || 0, notice);
  } catch (cause) {
    if (!(cause instanceof DiscordError)) throw cause;
    console.error("AutoMod:", cause.message);
    if (cause.status === 403) {
      return { content: "The bot needs the **Manage Server** permission for this. Open Server Settings > Roles, choose the bot’s role, turn on Manage Server, then use /automod again.", embeds: [], components: [] };
    }
    if (cause.status === 400) return { content: "Discord didn’t accept that change. A server can have six word rules, so check Server Settings > AutoMod. Use /automod to see the list as it is now.", embeds: [], components: [] };
    return { content: "Discord didn’t answer. Use /automod to try again.", embeds: [], components: [] };
  }
}
