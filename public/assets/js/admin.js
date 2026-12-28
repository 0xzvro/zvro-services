import { createBalancePanel } from "./admin-balances.js";
import { createDiscordPanel } from "./admin-discord.js";
import { createHomeEditor } from "./admin-home.js";
import { createOrderPanels } from "./admin-orders.js";
import { compress, isHeavy, readPicture } from "./admin-pictures.js";
import { createShareCard } from "./admin-share.js";
import { createSiteEditor } from "./admin-site.js";
import { categoryArt, pictureUrl } from "./builtin-art.js";
import { LICENSES, withLicense } from "./licenses.js";
import { NOT_SET, STATUSES, statusIcon } from "./statuses.js";

const byId = (id) => document.getElementById(id);
const state = { categories: [], products: [], components: [], incidents: [] };
let statusDirty = false;
const el = (tag, cls, text) => { const item = document.createElement(tag); if (cls) item.className = cls; if (text !== undefined) item.textContent = text; return item; };
const money = (cents, currency) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: (currency || "usd").toUpperCase() }).format(Number(cents) / 100); } catch { return `$${(Number(cents) / 100).toFixed(2)}`; } };

async function request(url, options = {}) {
  const response = await fetch(url, { headers: { accept: "application/json", ...(options.body instanceof FormData ? {} : options.body ? { "content-type": "application/json" } : {}) }, ...options });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) { location.assign("/account"); throw new Error("Sign in again to continue."); }
  if (!response.ok) throw new Error(result.error || "That change could not be saved.");
  return result;
}
const post = (url, body) => request(url, { method: "POST", body: JSON.stringify(body) });
const remove = (url, body) => request(url, { method: "DELETE", body: JSON.stringify(body) });

const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_PSD_BYTES = 40 * 1024 * 1024;
const imageTypes = ["image/png", "image/jpeg", "image/webp"];
const isPsd = (file) => file.name.toLowerCase().endsWith(".psd");
const shortDate = (value) => {
  // D1's datetime('now') has no zone marker, but it is always UTC.
  const text = String(value || "");
  const date = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
};

function show(target, message, isError = false) {
  target.textContent = message;
  target.dataset.tone = isError ? "error" : "info";
}
function setMessage(form, message, isError = false) { show(form.querySelector(".admin-message"), message, isError); }
/** Panel-level result line. It stays visible after a form closes. */
function notice(kind, message, isError = false) { show(document.querySelector(`[data-notice="${kind}"]`), message, isError); }

function button(label, variant, onClick, accessibleName) {
  const item = el("button", `page-button small ${variant}`, label); item.type = "button";
  if (accessibleName) item.setAttribute("aria-label", accessibleName);
  item.addEventListener("click", onClick);
  return item;
}
function fillStatusOptions(select, current, describe = false) {
  // "Not set" is only where a service starts. Once a real status is chosen it can't be picked again.
  const choices = Object.entries(STATUSES); if (current === "unknown") choices.unshift(["unknown", NOT_SET]);
  select.replaceChildren(...choices.map(([value, { name, description }]) => { const option = el("option", "", describe ? `${name}: ${description}` : name); option.value = value; return option; }));
  select.value = current;
}
/** A status menu with the matching colored icon beside it. */
function statusPicker(label, current, onChange) {
  const box = el("span", "admin-status"); const select = el("select", "input"); select.setAttribute("aria-label", `Status for ${label}`);
  fillStatusOptions(select, current);
  box.append(statusIcon(current), select);
  select.addEventListener("change", () => { box.firstChild.replaceWith(statusIcon(select.value)); onChange(select); });
  return box;
}
function pill(label, tone) { const item = el("span", "admin-pill", label); item.dataset.tone = tone; return item; }
const categorySlug = (kind, item) => (kind === "category" ? item?.slug : state.categories.find((entry) => entry.id === item?.categoryId)?.slug);
/** Falls back like the store does when an upload is missing. */
function setPicture(image, url, slug) { image.onerror = () => { image.onerror = null; image.src = categoryArt(slug); }; image.src = pictureUrl(url, slug); }
function thumb(kind, item) {
  const box = el("span", "admin-thumb"); box.setAttribute("aria-hidden", "true");
  const image = el("img"); image.alt = ""; image.loading = "lazy"; setPicture(image, item.imageUrl, categorySlug(kind, item)); box.append(image);
  return box;
}
function empty(text) { return el("p", "admin-empty", text); }
function setCount(kind, value) { document.querySelectorAll(`[data-count="${kind}"]`).forEach((item) => { item.textContent = value; }); }

