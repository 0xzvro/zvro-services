// The statuses for services and products. Colors are in assets/css/status.css.
// The API's own list is STATUSES in functions/_shared.js.
export const STATUSES = {
  operational: { name: "Operational", description: "Fully available", headline: "All services operational" },
  updating: { name: "Updating", description: "Product is currently being updated", headline: "Updates in progress" },
  down: { name: "Down", description: "Temporarily unavailable", headline: "Some services are down" },
  maintenance: { name: "Maintenance", description: "Scheduled maintenance in progress", headline: "Maintenance in progress" },
  limited: { name: "Limited", description: "Partially available or limited functionality", headline: "Some services are limited" },
};
// Why a product with this status can't be bought. Every other status stays on sale. Checkout uses this list too.
const NOT_FOR_SALE = { down: "Unavailable right now", maintenance: "Unavailable during maintenance" };
export const saleBlock = (status) => (Object.hasOwn(NOT_FOR_SALE, status) ? NOT_FOR_SALE[status] : "");
export const NOT_SET = { name: "Not set", description: "No status has been posted yet", headline: "Status not fully reported" };
export const statusInfo = (status) => (Object.hasOwn(STATUSES, status) ? STATUSES[status] : NOT_SET);

// Each status has its own mark inside the circle, so it reads without color.
const MARKS = {
  operational: '<path d="m7.4 12.4 3.1 3.1 6.1-6.6"/>',
  updating: '<path d="M16.8 10.4A5.2 5.2 0 0 0 7.4 9.6M7.2 13.6a5.2 5.2 0 0 0 9.4.8M7.2 6.6v3.2h3.2M16.8 17.4v-3.2h-3.2"/>',
  down: '<path d="m8.4 8.4 7.2 7.2m0-7.2-7.2 7.2"/>',
  maintenance: '<path d="M9.2 7.6v8.8M14.8 7.6v8.8"/>',
  limited: '<path d="M12 6.8v6.4M12 16.8v.1"/>',
};

export function statusIcon(status) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "status-icon");
  svg.dataset.status = Object.hasOwn(STATUSES, status) ? status : "unknown";
  svg.innerHTML = `<circle cx="12" cy="12" r="10"/>${MARKS[status] || '<path d="M8 12h8"/>'}`;
  return svg;
}

export function statusBadge(status) {
  const { name, description } = statusInfo(status);
  const badge = document.createElement("span");
  badge.className = "status-badge";
  const word = document.createElement("strong");
  word.textContent = name;
  const detail = document.createElement("span");
  detail.textContent = description;
  badge.append(statusIcon(status), word, detail);
  return badge;
}
