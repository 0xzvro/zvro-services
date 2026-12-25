import { readPsd } from "ag-psd";

const byId = (id) => document.getElementById(id);
const state = { categories: [], products: [], components: [], incidents: [] };
const statusNames = { unknown: "Unknown", operational: "Operational", degraded: "Degraded", outage: "Outage" };
const incidentNames = ["investigating", "identified", "monitoring", "resolved"];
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

function setMessage(form, message, isError = false) { const target = form.querySelector(".admin-message"); if (target) { target.textContent = message; target.style.color = isError ? "#ef8a8a" : "#d6b6eb"; } }
function resetForm(form) { form.reset(); form.elements.id.value = ""; form.hidden = true; setMessage(form, ""); }
function openForm(kind, item = null) {
  const form = byId(`${kind}-form`); form.hidden = false; form.reset(); form.elements.id.value = item?.id || "";
  if (kind === "category") {
    for (const key of ["title", "slug", "description"]) form.elements[key].value = item?.[key] || "";
    form.elements.sortOrder.value = item?.sortOrder ?? 0; form.elements.active.checked = item?.active ?? true;
  } else {
    for (const key of ["title", "slug", "description"]) form.elements[key].value = item?.[key] || "";
    form.elements.categoryId.value = item?.categoryId || state.categories[0]?.id || "";
    form.elements.price.value = item ? (Number(item.priceCents) / 100).toFixed(2) : "0.00";
    form.elements.sortOrder.value = item?.sortOrder ?? 0; form.elements.active.checked = item?.active ?? true;
  }
  form.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderCategories() {
  const list = byId("category-list"); list.replaceChildren();
  const select = byId("product-form").elements.categoryId; select.replaceChildren();
  for (const item of state.categories) {
    const option = el("option", "", item.title); option.value = item.id; select.append(option);
    const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
    main.append(el("strong", "", item.title), el("small", "", `/${item.slug} · ${item.active ? "Visible" : "Hidden"}`));
    const actions = el("div", "admin-row-actions"); const edit = el("button", "page-button secondary", "Edit"); edit.type = "button"; edit.addEventListener("click", () => openForm("category", item));
    const del = el("button", "page-button danger", "Delete"); del.type = "button"; del.addEventListener("click", async () => { if (!confirm(`Delete category “${item.title}”?`)) return; try { await remove("/api/admin/catalog", { kind: "category", id: item.id }); await refresh(); } catch (error) { alert(error.message); } });
    actions.append(edit, del); row.append(main, actions); list.append(row);
  }
  if (!state.categories.length) list.append(el("p", "page-muted", "No categories yet."));
}
function renderProducts() {
  const list = byId("product-list"); list.replaceChildren();
  for (const item of state.products) {
    const category = state.categories.find((entry) => entry.id === item.categoryId)?.title || "Unassigned";
    const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
    main.append(el("strong", "", item.title), el("small", "", `${category} · ${money(item.priceCents, item.currency)} · ${item.active ? "Visible" : "Hidden"}`));
    const actions = el("div", "admin-row-actions"); const edit = el("button", "page-button secondary", "Edit"); edit.type = "button"; edit.addEventListener("click", () => openForm("product", item));
    const del = el("button", "page-button danger", "Delete"); del.type = "button"; del.addEventListener("click", async () => { if (!confirm(`Delete product “${item.title}”?`)) return; try { await remove("/api/admin/catalog", { kind: "product", id: item.id }); await refresh(); } catch (error) { alert(error.message); } });
    actions.append(edit, del); row.append(main, actions); list.append(row);
  }
  if (!state.products.length) list.append(el("p", "page-muted", "No products yet."));
}
function renderComponents() {
  const list = byId("component-list"); list.replaceChildren();
  state.components.forEach((component, index) => {
    const row = el("article", "admin-row"); const main = el("div", "admin-row-main");
    const input = el("input"); input.value = component.name; input.setAttribute("aria-label", "Service name"); input.addEventListener("input", () => { component.name = input.value; });
    const message = el("input"); message.value = component.message || ""; message.placeholder = "Status note"; message.setAttribute("aria-label", "Status note"); message.addEventListener("input", () => { component.message = message.value; });
    main.append(input, message); const actions = el("div", "admin-row-actions"); const select = el("select"); select.setAttribute("aria-label", "Service status");
    for (const [value, name] of Object.entries(statusNames)) { const option = el("option", "", name); option.value = value; option.selected = value === component.state; select.append(option); }
    select.addEventListener("change", () => { component.state = select.value; });
    const del = el("button", "page-button danger", "Remove"); del.type = "button"; del.addEventListener("click", () => { state.components.splice(index, 1); renderComponents(); }); actions.append(select, del); row.append(main, actions); list.append(row);
  });
  if (!state.components.length) list.append(el("p", "page-muted", "No services. Add one to start tracking status."));
}
function renderIncidents() {
  const list = byId("incident-list"); list.replaceChildren();
  for (const incident of state.incidents) {
    const row = el("article", "admin-row"); const main = el("div", "admin-row-main"); main.append(el("strong", "", incident.title), el("small", "", incident.state));
    const del = el("button", "page-button danger", "Delete"); del.type = "button"; del.addEventListener("click", async () => { if (!confirm("Delete this status update?")) return; try { await remove("/api/admin/status", { id: incident.id }); await refresh(); } catch (error) { alert(error.message); } }); row.append(main, del); list.append(row);
  }
  if (!state.incidents.length) list.append(el("p", "page-muted", "No incident updates."));
}
function renderOrders(orders = []) {
  const list = byId("order-list"); list.replaceChildren();
  for (const order of orders) { const row = el("article", "admin-row"); const main = el("div", "admin-row-main"); main.append(el("strong", "", order.product_title), el("small", "", `${order.customer_email || "Email not provided"} · ${money(order.amount_cents, order.currency)} · ${order.state}`)); row.append(main); list.append(row); }
  if (!orders.length) list.append(el("p", "page-muted", "No orders have come through yet."));
}

async function previewUpload(file) {
  if (!file) return null;
  let preview = file;
  if (file.name.toLowerCase().endsWith(".psd")) {
    const psd = readPsd(await file.arrayBuffer());
    const canvas = psd.canvas;
    if (!canvas) throw new Error("This PSD did not include a merged preview. Export a flattened copy and upload it as PNG.");
    preview = await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(new File([blob], `${file.name.replace(/\.psd$/i, "")}.webp`, { type: "image/webp" })) : reject(new Error("Could not create a web preview from this PSD.")), "image/webp", .9));
  }
  const data = new FormData(); data.append("preview", preview); data.append("source", file);
  return request("/api/admin/upload", { method: "POST", body: data });
}
async function saveCatalogForm(kind, form) {
  const values = new FormData(form); const file = values.get("image"); let uploaded = {};
  if (file instanceof File && file.size) uploaded = await previewUpload(file);
  const existing = kind === "category" ? state.categories.find((item) => item.id === values.get("id")) : state.products.find((item) => item.id === values.get("id"));
  const body = { kind, id: values.get("id") || undefined, title: values.get("title"), slug: values.get("slug"), description: values.get("description"), sortOrder: Number(values.get("sortOrder") || 0), active: values.has("active"), imageKey: uploaded.imageKey || existing?.imageKey || "", sourceKey: uploaded.sourceKey || existing?.sourceKey || "" };
  if (kind === "product") { body.categoryId = values.get("categoryId"); body.priceCents = Math.round(Number(values.get("price")) * 100); body.currency = "usd"; }
  await post("/api/admin/catalog", body); resetForm(form); await refresh();
}