function confirmAction(title, detail, label = "Delete") {
  const dialog = byId("confirm-dialog");
  byId("confirm-title").textContent = title; byId("confirm-detail").textContent = detail; byId("confirm-accept").textContent = label;
  dialog.returnValue = ""; dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "accept"), { once: true }));
}
async function removeRecord(kind, label, detail, url, body) {
  if (!(await confirmAction(`Delete “${label}”?`, detail))) return;
  try { await remove(url, body); } catch (error) { notice(kind, error.message, true); return; }
  // An open editor for a deleted record would recreate it on save.
  const form = byId(`${kind}-form`);
  if (form.elements.id.value === body.id) { if (kind === "incident") editIncident(); else resetForm(form); }
  await refreshAfter(kind, `“${label}” deleted.`);
}

function newButton(kind) { return document.querySelector(`[data-new="${kind}"]`); }
function showArtwork(form, url, item = null) {
  const kind = form.dataset.kind; const images = form.querySelectorAll("[data-artwork]");
  if (images[0].src.startsWith("blob:")) URL.revokeObjectURL(images[0].src);
  for (const image of images) {
    // A new product has no picture yet. A category always has one, because the store gives it line art.
    image.hidden = kind === "product" && !url && !item;
    if (image.hidden) { image.onerror = null; image.removeAttribute("src"); } else setPicture(image, url, categorySlug(kind, item));
  }
}
function showCategoryText() { byId("category-preview-text").textContent = byId("category-form").elements.description.value.trim(); }
function resetForm(form) {
  form.reset(); form.elements.id.value = ""; form.hidden = true; setMessage(form, ""); showArtwork(form, "");
  newButton(form.dataset.kind).setAttribute("aria-expanded", "false");
}
/* License lengths: one price for each length that is sold */

const licenseInputs = Object.entries(LICENSES).map(([license, name]) => {
  const label = el("label", "field", name); const input = el("input", "input");
  Object.assign(input, { type: "number", min: "0.01", max: "999999.99", step: "0.01", inputMode: "decimal", placeholder: "Not sold" });
  input.dataset.license = license; input.addEventListener("input", syncPrices);
  label.append(input); byId("license-prices").append(label);
  return input;
});
/** The single price is only for products without lengths. */
function syncPrices() {
  const price = byId("product-form").elements.price;
  price.disabled = licenseInputs.some((input) => input.value);
  if (!price.disabled && !price.value) price.value = "0.00";
}
function readLicenses() {
  return licenseInputs.filter((input) => input.value).map((input) => ({ license: input.dataset.license, priceCents: Math.round(Number(input.value) * 100) }));
}

function openForm(kind, item = null) {
  if (kind === "product" && !state.categories.length) { notice("product", "Add a category first. Every product belongs to one.", true); return; }
  const form = byId(`${kind}-form`); form.reset(); form.hidden = false; setMessage(form, ""); notice(kind, "");
  form.elements.id.value = item?.id || "";
  form.querySelector("[data-form-title]").textContent = item ? `Edit ${item.title}` : `New ${kind}`;
  for (const key of ["title", "slug", "description"]) form.elements[key].value = item?.[key] || "";
  form.elements.sortOrder.value = item?.sortOrder ?? 0; form.elements.active.checked = item?.active ?? true;
  if (kind === "product") {
    form.elements.categoryId.value = item?.categoryId || state.categories[0].id;
    form.elements.price.value = item ? (Number(item.priceCents) / 100).toFixed(2) : "0.00";
    for (const input of licenseInputs) {
      const sold = item?.licenses.find((entry) => entry.license === input.dataset.license);
      input.value = sold ? (sold.priceCents / 100).toFixed(2) : "";
    }
    syncPrices();
    fillStatusOptions(form.elements.status, item?.status || "operational", true);
  }
  showArtwork(form, item?.imageUrl || "", item); showCategoryText();
  newButton(kind).setAttribute("aria-expanded", "true");
  form.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  form.elements.title.focus({ preventScroll: true });
}

