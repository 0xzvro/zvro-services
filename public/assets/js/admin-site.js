import { BUILT_IN, LIMITS, cleanSite, footerColumnsHtml, headerLinksHtml, pictureAddress, questionsHtml, richHtml, stepsHtml } from "./site-content.js";

// Editor for the words, links and small pictures around the whole storefront. Every part shows how it
// looks above its fields. The top of the home page has its own editor, admin-home.js.

const MAX_FILE_BYTES = 16 * 1024 * 1024;
const FILE_TYPES = ["image/png", "image/jpeg", "image/webp"];

const line = (key, label, max, hint) => ({ kind: "line", key, label, max, hint });
const block = (key, label, max, hint) => ({ kind: "block", key, label, max, hint });
const picture = (key, label, shape, hint) => ({ kind: "picture", key, label, shape, hint });
const list = (key, label, one, max, blank, fields) => ({ kind: "list", key, label, one, max, blank, fields });
const show = { kind: "check", key: "show", label: "Show this on the home page" };

const LINK_FIELDS = [line("label", "Text", LIMITS.linkLabel), line("href", "Address", LIMITS.address)];
const linkList = (max) => list("links", "Links", "Link", max, { label: "", href: "" }, LINK_FIELDS);
const ADDRESS_HINT = "An address starts with https://, or with / for a page of this store, like /status. Write discord to use your Discord invite.";
const LINK_HINT = "To make a link, write [words](address), like [your account](/account). Write discord as the address for your invite.";

// The parts, in the order a visitor meets them. Keys match BUILT_IN in site-content.js.
const PARTS = [
  { part: "tab", title: "Browser tab and shared links", note: "The tab name and icon, and the card people see when your store is shared.", preview: previewTab, fields: [
    line("title", "Tab title", LIMITS.tabTitle, "Browsers cut off long titles, so put the important words first."),
    block("description", "Description", LIMITS.description, "Shown on Google and under shared links."),
    picture("icon", "Tab icon", { width: 192, height: 192, fit: "contain", type: "image/png" }, "PNG, JPG or WebP. Square pictures work best."),
    picture("picture", "Picture for shared links", { width: 1200, height: 630, fit: "cover", type: "image/jpeg" }, "Cropped to 1200 × 630. Products and categories with their own picture keep it."),
  ] },
  { part: "header", title: "Header", note: "Store name, logo, links and Discord invite, on every page.", hint: ADDRESS_HINT, preview: previewHeader, fields: [
    line("name", "Store name", LIMITS.name, "Also used in the footer, tab titles, emails and Discord messages."),
    line("signIn", "Sign-in button", LIMITS.label, "Changes to “My account” once someone is signed in."),
    line("discord", "Discord invite", LIMITS.address, "Every Discord button and link in the store opens this."),
    picture("logo", "Logo", { width: 480, height: 120, fit: "inside", type: "image/png" }, "A PNG with a clear background looks best. Also used in the footer."),
    linkList(LIMITS.headerLinks),
  ] },
  { part: "home", title: "Home page headings", note: "The headings above your categories and products.", preview: previewHome, fields: [
    line("categories", "Above the categories", LIMITS.title), line("products", "Above the products", LIMITS.title),
  ] },
  { part: "buying", title: "How buying works", note: "The numbered steps on the home page.", hint: `${LINK_HINT} Write {payments} where the ways to pay should appear.`, preview: previewBuying, fields: [
    show, line("title", "Heading", LIMITS.title),
    list("steps", "Steps", "Step", LIMITS.steps, { title: "", text: "" }, [line("title", "Title", LIMITS.stepTitle), block("text", "Text", LIMITS.stepText)]),
  ] },
  { part: "questions", title: "Questions", note: "Questions and answers at the bottom of the home page.", hint: LINK_HINT, preview: previewQuestions, fields: [
    show, line("title", "Heading", LIMITS.title), block("intro", "Text under the heading", LIMITS.intro),
    list("items", "Questions", "Question", LIMITS.questions, { question: "", answer: "" }, [line("question", "Question", LIMITS.question), block("answer", "Answer", LIMITS.answer)]),
  ] },
  { part: "footer", title: "Footer", note: "The text and links at the bottom of every page.", hint: ADDRESS_HINT, preview: previewFooter, fields: [
    block("about", "Text under the logo", LIMITS.about), line("copyright", "Copyright line", LIMITS.copyright),
    list("columns", "Columns", "Column", LIMITS.columns, { title: "", links: [] }, [line("title", "Column title", LIMITS.linkLabel), linkList(LIMITS.columnLinks)]),
  ] },
  { part: "pages", title: "Other pages", note: "Names of the status, account and cart pages.", fields: [["status", "Status"], ["account", "Account"], ["cart", "Cart"]].flatMap(([key, name]) => [
    line(`${key}Tab`, `${name} page: tab title`, LIMITS.title), line(`${key}Heading`, `${name} page: heading`, LIMITS.title),
  ]) },
];

