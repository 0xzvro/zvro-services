// The parts of the storefront that the Dev page can edit: their original text, their limits, and the
// HTML they turn into. Used in three places, so they always agree: vite.config.js builds the pages
// from it, functions/_middleware.js puts the saved version into them, and admin-site.js previews it.
// Keep it free of browser and server APIs.

/** The word that stands for the Discord invite wherever an address is asked for. */
export const DISCORD_WORD = "discord";

export const BUILT_IN = {
  tab: {
    title: "Zvro Services: R6, Rust and HWID services",
    description: "Browse R6, Rust and HWID services from Zvro Services.",
    icon: null, // Pictures are { key, width, height }. null means the store's own.
    picture: null,
  },
  header: {
    name: "Zvro Services",
    logo: null,
    links: [{ label: "Store", href: "/#products" }, { label: "Status", href: "/status" }],
    signIn: "Sign in",
    discord: "https://discord.gg/VFGTdncfqm",
  },
  home: { categories: "Choose a category", products: "Products" },
  buying: {
    show: true,
    title: "How buying works",
    steps: [
      { title: "Add it to your cart", text: "Every product shows its price and its current status." },
      { title: "Sign in and pay", text: "Use Discord or your email, then pay with {payments}." },
      { title: "Get it on your account", text: "Keys and downloads appear under your orders once the payment is confirmed. They stay there." },
    ],
  },
  questions: {
    show: true,
    title: "Questions",
    intro: "Something else? [Ask on Discord](discord)",
    items: [
      { question: "How long does a payment take?", answer: "Bitcoin usually takes 10 to 60 minutes to confirm. Solana and Ethereum take about 5. You can close the payment page, because your order arrives on your account either way." },
      { question: "What if I send the wrong amount?", answer: "Don’t send a second payment. Message us on Discord with your order number, and we’ll find it. The exact amount is how the store recognizes your payment, so copy it from the payment page." },
      { question: "Do I need a Discord account?", answer: "No. You can sign in with your email instead. We send you a code, so there is no password to remember." },
      { question: "Where do I find my key again?", answer: "On [your account](/account), under Your orders. Sign in the same way you did when you bought it." },
      { question: "What do the statuses mean?", answer: "Operational is fully available. Updating means an update is on its way. Limited means some of it may not work. Maintenance is planned work, and Down is unavailable. A product with either of those two can’t be bought until it’s back. [See every status](/status)" },
    ],
  },
  footer: {
    about: "R6, Rust and HWID services.",
    columns: [
      { title: "Store", links: [{ label: "R6", href: "/categories/r6" }, { label: "Rust", href: "/categories/rust" }, { label: "HWID", href: "/categories/hwid" }] },
      { title: "Help", links: [{ label: "Service status", href: "/status" }, { label: "Discord", href: DISCORD_WORD }] },
    ],
    copyright: "© 2026 Zvro Services",
  },
  pages: {
    statusTab: "Service status", statusHeading: "Service status",
    accountTab: "Your account", accountHeading: "Your account",
    cartTab: "Your cart", cartHeading: "Your cart",
  },
};

/** The most letters in each kind of text, and the most entries in each list. */
export const LIMITS = {
  tabTitle: 80, description: 200, name: 24, label: 24, linkLabel: 40, address: 300, title: 60,
  stepTitle: 60, stepText: 300, question: 140, answer: 1200, intro: 200, about: 200, copyright: 100,
  headerLinks: 4, steps: 6, questions: 20, columns: 4, columnLinks: 10,
};

/** Every part, with the original wherever nothing is saved. */
export const fullSite = (saved) => Object.fromEntries(Object.entries(BUILT_IN).map(([part, original]) => [part, { ...original, ...saved?.[part] }]));

/** Only the parts that are not the original, or null when all of them are. Expects the output of cleanSite(). */
export function changedParts(site) {
  const changed = Object.entries(site).filter(([part, value]) => JSON.stringify(value) !== JSON.stringify(BUILT_IN[part]));
  return changed.length ? Object.fromEntries(changed) : null;
}

export const pictureAddress = (picture) => `/api/media/${encodeURIComponent(picture.key)}`;

/* Checking what was typed */

const ADDRESS = /^(https:\/\/[^\s/]\S*|\/(?![/\\])\S*|#\S*|mailto:\S+)$/i;
const LINK = /\[([^\]\n]+)\]\(([^()\s]*)\)/g;
const isAddress = (value) => value === DISCORD_WORD || ADDRESS.test(value);