/** Saves one change made in the product list. field is the control it was made with. */
async function saveProductChange(item, field, change, message) {
  field.disabled = true; notice("product", "Saving…");
  // The API replaces the whole product, so everything else goes back as it was.
  const { id, categoryId, slug, title, description, priceCents, currency, imageKey, sourceKey, active, sortOrder, status } = item;
  try {
    await post("/api/admin/catalog", { kind: "product", id, categoryId, slug, title, description, priceCents, currency, imageKey, sourceKey, active, sortOrder, status, ...change });
  } catch (error) { renderProducts(); notice("product", error.message, true); return; }
  // The next price may already be waiting in another row, so only take focus back if nothing else has it.
  const kind = field.tagName.toLowerCase();
  await refreshAfter("product", message);
  if (document.activeElement === document.body) byId("product-list").querySelector(`[data-product-id="${CSS.escape(id)}"] ${kind}`)?.focus();
}
function priceField(item) {
  // Several prices don't fit in the list, so those are changed in the form.
  if (item.licenses.length) return el("span", "admin-price-field", `${item.licenses.length > 1 ? "From " : ""}${money(item.priceCents, item.currency)}`);
  const box = el("label", "admin-price-field", "$"); const input = el("input", "input");
  Object.assign(input, { type: "number", min: "0", max: "999999.99", step: "0.01", inputMode: "decimal", required: true, value: (Number(item.priceCents) / 100).toFixed(2) });
  input.setAttribute("aria-label", `Price of ${item.title} in US dollars`);
  input.addEventListener("change", () => {
    if (!input.reportValidity()) return;
    const priceCents = Math.round(Number(input.value) * 100);
    if (priceCents === Number(item.priceCents)) return;
    void saveProductChange(item, input, { priceCents }, `“${item.title}” now costs ${money(priceCents, item.currency)}.`);
  });
  box.append(input);
  return box;
}
function catalogRow(kind, item, meta, detail) {
  const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
  main.append(el("strong", "", item.title), el("small", "", meta));
  const actions = el("div", "admin-row-actions");
  if (kind === "product") {
    row.classList.add("admin-row-product"); row.dataset.productId = item.id;
    actions.append(statusPicker(item.title, item.status, (select) => saveProductChange(item, select, { status: select.value }, `“${item.title}” is now ${STATUSES[select.value].name.toLowerCase()}.`)));
  }
  actions.append(
    button("Edit", "secondary", () => openForm(kind, item), `Edit ${item.title}`),
    button("Delete", "danger", () => removeRecord(kind, item.title, detail, "/api/admin/catalog", { kind, id: item.id }), `Delete ${item.title}`),
  );
  row.append(thumb(kind, item), main);
  if (kind === "product") row.append(priceField(item));
  row.append(pill(item.active ? "Visible" : "Hidden", item.active ? "on" : "off"), actions);
  return row;
}
function renderCategories() {
  const list = byId("category-list"); list.replaceChildren();
  const select = byId("product-form").elements.categoryId; const chosen = select.value; select.replaceChildren();
  for (const item of state.categories) {
    const option = el("option", "", item.title); option.value = item.id; select.append(option);
    list.append(catalogRow("category", item, `/${item.slug}`, "This removes the category from the store. Categories that still hold products can’t be deleted."));
  }
  if (state.categories.some((item) => item.id === chosen)) select.value = chosen;
  if (!state.categories.length) list.append(empty("No categories yet. Add one to start building the store."));
  setCount("category", state.categories.length);
}
function renderProducts() {
  const list = byId("product-list"); list.replaceChildren();
  for (const item of state.products) {
    const lengths = item.licenses.map((entry) => LICENSES[entry.license]).join(", ");
    const category = state.categories.find((entry) => entry.id === item.categoryId)?.title || "Unassigned";
    list.append(catalogRow("product", item, [category, `/${item.slug}`, lengths].filter(Boolean).join(" · "), "This removes the product from the store. To take it off sale for now, edit it and turn off “Show in store”."));
  }
  if (!state.products.length) list.append(empty("No products yet. Add one and it appears in its category."));
  setCount("product", state.products.length);
}
function markStatusDirty() { statusDirty = true; show(byId("status-message"), "Unsaved changes."); }
async function removeComponent(component) {
  const name = component.name || "this service";
  if (!(await confirmAction(`Delete “${name}”?`, "This removes the service from the public status page."))) return;
  try { await remove("/api/admin/status", { kind: "component", id: component.id }); } catch (error) { show(byId("status-message"), error.message, true); return; }
  // Other services can have unsaved changes, so only this one leaves the list.
  state.components = state.components.filter((item) => item !== component);
  renderComponents(); renderTodo(); show(byId("status-message"), `“${name}” deleted.${statusDirty ? " Your other changes are still unsaved." : ""}`);
}
function renderComponents() {
  const list = byId("component-list"); list.replaceChildren();
  state.components.forEach((component, index) => {
    const row = el("article", "admin-row admin-row-edit"); const label = component.name || "service";
    const field = (key, placeholder, max, name) => {
      const input = el("input", "input"); input.value = component[key] || ""; input.placeholder = placeholder; input.maxLength = max; input.setAttribute("aria-label", `${name} for ${label}`);
      input.addEventListener("input", () => { component[key] = input.value; markStatusDirty(); });
      return input;
    };
    const main = el("div", "admin-row-main"); main.append(field("name", "Service name", 100, "Service name"), field("message", "Status note", 300, "Status note"));
    const actions = el("div", "admin-row-actions");
    actions.append(statusPicker(label, component.state, (select) => { component.state = select.value; markStatusDirty(); }));
    if (!component.unsaved) actions.append(button("Delete", "danger", () => removeComponent(component), `Delete ${label}`));
    else actions.append(button("Discard", "secondary", () => { state.components.splice(index, 1); renderComponents(); }, `Discard ${label}`));
    row.append(main, actions); list.append(row);
  });
  if (!state.components.length) list.append(empty("No services yet. Add one to start tracking status."));
  setCount("status", state.components.length);
}
/** Fills the incident form with a posted one, or empties it for a new one. */
function editIncident(incident = null) {
  const form = byId("incident-form"); form.reset(); setMessage(form, "");
  form.elements.id.value = incident?.id || "";
  if (incident) { for (const key of ["title", "state", "message"]) form.elements[key].value = incident[key]; notice("incident", ""); }
  form.querySelector('[type="submit"]').textContent = incident ? "Save update" : "Post update";
  byId("incident-cancel").hidden = !incident;
  if (incident) form.elements.message.focus();
}
function renderIncidents() {
  const list = byId("incident-list"); list.replaceChildren();
  for (const incident of state.incidents) {
    const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
    main.append(el("strong", "", incident.title), el("small", "", shortDate(incident.created_at)));
    const actions = el("div", "admin-row-actions");
    actions.append(button("Update", "secondary", () => editIncident(incident), `Update ${incident.title}`));
    actions.append(button("Delete", "danger", () => removeRecord("incident", incident.title, "This removes the update from the public status page.", "/api/admin/status", { id: incident.id }), `Delete ${incident.title}`));
    row.append(main, pill(incident.state, incident.state === "resolved" ? "on" : "warn"), actions); list.append(row);
  }
  if (!state.incidents.length) list.append(empty("No incident updates."));
}
const balancePanel = createBalancePanel({ el, button, empty, money, request, post, show, notice, setCount, confirmAction });
const discordPanel = createDiscordPanel({ el, button, pill, shortDate, request, post, remove, notice, confirmAction });
const orderPanels = createOrderPanels({ balanceChanged: balancePanel.refresh, el, button, pill, empty, money, shortDate, request, post, remove, show, notice, setCount, confirmAction });

