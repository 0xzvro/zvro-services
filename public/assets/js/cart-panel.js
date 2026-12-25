// The small cart that opens from the header and after adding a product. The full cart is /cart.html.
import { addToCart, cartItems, setQuantity } from "./cart.js";
import { button, cartLines, cartTotal, checkoutControls, el, lineArt, lineTitle, link, loadStore, money } from "./cart-view.js";

const onCartPage = Boolean(document.querySelector("#cart"));
let panel;
let body;
let message;
let store;

function build() {
  const title = el("h2", "", "Your cart");
  title.id = "cart-panel-title";
  const close = button("cart-panel-close", "×", () => panel.close());
  close.setAttribute("aria-label", "Close cart");
  message = el("p", "cart-panel-message");
  message.setAttribute("role", "status");
  body = el("div", "cart-panel-body");
  panel = el("dialog", "cart-panel", el("div", "cart-panel-inner", el("header", "", title, close), message, body));
  panel.setAttribute("aria-labelledby", title.id);
  // The inner box covers the whole panel, so a click on the dialog itself is outside it.
  panel.addEventListener("click", (event) => { if (event.target === panel) panel.close(); });
  document.body.append(panel);
}

function lineFor(line) {
  const remove = button("cart-remove", "Remove", () => {
    setQuantity(line.id, 0);
    message.textContent = `${line.title} removed.`;
    render();
    panel.querySelector(".cart-panel-close").focus();
  });
  remove.setAttribute("aria-label", `Remove ${line.title}`);
  const detail = line.problem
    ? el("p", "cart-line-problem", line.problem)
    : el("p", "", `${line.quantity} × ${money(line.product.priceCents, line.product.currency)}`);
  const item = el("li", "cart-panel-line", lineArt(line), el("div", "", el("h3", "", lineTitle(line)), detail, remove));
  if (!line.problem) item.append(el("strong", "", money(line.product.priceCents * line.quantity, line.product.currency)));
  return item;
}

function render() {
  const lines = cartItems().length ? cartLines(store) : [];
  if (!lines.length) {
    const browse = link("/#products", "button", "Browse products");
    browse.addEventListener("click", () => panel.close());
    body.replaceChildren(el("p", "cart-panel-empty", "Your cart is empty."), browse);
    return;
  }
  body.replaceChildren(
    el("ul", "cart-panel-lines", ...lines.map(lineFor)),
    el("div", "cart-panel-foot",
      el("p", "cart-panel-total", el("span", "", "Total"), el("strong", "", cartTotal(lines))),
      ...checkoutControls(store, lines, (text) => { message.textContent = text; render(); }),
      link("/cart.html", "button secondary", "View full cart")),
  );
}

async function refresh() {
  if (!cartItems().length) { render(); return; }
  if (store) {
    render();
  } else {
    const placeholder = el("div", "cart-panel-loading", el("span", "skeleton"), el("span", "skeleton"));
    placeholder.setAttribute("aria-hidden", "true");
    body.replaceChildren(placeholder);
  }
  body.setAttribute("aria-busy", "true");
  try {
    store = await loadStore();
    // Drawing again would move keyboard focus, so leave it on the same control.
    const focused = [...body.querySelectorAll("a, button")].indexOf(document.activeElement);
    render();
    if (focused >= 0) body.querySelectorAll("a, button")[focused]?.focus({ preventScroll: true });
  } catch {
    if (!store) {
      body.replaceChildren(el("p", "cart-panel-empty", "Prices didn’t load. Everything in your cart is still saved."),
        button("button", "Try again", () => void refresh()), link("/cart.html", "button secondary", "View full cart"));
    }
  }
  body.removeAttribute("aria-busy");
}

function open(text = "") {
  if (!panel) build();
  message.textContent = text;
  if (!panel.open) panel.showModal();
  void refresh();
}

document.addEventListener("click", (event) => {
  const add = event.target.closest("[data-cart-add]");
  if (add) {
    open(addToCart(add.dataset.cartAdd) || "Added to your cart.");
    return;
  }
  // Without this script, or with Ctrl or Cmd held, the header button is a normal link to the cart page.
  const plainClick = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  if (!plainClick || onCartPage || !event.target.closest(".cart-link")) return;
  event.preventDefault();
  open();
});
window.addEventListener("storage", (event) => { if (event.key === "zvro-cart" && panel?.open) void refresh(); });
// The Back button from Stripe restores the page with its checkout button still busy.
window.addEventListener("pageshow", (event) => { if (event.persisted && panel?.open) void refresh(); });