/** What the Dev page sent, in exactly the shape of BUILT_IN. Throws an error with .part when something has to be fixed first. */
export function cleanSite(input) {
  let part = "";
  const stop = (message) => { throw Object.assign(new Error(message), { part }); };
  const line = (value, max, name = "") => {
    const result = String(value ?? "").replace(/\s+/g, " ").trim();
    if (name && !result) stop(`${name} can’t be empty.`);
    if (result.length > max) stop(`“${result.slice(0, 30)}…” is too long. Use up to ${max} characters.`);
    return result;
  };
  const address = (value, label) => {
    const typed = line(value, LIMITS.address);
    const result = typed.toLowerCase() === DISCORD_WORD ? DISCORD_WORD : typed;
    if (!isAddress(result)) stop(`The link “${label}” needs an address that starts with https:// or /, or the word discord.`);
    return result;
  };
  const rich = (value, max, name = "") => {
    const result = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (name && !result) stop(`${name} can’t be empty.`);
    if (result.length > max) stop(`“${result.slice(0, 30)}…” is too long. Use up to ${max} characters.`);
    for (const [, label, href] of result.matchAll(LINK)) address(href, label);
    return result;
  };
  const list = (value, max, name, clean) => {
    const items = Array.isArray(value) ? value : [];
    if (items.length > max) stop(`There can be up to ${max} ${name}.`);
    return items.map((item) => clean(item || {}));
  };
  const picture = (value) => {
    if (!value) return null;
    const size = (number) => (Number.isInteger(number) && number > 0 && number <= 20000 ? number : stop("Upload the picture again."));
    if (!/^image-[a-f0-9-]+\.(webp|png|jpg)$/.test(value.key)) stop("Upload the picture again.");
    return { key: value.key, width: size(value.width), height: size(value.height) };
  };
  const links = (value, max) => list(value, max, "links", (item) => {
    const label = line(item.label, LIMITS.linkLabel, "The text of a link");
    return { label, href: address(item.href, label) };
  });

  const parts = {
    tab: (tab) => ({
      title: line(tab.title, LIMITS.tabTitle, "The tab title"), description: line(tab.description, LIMITS.description, "The description"),
      icon: picture(tab.icon), picture: picture(tab.picture),
    }),
    header: (header) => {
      const discord = line(header.discord, LIMITS.address);
      if (!/^https:\/\/[^\s/]\S*$/i.test(discord)) stop("The Discord invite needs an address that starts with https://");
      return {
        name: line(header.name, LIMITS.name, "The store name"), logo: picture(header.logo),
        links: links(header.links, LIMITS.headerLinks), signIn: line(header.signIn, LIMITS.label, "The sign-in button"), discord,
      };
    },
    home: (home) => ({ categories: line(home.categories, LIMITS.title, "The categories heading"), products: line(home.products, LIMITS.title, "The products heading") }),
    buying: (buying) => ({
      show: buying.show !== false, title: line(buying.title, LIMITS.title, "The heading"),
      steps: list(buying.steps, LIMITS.steps, "steps", (step) => ({ title: line(step.title, LIMITS.stepTitle, "The title of a step"), text: rich(step.text, LIMITS.stepText) })),
    }),
    questions: (questions) => ({
      show: questions.show !== false, title: line(questions.title, LIMITS.title, "The heading"), intro: rich(questions.intro, LIMITS.intro),
      items: list(questions.items, LIMITS.questions, "questions", (item) => ({ question: line(item.question, LIMITS.question, "A question"), answer: rich(item.answer, LIMITS.answer, "An answer") })),
    }),
    footer: (footer) => ({
      about: rich(footer.about, LIMITS.about),
      columns: list(footer.columns, LIMITS.columns, "columns", (column) => ({ title: line(column.title, LIMITS.linkLabel, "The title of a column"), links: links(column.links, LIMITS.columnLinks) })),
      copyright: line(footer.copyright, LIMITS.copyright),
    }),
    pages: (pages) => Object.fromEntries(Object.keys(BUILT_IN.pages).map((key) => [key, line(pages[key], LIMITS.title, "Page titles")])),
  };
  return Object.fromEntries(Object.entries(parts).map(([name, clean]) => { part = name; return [name, clean(input?.[name] || {})]; }));
}

/* HTML. Everything typed goes through escapeHtml(), so it can never become markup of its own. */

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (mark) => `&#${mark.charCodeAt(0)};`);

function link(site, label, address, attributes = "") {
  const href = address === DISCORD_WORD ? site.header.discord : address;
  const outside = /^https:/i.test(href);
  return `<a${attributes} href="${escapeHtml(href)}"${outside ? ' target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(label)}${outside ? '<span class="sr-only"> (opens in a new tab)</span>' : ""}</a>`;
}

/** Text that may hold [words](address) links, line breaks, and {payments} for the ways to pay that are on. */
export function richHtml(site, text) {
  const plain = (value) => escapeHtml(value).replace(/\n/g, "<br>").replaceAll("{payments}", "<span data-payments>crypto</span>");
  let html = ""; let end = 0;
  for (const match of text.matchAll(LINK)) {
    const [all, label, address] = match;
    html += plain(text.slice(end, match.index)) + (isAddress(address) ? link(site, label, address, ' class="text-link"') : plain(all));
    end = match.index + all.length;
  }
  return html + plain(text.slice(end));
}

/** Marks the link to the page itself, and the store link on every page inside the store. */
function currentLink(href, path) {
  const target = href.replace(/[?#].*$/, "");
  if (target === path) return ' aria-current="page"';
  return target === "/" && /^\/(category|categories|product)(\/|$)/.test(path) ? ' aria-current="true"' : "";
}

export const headerLinksHtml = (site, path) => site.header.links.map(({ label, href }) => link(site, label, href, ` class="nav-link"${currentLink(href, path)}`)).join("");

export const footerColumnsHtml = (site) => site.footer.columns.map(({ title, links }) =>
  `<nav aria-label="${escapeHtml(title)}"><h2>${escapeHtml(title)}</h2><ul>${links.map(({ label, href }) => `<li>${link(site, label, href)}</li>`).join("")}</ul></nav>`).join("");

export const stepsHtml = (site) => site.buying.steps.map(({ title, text }) => `<li><h3>${escapeHtml(title)}</h3>${text ? `<p>${richHtml(site, text)}</p>` : ""}</li>`).join("");

export const questionsHtml = (site) => site.questions.items.map(({ question, answer }) => `<details><summary>${escapeHtml(question)}</summary><p>${richHtml(site, answer)}</p></details>`).join("");
