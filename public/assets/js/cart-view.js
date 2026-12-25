// What the cart panel and the cart page share: current products, prices, problems and the checkout button.
import { categoryArt, pictureUrl } from "./builtin-art.js";
import { cartItems, rememberCheckout } from "./cart.js";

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
  const products = (await catalog.json()).categories.flatMap((category) => category.products);
  const { user = null, emailSignIn = false } = account.ok ? await account.json() : {};
  return { products: new Map(products.map((product) => [product.id, product])), user, emailSignIn };
}

/** Each cart line with its product, and the reason it can't be bought, if there is one. */
export function cartLines(store) {
  return cartItems().map((item) => {
    const product = store.products.get(item.id);
    let problem = "";
    if (!product) problem = "No longer available";
    else if (product.status === "down") problem = "Unavailable right now";
    else if (product.soldOut) problem = "Out of stock";
    else if (!(product.priceCents > 0)) problem = "No price yet";
    return { ...item, product, problem, title: product?.title || "Removed product" };
  });
}

export function cartTotal(lines) {
  const priced = lines.filter((line) => !line.problem);
  return money(priced.reduce((sum, { product, quantity }) => sum + product.priceCents * quantity, 0), priced[0]?.product.currency || "usd");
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
  return product ? link(`/product.html?slug=${encodeURIComponent(product.slug)}`, "cart-line-title", title) : title;
}

/** The checkout button with its error line, or a sign-in link. onSignedOut runs when the session has ended. */
export function checkoutControls(store, lines, onSignedOut) {
  if (!store.user) {
    const signIn = link(store.emailSignIn ? "/account.html" : "/api/auth/discord/start", "button", "Sign in to check out");
    signIn.addEventListener("click", () => {
      // Sign-in always ends on the account page, which sends the customer back to the cart.
      try { sessionStorage.setItem("zvro-return-to-cart", "1"); } catch { /* They can open the cart themselves. */ }
    });
    return [signIn, el("p", "cart-small", `Sign in with Discord${store.emailSignIn ? " or email" : ""} so your order is saved to your profile. Your cart stays as it is.`)];
  }
  const ready = lines.every((line) => !line.problem);
  const alert = el("p", "cart-error");
  alert.setAttribute("role", "alert");
  const pay = button("button", "Check out", async () => {
    pay.disabled = true;
    pay.textContent = "Opening checkout…";
    alert.textContent = "";
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ items: cartItems().map(({ id, quantity }) => ({ productId: id, quantity })) }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 401) { store.user = null; onSignedOut("Your sign-in ended. Sign in again to check out."); return; }
      if (!response.ok || !result.url) throw new Error(result.error || "Checkout is unavailable. Please try again later.");
      rememberCheckout();
      location.assign(result.url);
    } catch (cause) {
      alert.textContent = cause instanceof TypeError ? "Checkout is unavailable. Please try again later." : cause.message;
      pay.disabled = !ready;
      pay.textContent = "Check out";
    }
  });
  pay.disabled = !ready;
  return [pay, alert, el("p", "cart-small", `Signed in as ${store.user.username}. You pay on Stripe’s secure page.`)];
}