/* Overview: what stops the store from selling or delivering, most important first */

const goTo = (id) => () => {
  byId(id).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
};
const names = (items) => { const shown = items.slice(0, 3).map((item) => item.title).join(", "); return items.length > 3 ? `${shown} and ${items.length - 3} more` : shown; };
const count = (total, one, many = `${one}s`) => `${total} ${total === 1 ? one : many}`;

function todos() {
  const { setups, keygen, toDeliver, unmatched } = orderPanels.summary();
  const live = state.products.filter((item) => item.active);
  const setup = (item) => setups.find((entry) => entry.productId === item.id);
  const waiting = setups.reduce((sum, entry) => sum + entry.waiting, 0);
  const noPrice = live.filter((item) => !(Number(item.priceCents) > 0));
  // One entry for each license length, or one for a product without lengths.
  const noKeys = live.flatMap((item) => (setup(item)?.keySource === "list" ? setup(item).stock : [])
    .filter((entry) => entry.onSale && !entry.freeKeys).map((entry) => ({ title: withLicense(item.title, entry.license) })));
  const byHand = live.filter((item) => { const entry = setup(item); return entry && entry.keySource === "none" && !entry.downloadUrl && !entry.fileName; });
  const noText = live.filter((item) => !item.description);
  const notSet = state.components.filter((item) => item.state === "unknown" && !item.unsaved);
  const heavy = heavyPictures();
  const keygenStopped = setups.some((entry) => entry.keySource === "keygen") && (keygen.problem || (keygen.ready ? "" : "access"));
  return [
    keygenStopped && ["Keygen can’t make keys", `${keygenStopped === "limit" ? "Your plan is full. Delete keys you don’t need in Keygen, or upgrade." : "It refused the token, or the token is missing. Check KEYGEN_TOKEN in Cloudflare."} Its products show as out of stock until this is fixed.`, "See delivery", goTo("delivery")],
    toDeliver && [`${count(toDeliver, "paid order")} to deliver`, waiting ? "Some are waiting for keys. They are delivered as soon as there are keys for them." : "Paid for, and waiting for you.", "See orders", () => { orderPanels.showUndelivered(); goTo("orders")(); }],
    unmatched && [`${count(unmatched, "crypto payment")} matched no order`, "Usually someone sent a different amount than their order asked for.", "Look at them", goTo("orders")],
    noPrice.length && [`${count(noPrice.length, "product has", "products have")} no price`, `Nobody can buy ${noPrice.length === 1 ? "it" : "them"} yet: ${names(noPrice)}.`, "Set prices", () => {
      goTo("products")(); byId("product-list").querySelector(`[data-product-id="${CSS.escape(noPrice[0].id)}"] input`)?.focus({ preventScroll: true });
    }],
    noKeys.length && [`${count(noKeys.length, "product is", "products are")} out of keys`, `${noKeys.length === 1 ? "It shows" : "They show"} as out of stock: ${names(noKeys)}.`, "Add keys", goTo("delivery")],
    byHand.length && [`${count(byHand.length, "product has", "products have")} no key or download`, `You would have to deliver each order by hand: ${names(byHand)}.`, "Set up delivery", goTo("delivery")],
    noText.length && [`${count(noText.length, "product has", "products have")} no description`, `Customers can’t see what is included: ${names(noText)}.`, "Add one", () => openForm("product", noText[0])],
    notSet.length && [`${count(notSet.length, "service has", "services have")} no status`, "The status page can’t say that everything works until each one is set.", "Set status", goTo("service-status")],
    heavy.length && [`${count(heavy.length, "picture is", "pictures are")} slowing the store down`, "They can be saved in a smaller format that looks the same. The originals are kept.", "Make smaller", shrinkPictures],
  ].filter(Boolean);
}
function renderTodo() {
  const list = byId("todo-list"); const items = todos(); const { month } = orderPanels.summary();
  list.replaceChildren(...items.map(([title, detail, label, onClick]) => {
    const row = el("li", "admin-row"); const main = el("div", "admin-row-main"); main.append(el("strong", "", title), el("small", "", detail));
    const actions = el("div", "admin-row-actions"); actions.append(button(label, "secondary", onClick, `${label}: ${title}`));
    row.append(main, actions); return row;
  }));
  if (!items.length) list.append(el("li", "admin-empty", "Nothing needs you right now."));
  byId("month-sales").textContent = `${count(month.sales, "sale")}, ${money(month.cents, "usd")} in 30 days`;
  setCount("todo", items.length || "");
}

