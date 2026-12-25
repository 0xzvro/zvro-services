import { MAX_QUANTITY, cartItems, setQuantity } from "./cart.js";
import { button, cartLines, cartTotal, checkoutControls, el, lineArt, lineTitle, link, loadStore, money } from "./cart-view.js";

const area = document.querySelector("#cart");
const notice = document.querySelector("#cart-notice");
let store;

function change(id, quantity) {
  setQuantity(id, quantity);
  render();
  // The list was drawn again, so put keyboard focus back where it was.
  const target = quantity && [...area.querySelectorAll("[data-line]")].find((line) => line.dataset.line === id)?.querySelector("select");
  (target || document.querySelector("#main")).focus({ preventScroll: true });
}

function lineFor(line) {
  const { id, product, problem, quantity, title } = line;
  const copy = el("div", "cart-line-copy", el("h2", "", lineTitle(line)));
  copy.append(problem ? el("p", "cart-line-problem", `${problem}. Remove it to check out.`) : el("p", "", `${money(product.priceCents, product.currency)} each`));

  const select = el("select", "input");
  select.setAttribute("aria-label", `Quantity of ${title}`);
  for (let count = 1; count <= MAX_QUANTITY; count += 1) {
    const option = el("option", "", String(count));
    option.value = count;
    select.append(option);
  }
  select.value = quantity;
  select.addEventListener("change", () => change(id, Number(select.value)));

  const remove = button("cart-remove", "Remove", () => {
    change(id, 0);
    notice.textContent = `${title} removed.`;
  });
  remove.setAttribute("aria-label", `Remove ${title}`);

  const item = el("li", "cart-line", lineArt(line), copy, el("div", "cart-line-controls", ...(problem ? [] : [select]), remove));
  if (!problem) item.append(el("strong", "cart-line-total", money(product.priceCents * quantity, product.currency)));
  item.dataset.line = id;
  return item;
}

function render() {
  if (!cartItems().length) {
    area.replaceChildren(el("div", "service-panel cart-empty", el("h2", "", "Your cart is empty"),
      el("p", "", "Add something from the store and it will wait for you here."),
      el("div", "service-actions", link("/#products", "button", "Browse products"))));
    return;
  }
  const lines = cartLines(store);
  const summary = el("section", "service-panel cart-summary", el("h2", "", "Total"), el("p", "cart-total", cartTotal(lines)),
    ...checkoutControls(store, lines, (text) => { notice.textContent = text; render(); }));
  summary.setAttribute("aria-label", "Order total");
  area.replaceChildren(el("div", "cart-layout", el("ul", "cart-lines", ...lines.map(lineFor)), summary));
}

async function load() {
  if (cartItems().length) {
    area.setAttribute("aria-busy", "true");
    try {
      store = await loadStore();
      render();
    } catch {
      area.replaceChildren(el("div", "service-panel cart-empty", el("h2", "", "Your cart didn’t load"),
        el("p", "", "Everything in it is still saved. Please try again."),
        el("div", "service-actions", button("button", "Try again", load))));
    }
  } else {
    render();
  }
  area.removeAttribute("aria-busy");
}

if (new URLSearchParams(location.search).get("checkout") === "cancelled") {
  notice.textContent = "Checkout was cancelled and you weren’t charged. Your cart is still here.";
}
// Coming back with the Back button, or changing the cart in another tab, leaves this page out of date.
window.addEventListener("pageshow", (event) => { if (event.persisted) void load(); });
window.addEventListener("storage", (event) => { if (event.key === "zvro-cart") void load(); });
void load();
