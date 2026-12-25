const label = (state) => ({ operational: "Operational", degraded: "Degraded", outage: "Outage", unknown: "Status unknown", investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" }[state] || state);
const dateLabel = (value) => { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "" : date.toLocaleString(); };
const node = (tag, cls, content) => { const el = document.createElement(tag); if (cls) el.className = cls; if (content !== undefined) el.textContent = content; return el; };
async function loadStatus() {
  const banner = document.querySelector("#overall-status");
  try {
    const response = await fetch("/api/status", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error();
    const data = await response.json();
    banner.dataset.state = data.state;
    banner.querySelector("strong").textContent = data.state === "operational" ? "All systems operational" : label(data.state);
    const components = document.querySelector("#status-components");
    components.replaceChildren();
    for (const item of data.components) {
      const row = node("article", "status-row");
      const main = node("div", "status-row-main");
      const dot = node("span", "state-dot"); dot.dataset.state = item.state;
      const copy = node("div"); copy.append(node("strong", "", item.name));
      if (item.message) copy.append(node("small", "", item.message));
      main.append(dot, copy); row.append(main, node("span", "status-label", label(item.state))); components.append(row);
    }
    const incidents = document.querySelector("#status-incidents");
    incidents.replaceChildren();
    if (!data.incidents.length) incidents.append(node("p", "page-muted", "No recent incidents."));
    for (const item of data.incidents) {
      const card = node("article", "incident-card"); const head = node("header");
      head.append(node("h3", "", item.title), node("span", "status-label", label(item.state)));
      card.append(head, node("p", "", item.message), node("time", "", dateLabel(item.updated_at))); incidents.append(card);
    }
    document.querySelector("#status-updated").textContent = `Last updated ${dateLabel(new Date().toISOString())}`;
  } catch {
    banner.dataset.state = "unknown"; banner.querySelector("strong").textContent = "Status data is not connected yet";
    document.querySelector("#status-components").replaceChildren(node("p", "page-muted", "Service status will appear here after the store database is connected."));
    document.querySelector("#status-incidents").replaceChildren(node("p", "page-muted", "No status updates available."));
  }
}
void loadStatus();