/* Pictures uploaded before the Dev page made them smaller by itself */

function heavyPictures() {
  return [...state.categories.map((item) => ({ kind: "category", item })), ...state.products.map((item) => ({ kind: "product", item }))].filter(({ item }) => isHeavy(item.imageKey));
}
async function shrinkPictures(event) {
  const trigger = event.currentTarget; trigger.disabled = true;
  const pictures = heavyPictures(); let saved = 0; let done = 0;
  try {
    for (const { kind, item } of pictures) {
      notice("overview", `Working on picture ${done + 1} of ${pictures.length}. Keep this page open.`);
      const before = await readPicture(item.imageUrl);
      const after = await compress(before);
      if (after === before) throw new Error("This browser can’t make pictures smaller. Try Chrome, Edge or Firefox.");
      const data = new FormData(); data.append("preview", after);
      const { imageKey, imageUrl } = await request("/api/admin/upload", { method: "POST", body: data });
      // The API replaces the whole record, so everything else goes back as it was.
      const { id, slug, title, description, active, sortOrder, categoryId, priceCents, currency, status, sourceKey } = item;
      const shared = { kind, id, slug, title, description, active, sortOrder, imageKey };
      await post("/api/admin/catalog", kind === "category" ? { ...shared, defaultImage: imageUrl } : { ...shared, categoryId, priceCents, currency, status, sourceKey });
      saved += before.size - after.size; done += 1;
    }
    await refreshAfter("overview", `${count(done, "picture")} saved, ${(saved / 1024 / 1024).toFixed(1)} MB smaller in total.`);
  } catch (error) {
    // The ones before it are saved, so show them as they are now.
    await refreshAfter("overview", ""); notice("overview", error.message, true);
  }
}