const el = (tag, className, ...children) => { const node = document.createElement(tag); if (className) node.className = className; node.append(...children); return node; };
const html = (tag, className, content) => { const node = el(tag, className); node.innerHTML = content; return node; };
const image = (className, src) => Object.assign(el("img", className), { src, alt: "" });
const copy = (value) => JSON.parse(JSON.stringify(value));

/* Previews. The HTML comes from site-content.js, which escapes everything that was typed. */

const builtInPictures = {
  icon: new URL("../img/zv-logo.png", import.meta.url).href,
  logo: new URL("../img/zv-mark.svg", import.meta.url).href,
  picture: new URL("../img/social.png", import.meta.url).href,
};
const pictureUrl = (key, value) => (value ? pictureAddress(value) : builtInPictures[key]);

function previewTab({ tab }) {
  return [
    el("div", "site-tab", image("", pictureUrl("icon", tab.icon)), el("span", "", tab.title), el("i", "", "×")),
    el("div", "site-card", el("div", "", el("strong", "", tab.title), el("p", "", tab.description)), image("", pictureUrl("picture", tab.picture))),
  ];
}
/** This page's own header or footer, with the text that is being edited. */
function shell(selector, site) {
  const node = document.querySelector(`body > ${selector}`).cloneNode(true);
  node.querySelectorAll("[id]").forEach((item) => item.removeAttribute("id"));
  node.querySelector(".brand span").textContent = site.header.name;
  const logo = node.querySelector(".brand img");
  logo.src = pictureUrl("logo", site.header.logo); logo.removeAttribute("width"); logo.removeAttribute("height");
  return node;
}
function previewHeader(site) {
  const header = shell(".site-header", site);
  header.querySelector(".site-nav-links").innerHTML = headerLinksHtml(site, "/");
  header.querySelector(".nav-auth").textContent = site.header.signIn;
  return [header];
}
function previewFooter(site) {
  const footer = shell(".site-footer", site); const about = footer.querySelector(".site-footer-about");
  footer.querySelectorAll(".site-footer-main > nav, .site-footer-about p").forEach((item) => item.remove());
  if (site.footer.about) about.append(html("p", "", richHtml(site, site.footer.about)));
  about.insertAdjacentHTML("afterend", footerColumnsHtml(site));
  footer.querySelector(".copyright")?.remove();
  if (site.footer.copyright) footer.firstElementChild.append(el("p", "copyright", site.footer.copyright));
  return [footer];
}
function previewHome({ home }) { return [el("h2", "", home.categories), el("h2", "", home.products)]; }
const hiddenNote = (what) => [el("p", "admin-hint", `Hidden. Visitors don’t see ${what}.`)];
function previewBuying(site) {
  const { show: visible, title, steps } = site.buying;
  if (!visible || !steps.length) return hiddenNote("the steps");
  return [el("div", "section-head", el("h2", "", title)), html("ol", "buy-steps", stepsHtml(site))];
}
function previewQuestions(site) {
  const { show: visible, title, intro, items } = site.questions;
  if (!visible || !items.length) return hiddenNote("the questions");
  const answers = html("div", "question-list", questionsHtml(site));
  answers.querySelectorAll("details").forEach((item) => { item.open = true; });
  return [el("div", "questions", el("div", "questions-intro", el("h2", "", title), ...(intro ? [html("p", "", richHtml(site, intro))] : [])), answers)];
}

/** Draws the picture at the size the store uses it, so a large file never slows down every page. */
async function fitPicture(file, { width, height, fit, type }) {
  const source = await createImageBitmap(file).catch(() => { throw new Error("That picture could not be read. Save it as a PNG and try again."); });
  const ratios = [width / source.width, height / source.height];
  const scale = fit === "cover" ? Math.max(...ratios) : Math.min(...ratios, fit === "inside" ? 1 : Infinity);
  const drawn = [Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale))];
  const canvas = el("canvas"); [canvas.width, canvas.height] = fit === "inside" ? drawn : [width, height];
  const context = canvas.getContext("2d"); context.imageSmoothingQuality = "high";
  if (type === "image/jpeg") { context.fillStyle = "#0a0a0a"; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(source, (canvas.width - drawn[0]) / 2, (canvas.height - drawn[1]) / 2, ...drawn);
  source.close();
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, type, .88); });
  return { file: new File([blob], type === "image/png" ? "picture.png" : "picture.jpg", { type }), width: canvas.width, height: canvas.height };
}

