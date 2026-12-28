// Past orders on the account page.
import { fileSize } from "./file-size.js";

const el = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};
const money = (cents, currency) => new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
const day = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(/Z$/.test(value) ? value : `${value.replace(" ", "T")}Z`));

function orderState(order) {
  if (order.state === "refunded") return ["refunded", "Refunded"];
  if (order.awaitingPayment) return ["pending", "Waiting for payment"];
  if (order.state === "pending") return ["pending", "Payment processing"];
  const delivered = order.items.filter((item) => item.deliveredAt).length;
  if (delivered === order.items.length) return ["delivered", "Delivered"];
  return delivered ? ["pending", "Partly delivered"] : ["pending", "Paid, delivery on the way"];
}

function copyButton(value, label) {
  const button = el("button", "button secondary small", "Copy");
  button.type = "button";
  button.setAttribute("aria-label", `Copy ${label}`);
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 2000);
  });
  return button;
}

/** Turns https addresses in a hand-written note into links and leaves the rest as plain text. */
function withLinks(text) {
  return text.split(/(https:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/).map((part, index) => {
    if (index % 2 === 0) return part;
    const link = el("a", "", part);
    link.href = part;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  });
}

function delivery(item, state, loaderUrl) {
  if (!item.deliveredAt) return state === "paid" ? [el("p", "order-waiting", "Not delivered yet. It will show up here.")] : [];
  const parts = item.keys.map((key, index) => {
    const label = item.keys.length > 1 ? `Key ${index + 1}` : "Key";
    return el("div", "order-key", el("span", "order-key-label", label), el("code", "", key), copyButton(key, `${label.toLowerCase()} for ${item.title}`));
  });
  if (item.details) parts.push(el("p", "order-note", ...withLinks(item.details)));
  if (item.downloadUrl) {
    const link = el("a", "button small", "Download");
    link.href = item.downloadUrl;
    if (item.fileName) {
      link.setAttribute("aria-label", `Download ${item.fileName}`);
      parts.push(el("div", "order-file", link, el("span", "", `${item.fileName}, ${fileSize(item.fileSize)}`)));
    } else {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.setAttribute("aria-label", `Download ${item.title} (opens in a new tab)`);
      parts.push(link);
    }
  }
  if (item.inLoader) {
    const note = el("p", "order-note", "Enter your key in Zvro Loader to start it.");
    if (loaderUrl) {
      const link = el("a", "", "Download Zvro Loader");
      link.href = loaderUrl;
      note.append(" ", link);
    }
    parts.push(note);
  }
  if (state === "paid") parts.push(el("p", "order-delivered", `Delivered ${day(item.deliveredAt)}`));
  return parts;
}

function orderCard(order, loaderUrl) {
  const [tone, label] = orderState(order);
  const state = el("span", "order-state", label);
  state.dataset.state = tone;
  const head = el("header", "order-head",
    el("div", "", el("h3", "", day(order.createdAt)), el("p", "order-number", `Order ${order.id.slice(0, 8)}`), ...(order.fromBalance ? [el("p", "order-paid-with", order.state === "refunded" ? "Refunded to your balance" : "Paid from your balance")] : [])),
    state, el("strong", "order-total", money(order.amountCents, order.currency)));
  const items = el("ul", "order-items", ...order.items.map((item) => el("li", "",
    el("p", "order-item-title", el("strong", "", item.title), item.quantity > 1 ? ` × ${item.quantity}` : ""),
    ...delivery(item, order.state, loaderUrl))));
  const card = el("li", "service-panel order-card", head, items);
  if (order.payUrl) {
    const pay = el("a", "button small", order.awaitingPayment ? "Finish paying" : "Follow the payment");
    pay.href = order.payUrl;
    card.append(el("div", "service-actions", pay));
  }
  return card;
}

export async function showOrders(section) {
  const area = section.querySelector("#account-orders-list");
  section.hidden = false;
  area.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/orders", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`Orders request failed: ${response.status}`);
    const { orders, loaderUrl } = await response.json();
    area.replaceChildren(orders.length
      ? el("ul", "order-list", ...orders.map((order) => orderCard(order, loaderUrl)))
      : el("div", "service-panel", el("h3", "", "No orders yet"), el("p", "", "Anything you buy while signed in shows up here, with its key and download.")));
  } catch {
    const retry = el("button", "button secondary", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => void showOrders(section));
    area.replaceChildren(el("div", "service-panel", el("h3", "", "Your orders didn’t load"), el("p", "", "They are safe. Please try again in a moment."), el("div", "service-actions", retry)));
  }
  area.removeAttribute("aria-busy");
}
