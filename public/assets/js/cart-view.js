// What the cart panel and the cart page share: current products, prices, problems and the checkout button.
import { categoryArt, pictureUrl } from "./builtin-art.js";
import { cartItems, rememberCheckout } from "./cart.js";
import { COIN_NAMES } from "./coins.js";
import { withLicense } from "./licenses.js";

export const money = (cents, currency) => new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}
export function link(href, className, label) {
  const node = el("a", className, label);
  node.href = href;
  return node;
}
export function button(className, label, onClick) {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** Reads the current products and who is signed in. Throws when the catalog can't be reached. */
export async function loadStore() {
  const [catalog, account] = await Promise.all([
    fetch("/api/catalog", { cache: "no-cache", headers: { accept: "application/json" } }),
    fetch("/api/auth/me", { headers: { accept: "application/json" } }),
  ]);
  if (!catalog.ok) throw new Error("Catalog unavailable");
  const { categories, payments = { card: true, crypto: [] } } = await catalog.json();
  const products = categories.flatMap((category) => category.products);
  const { user = null, emailSignIn = false } = account.ok ? await account.json() : {};
  return { products: new Map(products.map((product) => [product.id, product])), user, emailSignIn, payments };
}

/** Each cart line with its product, the price of the chosen license length, and the reason it can't be bought, if there is one. */
export function cartLines(store) {
  return cartItems().map((item) => {
    const product = store.products.get(item.id);
    const { licenses = [] } = product || {};
    const chosen = item.license ? licenses.find((entry) => entry.license === item.license) : product;
    let problem = "";
    if (!product) problem = "No longer available";
    else if (product.status === "down") problem = "Unavailable right now";
    else if (!item.license && licenses.length) problem = "Choose a license length on its page";
    else if (!chosen) problem = "This length is no longer sold";
    else if (chosen.soldOut) problem = "Out of stock";
    else if (!(chosen.priceCents > 0)) problem = "No price yet";
    return { ...item, product, problem, priceCents: chosen?.priceCents || 0, title: withLicense(product?.title || "Removed product", item.license) };
  });
}

export function cartTotal(lines) {
  const priced = lines.filter((line) => !line.problem);
  return money(priced.reduce((sum, { priceCents, quantity }) => sum + priceCents * quantity, 0), priced[0]?.product.currency || "usd");
}

export function lineArt({ product }) {
  const art = el("img", "cart-line-art");
  art.alt = "";
  art.width = 96;
  art.height = 72;
  art.addEventListener("error", () => { art.src = categoryArt("default"); }, { once: true });
  art.src = pictureUrl(product?.imageUrl, "default");
  return art;
}

export function lineTitle({ product, title }) {
  return product ? link(`/product?slug=${encodeURIComponent(product.slug)}`, "cart-line-title", title) : title;
}

/** The checkout button with its error line, or a sign-in link. onSignedOut runs when the session has ended. */
export function checkoutControls(store, lines, onSignedOut) {
  if (!store.user) {
    const signIn = link(store.emailSignIn ? "/account" : "/api/auth/discord/start", "button", "Sign in to check out");
    signIn.addEventListener("click", () => {
      // Sign-in always ends on the account page, which sends the customer back to the cart.
      try { sessionStorage.setItem("zvro-return-to-cart", "1"); } catch { /* They can open the cart themselves. */ }
    });
    return [signIn, el("p", "cart-small", `Sign in with Discord${store.emailSignIn ? " or email" : ""} so your order is saved to your profile. Your cart stays as it is.`)];
  }
  const ready = lines.every((line) => !line.problem);
  const { card, crypto } = store.payments;
  const alert = el("p", "cart-error");
  alert.setAttribute("role", "alert");
  const controls = [];
  const pay = async (control, coin) => {
    const label = control.textContent;
    controls.forEach((item) => { item.disabled = true; });
    control.textContent = "Opening…";
    alert.textContent = "";
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ items: cartItems().map(({ id, license, quantity }) => ({ productId: id, license, quantity })), ...(coin && { coin }) }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 401) { store.user = null; onSignedOut("Your sign-in ended. Sign in again to check out."); return; }
      if (!response.ok || !result.url) throw new Error(result.error || "Checkout is unavailable. Please try again later.");
      rememberCheckout();
      location.assign(result.url);
    } catch (cause) {
      alert.textContent = cause instanceof TypeError ? "Checkout is unavailable. Please try again later." : cause.message;
      controls.forEach((item) => { item.disabled = !ready; });
      control.textContent = label;
    }
  };
  const payButton = (className, label, coin) => {
    const control = button(className, label, () => void pay(control, coin));
    control.disabled = !ready;
    controls.push(control);
    return control;
  };
  const parts = [];
  if (card || !crypto.length) parts.push(payButton("button", crypto.length ? "Pay by card" : "Check out"));
  if (crypto.length) {
    const title = el("p", "crypto-choice-title", card ? "Or pay with crypto" : "Pay with crypto");
    const coins = el("div", "crypto-choice", ...crypto.map((coin) => {
      const control = payButton("button secondary", COIN_NAMES[coin] || coin.toUpperCase(), coin);
      control.setAttribute("aria-label", `Pay with ${control.textContent}`);
      return control;
    }));
    parts.push(title, coins);
  }
  const note = card || !crypto.length ? " Card payments open on Stripe’s secure page." : "";
  return [...parts, alert, el("p", "cart-small", `Signed in as ${store.user.username}.${note}`)];
}
