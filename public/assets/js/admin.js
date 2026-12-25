import { createHomeEditor } from "./admin-home.js";
import { createOrderPanels } from "./admin-orders.js";
import { categoryArt, pictureUrl } from "./builtin-art.js";
import { NOT_SET, STATUSES, statusIcon } from "./statuses.js";

const byId = (id) => document.getElementById(id);
const state = { categories: [], products: [], components: [], incidents: [] };
let statusDirty = false;
const el = (tag, cls, text) => { const item = document.createElement(tag); if (cls) item.className = cls; if (text !== undefined) item.textContent = text; return item; };
const money = (cents, currency) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: (currency || "usd").toUpperCase() }).format(Number(cents) / 100); } catch { return `$${(Number(cents) / 100).toFixed(2)}`; } };

async function request(url, options = {}) {
  const response = await fetch(url, { headers: { accept: "application/json", ...(options.body instanceof FormData ? {} : options.body ? { "content-type": "application/json" } : {}) }, ...options });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) { location.assign("/api/auth/discord/start"); throw new Error("Sign in again to continue."); }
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
  if (form.elements.id && form.elements.id.value === body.id) resetForm(form);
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
    fillStatusOptions(form.elements.status, item?.status || "operational", true);
  }
  showArtwork(form, item?.imageUrl || "", item); showCategoryText();
  newButton(kind).setAttribute("aria-expanded", "true");
  form.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  form.elements.title.focus({ preventScroll: true });
}

async function saveProductStatus(item, select) {
  select.disabled = true; notice("product", "Saving…");
  // The API replaces the whole product, so everything else goes back as it was.
  const { id, categoryId, slug, title, description, priceCents, currency, imageKey, sourceKey, active, sortOrder } = item;
  try {
    await post("/api/admin/catalog", { kind: "product", id, categoryId, slug, title, description, priceCents, currency, imageKey, sourceKey, active, sortOrder, status: select.value });
  } catch (error) { renderProducts(); notice("product", error.message, true); return; }
  await refreshAfter("product", `“${title}” is now ${STATUSES[select.value].name.toLowerCase()}.`);
  byId("product-list").querySelector(`[data-product-id="${CSS.escape(id)}"] select`)?.focus();
}
function catalogRow(kind, item, meta, detail) {
  const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
  main.append(el("strong", "", item.title), el("small", "", meta));
  const actions = el("div", "admin-row-actions");
  if (kind === "product") {
    row.classList.add("admin-row-product"); row.dataset.productId = item.id;
    actions.append(statusPicker(item.title, item.status, (select) => saveProductStatus(item, select)));
  }
  actions.append(
    button("Edit", "secondary", () => openForm(kind, item), `Edit ${item.title}`),
    button("Delete", "danger", () => removeRecord(kind, item.title, detail, "/api/admin/catalog", { kind, id: item.id }), `Delete ${item.title}`),
  );
  row.append(thumb(kind, item), main);
  if (kind === "product") row.append(el("span", "admin-price", money(item.priceCents, item.currency)));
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
    const category = state.categories.find((entry) => entry.id === item.categoryId)?.title || "Unassigned";
    list.append(catalogRow("product", item, `${category} · /${item.slug}`, "This removes the product from the store. To take it off sale for now, edit it and turn off “Show in store”."));
  }
  if (!state.products.length) list.append(empty("No products yet. Add one and it appears in its category."));
  setCount("product", state.products.length);
}
function markStatusDirty() { statusDirty = true; show(byId("status-message"), "Unsaved changes."); }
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
    // The API can add and update services but has no way to delete a saved one.
    if (component.unsaved) actions.append(button("Discard", "secondary", () => { state.components.splice(index, 1); renderComponents(); }, `Discard ${label}`));
    row.append(main, actions); list.append(row);
  });
  if (!state.components.length) list.append(empty("No services yet. Add one to start tracking status."));
  setCount("status", state.components.length);
}
function renderIncidents() {
  const list = byId("incident-list"); list.replaceChildren();
  for (const incident of state.incidents) {
    const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
    main.append(el("strong", "", incident.title), el("small", "", shortDate(incident.created_at)));
    const actions = el("div", "admin-row-actions");
    actions.append(button("Delete", "danger", () => removeRecord("incident", incident.title, "This removes the update from the public status page.", "/api/admin/status", { id: incident.id }), `Delete ${incident.title}`));
    row.append(main, pill(incident.state, incident.state === "resolved" ? "on" : "warn"), actions); list.append(row);
  }
  if (!state.incidents.length) list.append(empty("No incident updates."));
}
const orderPanels = createOrderPanels({ el, button, pill, empty, money, shortDate, request, post, remove, show, notice, setCount, confirmAction });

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
  let preview = file;
  if (isPsd(file)) {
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
const homeEditor = createHomeEditor({ request, post, remove, show, confirmAction, checkFile, previewUpload });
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
  if (kind === "product") { body.categoryId = values.get("categoryId"); body.priceCents = Math.round(Number(values.get("price")) * 100); body.currency = "usd"; body.status = values.get("status"); }
  await post("/api/admin/catalog", body);
  resetForm(form);
  await refreshAfter(kind, `“${body.title}” saved.`);
}

async function refresh() {
  const [catalog, status] = await Promise.all([request("/api/admin/catalog"), request("/api/admin/status"), orderPanels.refresh()]);
  state.categories = catalog.categories; state.products = catalog.products; state.incidents = status.incidents;
  // Saving something else must not throw away service edits that are still being typed.
  if (!statusDirty) state.components = status.components;
  byId("admin-welcome").textContent = `Signed in as ${catalog.admin.username}. Product and status changes appear in the storefront.`;
  renderCategories(); renderProducts(); if (!statusDirty) renderComponents(); renderIncidents();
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
  } catch (error) { statusDirty = true; show(message, error.message, true); } finally { save.disabled = false; }
});
byId("incident-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const form = event.currentTarget; const submit = form.querySelector('[type="submit"]'); const values = new FormData(form);
  submit.disabled = true; setMessage(form, "Posting…");
  try {
    await post("/api/admin/status", { incident: { title: values.get("title"), message: values.get("message"), state: values.get("state") } });
    form.reset(); setMessage(form, ""); await refreshAfter("incident", "Update posted.");
  } catch (error) { setMessage(form, error.message, true); } finally { submit.disabled = false; }
});
async function logout() { await fetch("/api/auth/logout", { method: "POST" }); location.assign("/"); }
byId("logout-button").addEventListener("click", logout);
void refresh().then(homeEditor.load).catch((error) => {
  // Without data the editors can't work, so leave only the reason on screen.
  byId("admin-welcome").textContent = error.message; document.querySelector(".admin-layout").hidden = true;
});
