import { categoryArt, pictureUrl } from "./builtin-art.js";
import { paymentNames } from "./coins.js";
import { withLicense } from "./licenses.js";
import { statusBadge, statusIcon, statusInfo } from "./statuses.js";

const DISCORD_URL = "https://discord.gg/VFGTdncfqm";
const BUILT_IN = ["r6", "rust", "hwid"];
const HOME_LIMIT = 6;

export const formatMoney = (cents, currency = "usd") => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(Number(cents || 0) / 100);
  } catch {
    return `$${(Number(cents || 0) / 100).toFixed(2)}`;
  }
};

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
export const productHref = (product) => `/product?slug=${encodeURIComponent(product.slug)}`;
export const categoryHref = (slug) => (BUILT_IN.includes(slug) ? `/categories/${slug}` : `/category?slug=${encodeURIComponent(slug)}`);
const lowestPrice = (products) => products.filter((item) => Number(item.priceCents) > 0).sort((a, b) => a.priceCents - b.priceCents)[0];

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function discordLink(label, className) {
  const link = el("a", className, label);
  link.href = DISCORD_URL;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

// Artwork is decorative: the title is always next to it. A missing upload falls back to the default art.
export function artwork(url, slug, lazy = true) {
  const image = el("img");
  image.alt = "";
  image.width = 1200;
  image.height = 900;
  image.decoding = "async";
  image.loading = lazy ? "lazy" : "eager";
  image.addEventListener("error", () => { image.src = categoryArt(slug); }, { once: true });
  image.src = pictureUrl(url, slug);
  return image;
}

/* Cards */

function createCategoryCard(category) {
  const link = el("a", "category-card");
  link.href = categoryHref(category.slug);
  const copy = el("div", "category-copy", el("h3", "", category.title));
  if (category.description) copy.append(el("span", "category-note", category.description));
  const from = lowestPrice(category.products);
  const count = category.products.length ? plural(category.products.length, "product", "products") : "No products yet";
  copy.append(el("span", "category-meta", from ? `${count}, from ${formatMoney(from.priceCents, from.currency)}` : count));
  link.append(el("span", "category-art", artwork(category.imageUrl, category.slug)), copy);
  return link;
}

// assets/js/cart-panel.js handles data-cart-add on every page.
function addButton(product, license = "") {
  const button = el("button", "button", "Add to cart");
  button.type = "button";
  button.dataset.cartAdd = product.id;
  button.dataset.license = license;
  button.setAttribute("aria-label", `Add to cart: ${withLicense(product.title, license)}`);
  return button;
}

function unavailable(label, title) {
  // No checkout hook here, so it can't be bought.
  const button = el("button", "button", label);
  button.type = "button";
  button.disabled = true;
  button.setAttribute("aria-label", `${label}: ${title}`);
  return button;
}

/**
 * Price and buttons, for a card or the product page. chosen is one of product.licenses. Without it,
 * a product that has license lengths shows its lowest price and leads to its page.
 */
export function buyArea(product, chosen = null) {
  const buy = el("div", "listing-buy");
  if (!(Number(product.priceCents) > 0)) {
    const ask = discordLink("Ask on Discord", "button secondary");
    ask.setAttribute("aria-label", `Ask about ${product.title} on Discord`);
    buy.append(el("span", "listing-price is-pending", "No price yet"), ask);
    return buy;
  }
  const { priceCents, soldOut } = chosen || product;
  const title = withLicense(product.title, chosen?.license);
  const price = el("strong", "listing-price", formatMoney(priceCents, product.currency));
  const open = !chosen && product.licenses?.length;
  if (open) price.prepend(el("span", "listing-from", "From "));
  buy.append(price);
  if (product.status === "down") buy.append(unavailable("Unavailable", title));
  else if (soldOut) buy.append(unavailable("Out of stock", title));
  else if (open) {
    const choose = el("a", "button", "Choose length");
    choose.href = productHref(product);
    choose.setAttribute("aria-label", `Choose a license length: ${product.title}`);
    buy.append(choose);
  } else buy.append(addButton(product, chosen?.license));
  return buy;
}

export function createProductCard(product, category, showCategory = false) {
  const body = el("div", "listing-content");
  if (showCategory) body.append(el("p", "listing-category", category.title));
  const title = el("a", "", product.title);
  title.href = productHref(product);
  body.append(el("h3", "", title), statusBadge(product.status));
  if (product.description) body.append(el("p", "listing-description", product.description));

  body.append(buyArea(product));
  return el("article", "listing-card", el("div", "listing-art", artwork(product.imageUrl, category.slug)), body);
}

export const listingGrid = (cards) => el("div", "listing-grid", ...cards);

function skeletonGrid(count) {
  const grid = listingGrid(Array.from({ length: count }, () => el("div", "listing-card is-loading",
    el("div", "listing-art skeleton"),
    el("div", "listing-content", el("span", "skeleton line-title"), el("span", "skeleton line-text"), el("span", "skeleton line-buy")))));
  grid.setAttribute("aria-hidden", "true");
  return grid;
}

export function emptyListing(title, text, ...actions) {
  const box = el("div", "empty-listing", el("h3", "", title), el("p", "", text));
  if (actions.length) box.append(el("div", "empty-actions", ...actions));
  return box;
}

export function loadFailed(retry) {
  const button = el("button", "button", "Try again");
  button.type = "button";
  button.addEventListener("click", retry);
  return emptyListing("Products didn’t load", "The store catalog isn’t responding right now.", button, discordLink("Ask on Discord", "button secondary"));
}

/* Catalog */

export async function loadCatalog() {
  const response = await fetch("/api/catalog", { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Catalog unavailable");
  const catalog = await response.json();
  if (!Array.isArray(catalog?.categories)) throw new Error("Catalog unavailable");
  const payments = paymentNames(catalog.payments);
  if (payments) document.querySelectorAll("[data-payments]").forEach((item) => { item.textContent = payments; });
  return { categories: catalog.categories, payments };
}

// Take one product from each category in turn, so the home page shows a mix.
function mixProducts(categories, limit) {
  const picks = [];
  const deepest = Math.max(0, ...categories.map((category) => category.products.length));
  for (let row = 0; row < deepest; row += 1) {
    for (const category of categories) {
      if (category.products[row] && picks.length < limit) picks.push([category.products[row], category]);
    }
  }
  return picks;
}

async function hydrateHome() {
  const grid = document.querySelector("#products .product-grid");
  const listings = document.querySelector("#home-products");
  if (!grid || !listings) return;
  listings.setAttribute("aria-busy", "true");
  listings.replaceChildren(skeletonGrid(3));
  try {
    const { categories } = await loadCatalog();
    if (categories.length) {
      grid.replaceChildren(...categories.map(createCategoryCard));
      const results = document.querySelector(".results-count");
      if (results) results.textContent = plural(categories.length, "category", "categories");
    }
    const picks = mixProducts(categories, HOME_LIMIT);
    listings.replaceChildren(picks.length
      ? listingGrid(picks.map(([product, category]) => createProductCard(product, category, true)))
      : emptyListing("No products listed yet", "New products show up here as soon as they are added.", discordLink("Ask on Discord", "button secondary")));
  } catch {
    // The built-in category links stay in place when the catalog can't be reached.
    listings.replaceChildren(loadFailed(hydrateHome));
  }
  listings.removeAttribute("aria-busy");
}

function showCategory(category, categories) {
  const set = (selector, text) => {
    const node = document.querySelector(selector);
    if (node) node.textContent = text;
  };
  document.title = `${category.title} — Zvro Services`;
  set(".category-page h1", category.title);
  set(".category-subtitle", category.description || "");
  set(".breadcrumb [aria-current]", category.title);
  set(".listing-head h2", `${category.title} products`);
  set(".listing-head span", plural(category.products.length, "product", "products"));
  const cover = document.querySelector(".category-cover img");
  if (cover) {
    const image = artwork(category.imageUrl, category.slug, false);
    image.id = cover.id;
    if (image.getAttribute("src") !== cover.getAttribute("src")) cover.replaceWith(image);
  }
  const others = categories.filter((item) => item.slug !== category.slug);
  const list = document.querySelector(".other-list");
  if (list) {
    list.replaceChildren(...others.map((item) => {
      const link = el("a", "other-category", artwork(item.imageUrl, item.slug),
        el("span", "", el("strong", "", item.title), el("small", "", item.description || "")));
      link.href = categoryHref(item.slug);
      return link;
    }));
    list.closest(".other-categories").hidden = !others.length;
  }
}

async function hydrateCategoryPage() {
  const area = document.querySelector("#category-products");
  if (!area) return;
  const slug = document.body.dataset.categorySlug || new URLSearchParams(location.search).get("slug");
  const browse = el("a", "button", "Browse categories");
  browse.href = "/#products";
  if (!slug) {
    area.replaceChildren(emptyListing("No category selected", "Choose one of the categories to see its products.", browse));
    return;
  }
  area.setAttribute("aria-busy", "true");
  area.replaceChildren(skeletonGrid(3));
  try {
    const { categories } = await loadCatalog();
    const category = categories.find((item) => item.slug === slug);
    if (!category) {
      area.replaceChildren(emptyListing("This category isn’t available", "It may have been renamed or removed.", browse));
      return;
    }
    showCategory(category, categories);
    area.replaceChildren(category.products.length
      ? listingGrid(category.products.map((product) => createProductCard(product, category)))
      : emptyListing(`No ${category.title} products yet`, "New products show up here as soon as they are added.", discordLink("Ask on Discord", "button secondary")));
  } catch {
    area.replaceChildren(loadFailed(hydrateCategoryPage));
  } finally {
    area.removeAttribute("aria-busy");
  }
}

function showCancelledNotice() {
  if (new URLSearchParams(location.search).get("checkout") !== "cancelled") return;
  const notice = el("p", "store-note", "Checkout was cancelled. You can try again any time.");
  notice.setAttribute("role", "status");
  document.querySelector(".listing-head")?.after(notice);
}

/* Live status */

async function hydrateStatus() {
  const strip = document.querySelector("#status-strip");
  if (!strip) return;
  const show = (state, text, components = []) => {
    strip.dataset.state = state;
    strip.querySelector(".status-summary").replaceChildren(statusIcon(state), el("strong", "", text));
    strip.querySelector(".status-items").replaceChildren(...components.slice(0, 4).map((component) => el("li", "",
      statusIcon(component.state), el("span", "", component.name), el("span", "status-word", statusInfo(component.state).name))));
  };
  try {
    const response = await fetch("/api/status", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("Status unavailable");
    const status = await response.json();
    show(status.state, statusInfo(status.state).headline, status.components || []);
  } catch {
    show("unknown", "Live status isn’t available right now");
  }
}

/* Sign-in */

async function hydrateSignIn() {
  const links = document.querySelectorAll(".login-link");
  if (!links.length) return;
  if (import.meta.env.DEV) {
    links.forEach((link) => link.addEventListener("click", (event) => {
      if (!link.href.includes("/api/auth/")) return;
      event.preventDefault();
      window.alert("Discord sign-in is handled by Cloudflare Pages Functions, which this visual-only preview does not run. Start the Pages preview with npm run pages:dev after setting the Discord app credentials in your local Cloudflare settings.");
    }));
  }
  try {
    const response = await fetch("/api/auth/me", { headers: { accept: "application/json" } });
    if (!response.ok) return;
    const { user, emailSignIn } = await response.json();
    if (!user) {
      // With two ways to sign in, the account page asks which one.
      if (emailSignIn) links.forEach((link) => { link.href = "/account"; });
      return;
    }
    links.forEach((link) => {
      link.href = user.isAdmin ? "/admin/" : "/account";
      link.textContent = user.isAdmin ? "Dev page" : "My account";
      link.setAttribute("aria-label", `${link.textContent} for ${user.username}`);
    });
  } catch {
    // The sign-in link remains visible if the auth service is not configured.
  }
}

void hydrateHome();
void hydrateCategoryPage();
void hydrateStatus();
void hydrateSignIn();
showCancelledNotice();