/** Matches the limits in functions/api/admin/upload.js so a bad file fails before it uploads. */
function checkFile(kind, file) {
  if (isPsd(file)) {
    if (kind !== "product") return "Use a PNG, JPG or WebP for a category image.";
    return file.size > MAX_PSD_BYTES ? "That PSD is larger than 40 MB." : "";
  }
  if (!imageTypes.includes(file.type)) return kind === "product" ? "Use a PNG, JPG, WebP or PSD file." : "Use a PNG, JPG or WebP file.";
  return file.size > MAX_IMAGE_BYTES ? "That image is larger than 16 MB." : "";
}
async function previewUpload(file) {
  let preview;
  if (!isPsd(file)) {
    preview = await compress(file);
  } else {
    const { readPsd } = await import("ag-psd");
    let psd;
    try { psd = readPsd(await file.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true }); } catch { throw new Error("This PSD could not be read. Export it as a PNG and upload that."); }
    const canvas = psd.canvas;
    if (!canvas) throw new Error("This PSD did not include a merged preview. Export a flattened copy and upload it as PNG.");
    preview = await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(new File([blob], file.name.replace(/\.psd$/i, ".webp"), { type: blob.type })) : reject(new Error("Could not create a web preview from this PSD.")), "image/webp", .9));
  }
  const data = new FormData(); data.append("preview", preview); data.append("source", file);
  return request("/api/admin/upload", { method: "POST", body: data });
}
const shareCard = createShareCard({ request, post, onChange: (card) => siteEditor.showShared({ card }) });
const homeEditor = createHomeEditor({ request, post, remove, show, confirmAction, checkFile, previewUpload, onSaved: (hero) => { siteEditor.showShared({ hero }); shareCard.setHero(hero); } });
const siteEditor = createSiteEditor({ request, post, show, onSaved: (site, card) => shareCard.setHeader(site.header, card) });
async function saveCatalogForm(kind, form) {
  const values = new FormData(form); const file = values.get("image"); let uploaded = {};
  if (file instanceof File && file.size) {
    const problem = checkFile(kind, file); if (problem) throw new Error(problem);
    uploaded = await previewUpload(file);
  }
  const id = values.get("id");
  const existing = (kind === "category" ? state.categories : state.products).find((item) => item.id === id);
  const body = { kind, id: id || undefined, title: values.get("title"), slug: values.get("slug"), description: values.get("description"), sortOrder: Number(values.get("sortOrder") || 0), active: values.has("active"), imageKey: uploaded.imageKey || existing?.imageKey || "", sourceKey: uploaded.sourceKey || existing?.sourceKey || "" };
  // The API overwrites default_image on every save, so send the current artwork back or it is erased.
  if (kind === "category") body.defaultImage = existing?.imageUrl || "";
  if (kind === "product") { body.categoryId = values.get("categoryId"); body.licenses = readLicenses(); body.priceCents = Math.round(Number(values.get("price")) * 100); body.currency = "usd"; body.status = values.get("status"); }
  await post("/api/admin/catalog", body);
  resetForm(form);
  await refreshAfter(kind, `“${body.title}” saved.`);
}