export function createSiteEditor({ request, post, show: showMessage }) {
  const byId = (id) => document.getElementById(id);
  const editor = byId("site-editor"); const message = byId("site-message"); const save = byId("site-save"); const undo = byId("site-undo");
  const groups = new Map(); // part → { box, draw(), preview() }
  let saved = null; let draft = null; let busy = false; let fieldCount = 0;

  const isDirty = () => Boolean(draft) && JSON.stringify(draft) !== JSON.stringify(saved);
  const same = (part, other) => JSON.stringify(draft[part]) === JSON.stringify(other[part]);
  function update() {
    save.disabled = busy || !isDirty(); undo.disabled = busy || !isDirty(); editor.inert = busy;
    for (const [part, group] of groups) { group.mark.textContent = same(part, saved) ? "" : "Unsaved"; group.reset.disabled = same(part, BUILT_IN); }
  }
  function changed(part) {
    // The header's name, logo and invite show in the footer too.
    for (const name of part === "header" ? ["header", "footer", "questions"] : [part]) groups.get(name).preview();
    update(); showMessage(message, isDirty() ? "Unsaved changes." : "");
  }

  /* Fields. Each one writes straight into its place in the draft. */

  function textField(field, target, part) {
    const input = el(field.kind === "block" ? "textarea" : "input", "input");
    input.maxLength = field.max; input.value = target[field.key]; input.dataset.key = field.key;
    if (field.key === "href" || field.key === "discord") { input.autocapitalize = "none"; input.spellcheck = false; }
    input.addEventListener("input", () => { target[field.key] = input.value; changed(part); });
    const box = el("div", `field${field.kind === "block" ? " full" : ""}`, el("label", "", field.label), input);
    input.id = `site-field-${fieldCount += 1}`; box.firstChild.htmlFor = input.id;
    if (field.hint) { const hint = el("p", "admin-hint", field.hint); hint.id = `${input.id}-hint`; input.setAttribute("aria-describedby", hint.id); box.append(hint); }
    return box;
  }
  function checkField(field, target, part) {
    const input = Object.assign(el("input"), { type: "checkbox", checked: target[field.key] });
    input.addEventListener("change", () => { target[field.key] = input.checked; changed(part); });
    return el("label", "admin-check full", input, el("span", "", field.label));
  }
  function pictureField(field, target, part) {
    const input = Object.assign(el("input", "input"), { type: "file", accept: FILE_TYPES.join(",") });
    const thumb = image(`site-picture is-${field.key}`, "");
    const original = el("button", "page-button small secondary", "Use the original"); original.type = "button";
    const refresh = () => { thumb.src = pictureUrl(field.key, target[field.key]); original.hidden = !target[field.key]; };
    original.addEventListener("click", () => { target[field.key] = null; input.value = ""; refresh(); changed(part); input.focus(); });
    input.addEventListener("change", async () => {
      const chosen = input.files[0]; if (!chosen) return;
      if (!FILE_TYPES.includes(chosen.type)) { input.value = ""; showMessage(message, "Use a PNG, JPG or WebP file.", true); return; }
      if (chosen.size > MAX_FILE_BYTES) { input.value = ""; showMessage(message, "That image is larger than 16 MB.", true); return; }
      busy = true; update(); showMessage(message, "Uploading the picture…");
      try {
        const { file, width, height } = await fitPicture(chosen, field.shape);
        const data = new FormData(); data.append("preview", file);
        const { imageKey } = await request("/api/admin/upload", { method: "POST", body: data });
        target[field.key] = { key: imageKey, width, height };
        busy = false; refresh(); changed(part);
      } catch (error) { input.value = ""; showMessage(message, error.message, true); } finally { busy = false; update(); }
    });
    refresh();
    return el("div", "full site-picture-field", thumb, el("div", "", el("label", "field", field.label, input), el("p", "admin-hint", field.hint), original));
  }
  function listField(field, target, part) {
    const box = el("fieldset", "full site-list", el("legend", "", field.label));
    const rows = el("div", "site-rows"); const add = el("button", "page-button small secondary", `Add ${field.one.toLowerCase()}`); add.type = "button";
    const items = target[field.key];
    function draw(focus) {
      rows.replaceChildren(...items.map((item, index) => {
        const name = `${field.one} ${index + 1}`;
        const act = (action, label, disabled, run) => {
          const button = el("button", "page-button small secondary", label); button.type = "button"; button.disabled = disabled; button.dataset.action = action;
          button.setAttribute("aria-label", `${label}: ${name}`); button.addEventListener("click", run);
          return button;
        };
        const move = (step) => () => { items.splice(index + step, 0, ...items.splice(index, 1)); draw({ index: index + step, action: step < 0 ? "up" : "down" }); changed(part); };
        const row = el("div", "site-row", el("div", "site-row-head", el("strong", "", name),
          act("up", "Up", index === 0, move(-1)), act("down", "Down", index === items.length - 1, move(1)),
          act("remove", "Remove", false, () => { items.splice(index, 1); draw({ index: Math.min(index, items.length - 1), action: "remove" }); changed(part); })),
        el("div", "site-fields", ...drawFields(field.fields, item, part)));
        row.setAttribute("role", "group"); row.setAttribute("aria-label", name);
        return row;
      }));
      add.disabled = items.length >= field.max;
      if (!focus) return;
      // Keeps the keyboard where it was after a row moves or goes away.
      const row = rows.children[focus.index];
      const target = focus.action === "new" ? row?.querySelector(".input") : row?.querySelector(`:scope > .site-row-head [data-action="${focus.action}"]:enabled`) || row?.querySelector(".site-row-head button:enabled");
      (target || add).focus();
    }
    add.addEventListener("click", () => { items.push(copy(field.blank)); draw({ index: items.length - 1, action: "new" }); changed(part); });
    draw(); box.append(rows, add);
    return box;
  }
  const KINDS = { line: textField, block: textField, check: checkField, picture: pictureField, list: listField };
  function drawFields(fields, target, part) { return fields.map((field) => KINDS[field.kind](field, target, part)); }

  function createGroup({ part, title, note, hint, preview, fields }) {
    const mark = el("span", "site-mark"); const stage = el("div", "site-preview"); const body = el("div", "site-fields");
    const reset = el("button", "page-button small secondary", "Go back to original"); reset.type = "button"; reset.setAttribute("aria-label", `Go back to original: ${title}`);
    // Shown for looks only: the fields below hold the same text for keyboards and screen readers.
    stage.inert = true;
    const box = el("details", "site-group", el("summary", "", el("span", "", el("strong", "", title), el("small", "", note)), mark),
      el("div", "site-group-body", ...(preview ? [stage] : []), ...(hint ? [el("p", "admin-hint", hint)] : []), body, reset));
    const group = { box, mark, reset, preview: () => { if (preview) stage.replaceChildren(...preview(draft)); }, draw: () => { body.replaceChildren(...drawFields(fields, draft[part], part)); group.preview(); } };
    reset.addEventListener("click", () => { draft[part] = copy(BUILT_IN[part]); group.draw(); changed(part); box.querySelector("summary").focus(); });
    groups.set(part, group);
    return box;
  }
  function render() { draft = copy(saved); for (const group of groups.values()) group.draw(); update(); }

  undo.addEventListener("click", () => { render(); showMessage(message, "Changes undone."); });
  save.addEventListener("click", async () => {
    let site;
    // The server checks the same rules. Checking here first can open the part that needs fixing.
    try { site = cleanSite(draft); } catch (error) {
      const { box } = groups.get(error.part); box.open = true; box.scrollIntoView({ block: "start" });
      showMessage(message, `${PARTS.find((item) => item.part === error.part).title}: ${error.message}`, true); return;
    }
    busy = true; update(); showMessage(message, "Saving…");
    try { saved = (await post("/api/admin/site", { site })).site; render(); showMessage(message, "Saved. Your storefront now shows this."); } catch (error) { showMessage(message, error.message, true); } finally { busy = false; update(); }
  });
  addEventListener("beforeunload", (event) => { if (isDirty()) event.preventDefault(); });

  // Loads on its own, so a problem here never takes the rest of the Dev page down.
  async function load() {
    try {
      saved = (await request("/api/admin/site")).site;
      editor.replaceChildren(...PARTS.map(createGroup)); render();
    } catch (error) { showMessage(message, error.message, true); }
  }
  return { load };
}
