// The cart lives in this browser as [{ id, license, quantity }]. license is "" for a product without lengths.
// Titles and prices always come from the store's API.
const KEY = "zvro-cart";
const CHECKOUT_KEY = "zvro-cart-checkout";
export const MAX_LINES = 20;
export const MAX_QUANTITY = 10;

const clean = (items) => (Array.isArray(items) ? items : [])
  .filter((item) => item && typeof item.id === "string" && item.id && Number.isInteger(item.quantity) && item.quantity > 0)
  // Carts saved before there were license lengths have no license.
  .map(({ id, license, quantity }) => ({ id, license: typeof license === "string" ? license : "", quantity: Math.min(MAX_QUANTITY, quantity) }))
  .slice(0, MAX_LINES);

function read(key) {
  try { return clean(JSON.parse(localStorage.getItem(key))); } catch { return []; }
}
function write(key, items) {
  // Returns false when the browser blocks storage, so callers don't claim something was saved.
  try {
    if (items.length) localStorage.setItem(key, JSON.stringify(items)); else localStorage.removeItem(key);
    return true;
  } catch { return false; }
}

export const cartItems = () => read(KEY);
const isSame = (one, other) => one.id === other.id && one.license === other.license;

function save(items) {
  const saved = write(KEY, items);
  showCount();
  return saved;
}

/** Returns "" when the product was added, or the reason it wasn't. */
export function addToCart(id, license = "") {
  const items = cartItems();
  const line = items.find((item) => isSame(item, { id, license }));
  if (line?.quantity >= MAX_QUANTITY) return `Your cart already has ${MAX_QUANTITY} of these, which is the most per order.`;
  if (!line && items.length >= MAX_LINES) return `Your cart is full. It holds up to ${MAX_LINES} different products.`;
  if (line) line.quantity += 1; else items.push({ id, license, quantity: 1 });
  return save(items) ? "" : "Your browser is blocking site storage, so the cart can’t be saved.";
}

/** line is a cart item, or anything with its id and license. */
export function setQuantity(line, quantity) {
  save(cartItems().map((item) => (isSame(item, line) ? { ...item, quantity } : item)).filter((item) => item.quantity > 0));
}

export const rememberCheckout = () => write(CHECKOUT_KEY, cartItems());

/** After a finished checkout, takes out what was bought and keeps anything added since. */
export function removePurchased() {
  const bought = read(CHECKOUT_KEY);
  if (!bought.length) return;
  write(CHECKOUT_KEY, []);
  save(cartItems().map((item) => ({ ...item, quantity: item.quantity - (bought.find((line) => isSame(line, item))?.quantity || 0) })).filter((item) => item.quantity > 0));
}

function showCount() {
  const count = cartItems().reduce((sum, item) => sum + item.quantity, 0);
  document.querySelectorAll("[data-cart-count]").forEach((badge) => {
    badge.textContent = count > 99 ? "99+" : count;
    badge.hidden = !count;
    badge.closest("a")?.setAttribute("aria-label", count ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : "Cart");
  });
}

// Another tab changed the cart, or the Back button restored an old copy of this page.
window.addEventListener("storage", showCount);
window.addEventListener("pageshow", showCount);
showCount();
