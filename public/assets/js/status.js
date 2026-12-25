import { statusBadge, statusIcon, statusInfo } from "./statuses.js";

const INCIDENT_LABELS = { investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" };
const INCIDENT_ICONS = {
  investigating: '<circle cx="11" cy="11" r="7"/><path d="m16.2 16.2 4.3 4.3"/>',
  identified: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2M12 16.2v.1"/>',
  monitoring: '<path d="M2.5 12h4.2l2.8-7 5 14 2.8-7h4.2"/>',
  resolved: '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.7 2.7L16 9.5"/>',
};
const RECENT_LIMIT = 5;
const STALE_AFTER = 60_000;

const banner = document.querySelector("#overall-status");
const headline = banner.querySelector("strong");
const bannerIcon = banner.querySelector(".overall-icon");
const summary = document.querySelector("#status-summary");
const components = document.querySelector("#status-components");
const products = document.querySelector("#status-products");
const productSection = document.querySelector("#products-section");
const incidents = document.querySelector("#status-incidents");
const updated = document.querySelector("#status-updated");
const refresh = document.querySelector("#status-refresh");

let lastSuccess = null;
let loading = false;

const node = (tag, cls, content) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (content !== undefined) el.textContent = content;
  return el;
};

function incidentIcon(state) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "state-icon");
  svg.innerHTML = INCIDENT_ICONS[state] || INCIDENT_ICONS.identified;
  return svg;
}

function parseDate(value) {
  // The starter database rows use SQLite's "YYYY-MM-DD HH:MM:SS", which is UTC without a zone.
  const text = String(value || "");
  const date = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
  return Number.isNaN(date.valueOf()) ? null : date;
}
const timeOnly = (date) => date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const dateTime = (date) => date.toLocaleString(undefined, {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
});

function stamp(prefix, value) {
  const date = parseDate(value);
  if (!date) return null;
  const time = node("time", "", `${prefix} ${dateTime(date)}`);
  time.dateTime = date.toISOString();
  return time;
}

function message(title, copy) {
  const box = node("div", "service-empty");
  box.append(node("strong", "", title), node("p", "", copy));
  return box;
}

function setBanner(state, title, detail) {
  banner.dataset.state = state;
  headline.textContent = title;
  summary.textContent = detail;
  bannerIcon.replaceChildren(statusIcon(state));
}

function summarize(data) {
  const parts = [];
  const tally = (list, one, many) => `${list.filter((state) => state === "operational").length} of ${list.length} ${list.length === 1 ? one : many} operational.`;
  if (data.components.length) parts.push(tally(data.components.map((item) => item.state), "service", "services"));
  else parts.push("No services are listed yet.");
  if (data.products.length) parts.push(tally(data.products.map((item) => item.status), "product", "products"));
  const open = data.incidents.filter((item) => item.state !== "resolved").length;
  if (open) parts.push(`${open} open ${open === 1 ? "incident" : "incidents"}.`);
  return parts.join(" ");
}

function statusRow(title, note, state, time) {
  const row = node("li", "status-row");
  const copy = node("div", "status-row-copy");
  copy.append(node("h3", "", title));
  if (note) copy.append(node("p", "", note));
  if (time) copy.append(time);
  row.append(copy, statusBadge(state));
  return row;
}

function statusList(rows) {
  const list = node("ul", "status-rows");
  list.append(...rows);
  return list;
}

function incidentEntry(item) {
  const entry = node("li", "incident");
  entry.dataset.state = item.state;
  const marker = node("span", "incident-marker");
  marker.append(incidentIcon(item.state));
  const head = node("div", "incident-head");
  head.append(node("h3", "", item.title), node("span", "incident-state", INCIDENT_LABELS[item.state] || item.state));
  const times = node("p", "incident-times");
  const latest = item.state === "resolved"
    ? stamp("Resolved", item.resolved_at || item.updated_at)
    : item.updated_at !== item.created_at ? stamp("Updated", item.updated_at) : null;
  times.append(...[stamp("Opened", item.created_at), latest].filter(Boolean));
  const body = node("div", "incident-body");
  body.append(head, node("p", "incident-message", item.message), times);
  entry.append(marker, body);
  return entry;
}

function renderIncidents(items) {
  if (!items.length) {
    incidents.replaceChildren(message("No incidents posted", "When something affects the store, updates will be posted here."));
    return;
  }
  const expanded = incidents.dataset.expanded === "true";
  const list = node("ol", "incident-timeline");
  list.append(...(expanded ? items : items.slice(0, RECENT_LIMIT)).map(incidentEntry));
  incidents.replaceChildren(list);
  const older = items.length - RECENT_LIMIT;
  if (older > 0 && !expanded) {
    const more = node("button", "button secondary", `Show ${older} older`);
    more.type = "button";
    more.addEventListener("click", () => {
      incidents.dataset.expanded = "true";
      renderIncidents(items);
      const next = incidents.querySelectorAll(".incident h3")[RECENT_LIMIT];
      next.tabIndex = -1;
      next.focus();
    });
    incidents.append(more);
  }
}

function render(data) {
  setBanner(data.state, statusInfo(data.state).headline, summarize(data));
  components.replaceChildren(data.components.length
    ? statusList(data.components.map((item) => statusRow(item.name, item.message, item.state, stamp("Updated", item.updated_at))))
    : message("No services listed", "Services will appear here once their status is set."));
  productSection.hidden = !data.products.length;
  products.replaceChildren(statusList(data.products.map((item) => statusRow(item.title, item.category, item.status))));
  renderIncidents(data.incidents);
}

function renderFailure() {
  setBanner("unknown", "Status is unavailable", "We couldn’t load the current status. This doesn’t tell you whether the store is up or down.");
  components.replaceChildren(message("Couldn’t load services", "Try again in a moment, or ask in our Discord."));
  incidents.replaceChildren(message("Couldn’t load incidents", "Past updates will show once the status loads."));
}

async function loadStatus() {
  if (loading) return;
  loading = true;
  refresh.setAttribute("aria-disabled", "true");
  refresh.textContent = "Checking…";
  try {
    const response = await fetch("/api/status", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`Status request failed: ${response.status}`);
    render(await response.json());
    lastSuccess = new Date();
    updated.textContent = `Checked at ${timeOnly(lastSuccess)}`;
  } catch {
    // Keep the last good result on screen, and say how old it is.
    if (lastSuccess) {
      updated.textContent = `Couldn’t refresh. Showing status from ${timeOnly(lastSuccess)}`;
    } else {
      renderFailure();
      updated.textContent = `Last tried at ${timeOnly(new Date())}`;
    }
  } finally {
    loading = false;
    refresh.removeAttribute("aria-disabled");
    refresh.textContent = lastSuccess ? "Refresh" : "Try again";
  }
}

refresh.addEventListener("click", () => void loadStatus());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && lastSuccess && Date.now() - lastSuccess > STALE_AFTER) void loadStatus();
});
void loadStatus();