async function refresh() {
  const [catalog, status, orders] = await Promise.all([request("/api/admin/catalog"), request("/api/admin/status"), request("/api/admin/orders")]);
  state.categories = catalog.categories; state.products = catalog.products; state.components = status.components; state.incidents = status.incidents;
  byId("admin-welcome").textContent = `Signed in as ${catalog.admin.username}. Product and status changes appear in the storefront.`;
  renderCategories(); renderProducts(); renderComponents(); renderIncidents(); renderOrders(orders.orders);
}

document.querySelectorAll("[data-new]").forEach((button) => button.addEventListener("click", () => openForm(button.dataset.new)));
document.querySelectorAll("[data-cancel]").forEach((button) => button.addEventListener("click", () => resetForm(byId(`${button.dataset.cancel}-form`))));
for (const kind of ["category", "product"]) byId(`${kind}-form`).addEventListener("submit", async (event) => { event.preventDefault(); const form = event.currentTarget; const submit = form.querySelector('[type="submit"]'); submit.disabled = true; setMessage(form, "Saving…"); try { await saveCatalogForm(kind, form); } catch (error) { setMessage(form, error.message, true); } finally { submit.disabled = false; } });
byId("add-component").addEventListener("click", () => { state.components.push({ id: crypto.randomUUID(), name: "New service", state: "unknown", message: "", sortOrder: state.components.length + 1 }); renderComponents(); });
byId("save-status").addEventListener("click", async () => { const button = byId("save-status"); button.disabled = true; try { await post("/api/admin/status", { components: state.components.map((item, index) => ({ ...item, sortOrder: index + 1 })) }); byId("status-message").textContent = "Service statuses saved."; } catch (error) { byId("status-message").textContent = error.message; } finally { button.disabled = false; } });
byId("incident-form").addEventListener("submit", async (event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); try { await post("/api/admin/status", { incident: { title: values.get("title"), message: values.get("message"), state: values.get("state") } }); form.reset(); setMessage(form, "Update posted."); await refresh(); } catch (error) { setMessage(form, error.message, true); } });
async function logout() { await fetch("/api/auth/logout", { method: "POST" }); location.assign("/"); }
byId("logout-button").addEventListener("click", logout);
void refresh().catch((error) => { byId("admin-welcome").textContent = error.message; });