async function refresh() {
  const [catalog, status] = await Promise.all([request("/api/admin/catalog"), request("/api/admin/status"), orderPanels.refresh(), balancePanel.refresh()]);
  state.categories = catalog.categories; state.products = catalog.products; state.incidents = status.incidents;
  // Saving something else must not throw away service edits that are still being typed.
  if (!statusDirty) state.components = status.components;
  byId("admin-welcome").textContent = `Signed in as ${catalog.admin.username}. Product and status changes appear in the storefront.`;
  renderCategories(); renderProducts(); if (!statusDirty) renderComponents(); renderIncidents(); renderTodo();
}
/** The change is already saved here, so a failed reload must not read as a failed save. */
async function refreshAfter(kind, message) {
  try { await refresh(); notice(kind, message); } catch { notice(kind, `${message} The list could not reload, so refresh the page.`, true); }
}

document.querySelectorAll("[data-new]").forEach((item) => item.addEventListener("click", () => openForm(item.dataset.new)));
document.querySelectorAll("[data-cancel]").forEach((item) => item.addEventListener("click", () => { resetForm(byId(`${item.dataset.cancel}-form`)); newButton(item.dataset.cancel).focus(); }));
for (const kind of ["category", "product"]) {
  const form = byId(`${kind}-form`);
  form.addEventListener("submit", async (event) => {
    event.preventDefault(); const submit = form.querySelector('[type="submit"]'); submit.disabled = true; setMessage(form, "Saving…");
    try { await saveCatalogForm(kind, form); } catch (error) { setMessage(form, error.message, true); } finally { submit.disabled = false; }
  });
  form.elements.image.addEventListener("change", () => {
    const file = form.elements.image.files[0]; const problem = file ? checkFile(kind, file) : "";
    setMessage(form, problem, Boolean(problem));
    const item = (kind === "category" ? state.categories : state.products).find((entry) => entry.id === form.elements.id.value);
    // Browsers can't draw a PSD, so keep showing the saved artwork until it is converted.
    showArtwork(form, file && !problem && !isPsd(file) ? URL.createObjectURL(file) : item?.imageUrl || "", item);
  });
}
byId("category-form").elements.description.addEventListener("input", showCategoryText);
byId("add-component").addEventListener("click", () => {
  state.components.push({ id: crypto.randomUUID(), name: "", state: "unknown", message: "", unsaved: true });
  renderComponents(); markStatusDirty(); byId("component-list").querySelector(".admin-row:last-child input").focus();
});
byId("save-status").addEventListener("click", async () => {
  const save = byId("save-status"); const message = byId("status-message");
  if (state.components.some((item) => !item.name.trim())) { show(message, "Give every service a name before saving.", true); return; }
  save.disabled = true; show(message, "Saving…");
  // Edits made while the request is running set this again and stay marked as unsaved.
  statusDirty = false;
  try {
    const sent = [...state.components];
    await post("/api/admin/status", { components: sent.map(({ id, name, state: value, message: note }, index) => ({ id, name, state: value, message: note, sortOrder: index + 1 })) });
    sent.forEach((item) => { delete item.unsaved; });
    if (!statusDirty) { renderComponents(); show(message, "Service statuses saved."); }
    renderTodo();
  } catch (error) { statusDirty = true; show(message, error.message, true); } finally { save.disabled = false; }
});
byId("incident-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const form = event.currentTarget; const submit = form.querySelector('[type="submit"]'); const values = new FormData(form);
  submit.disabled = true; setMessage(form, "Posting…");
  try {
    await post("/api/admin/status", { incident: { id: values.get("id") || undefined, title: values.get("title"), message: values.get("message"), state: values.get("state") } });
    const edited = Boolean(values.get("id"));
    editIncident(); await refreshAfter("incident", edited ? "Update saved." : "Update posted.");
  } catch (error) { setMessage(form, error.message, true); } finally { submit.disabled = false; }
});
byId("incident-cancel").addEventListener("click", () => { editIncident(); byId("incident-form").elements.title.focus(); });
async function logout() { await fetch("/api/auth/logout", { method: "POST" }); location.assign("/"); }
byId("logout-button").addEventListener("click", logout);
void refresh().then(() => Promise.all([homeEditor.load(), siteEditor.load(), discordPanel.refresh()])).catch((error) => {
  // Without data the editors can't work, so leave only the reason on screen.
  byId("admin-welcome").textContent = error.message; document.querySelector(".admin-layout").hidden = true;
});
