const formatMoney = (cents, currency = "usd") => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(Number(cents || 0) / 100);
  } catch {
    return `$${(Number(cents || 0) / 100).toFixed(2)}`;
  }
};

const categoryHref = (slug) => {
  if (["r6", "rust", "hwid"].includes(slug)) return `./categories/${slug}.html`;
  return `./category.html?slug=${encodeURIComponent(slug)}`;
};

function createCategoryCard(category, index) {
  const link = document.createElement("a");
  link.className = "product-card";
  link.href = categoryHref(category.slug);
  const art = document.createElement("div");
  art.className = "product-art";
  const image = document.createElement("img");
  image.src = category.imageUrl || "/assets/img/categories/r6.svg";
  image.alt = "";
  const label = document.createElement("span");
  label.className = "art-index";
  label.textContent = `${String(index + 1).padStart(2, "0")} / CATEGORY`;
  const open = document.createElement("span");
  open.className = "art-open";
  open.textContent = "↗";
  open.setAttribute("aria-hidden", "true");
  art.append(image, label, open);
  const info = document.createElement("div");
  info.className = "product-info";
  const copy = document.createElement("div");
  const sub = document.createElement("small");
  sub.textContent = category.description || "CATEGORY";
  const title = document.createElement("h2");
  title.textContent = category.title;
  copy.append(sub, title);
  const action = document.createElement("span");
  action.className = "card-action";
  action.innerHTML = "View category <b aria-hidden=\"true\">→</b>";
  info.append(copy, action);
  link.append(art, info);
  return link;
}

function createProductCard(product) {
  const card = document.createElement("article");
  card.className = "listing-card";
  const image = document.createElement("img");
  image.className = "listing-image";
  image.src = product.imageUrl || "/assets/img/categories/r6.svg";
  image.alt = "";
  const content = document.createElement("div");
  content.className = "listing-content";
  const title = document.createElement("h3");
  title.textContent = product.title;
  const description = document.createElement("p");
  description.textContent = product.description || "";
  const price = document.createElement("strong");
  price.className = "listing-price";
  price.textContent = Number(product.priceCents) > 0 ? formatMoney(product.priceCents, product.currency) : "Price to be announced";
  const checkout = document.createElement("button");
  checkout.type = "button";
  checkout.className = "checkout-button";
  checkout.dataset.checkoutId = product.id;
  checkout.disabled = Number(product.priceCents) <= 0;
  checkout.textContent = checkout.disabled ? "Unavailable" : "Checkout ↗";
  content.append(title, description, price, checkout);
  card.append(image, content);
  return card;
}

async function loadCatalog() {
  const response = await fetch("/api/catalog", { headers: { accept: "application/json" } });
  if (!response.ok) return null;
  return response.json();
}

async function hydrateCategoryGrid() {
  const grid = document.querySelector("#products .product-grid");
  if (!grid) return;
  try {
    const catalog = await loadCatalog();
    if (!catalog?.categories) return;
    grid.replaceChildren(...catalog.categories.map(createCategoryCard));
    const count = document.querySelector(".catalog-count strong");
    if (count) count.textContent = String(catalog.categories.length).padStart(2, "0");
    const results = document.querySelector(".results-count");
    if (results) results.textContent = `${catalog.categories.length} categories`;
  } catch {
    // Keep the bundled starter categories visible when the database is not connected.
  }
}

async function hydrateCategoryPage() {
  const slug = document.body.dataset.categorySlug || new URLSearchParams(location.search).get("slug");
  if (!slug) return;
  try {
    const catalog = await loadCatalog();
    const category = catalog?.categories?.find((item) => item.slug === slug);
    if (!category) return;
    document.title = `${category.title} — Zvro Services`;
    const heading = document.querySelector(".category-page h1");
    if (heading) heading.textContent = category.title;
    const subtitle = document.querySelector(".category-subtitle");
    if (subtitle) subtitle.textContent = category.description;
    const image = document.querySelector(".category-cover img");
    if (image && category.imageUrl) image.src = category.imageUrl;
    const listingHeading = document.querySelector(".listing-head h2");
    if (listingHeading) listingHeading.textContent = `${category.title} products`;
    const count = document.querySelector(".listing-head span");
    if (count) count.textContent = `${category.products.length} ${category.products.length === 1 ? "listing" : "listings"}`;
    const empty = document.querySelector(".empty-listing");
    if (category.products.length && empty) {
      const grid = document.createElement("div");
      grid.className = "listing-grid";
      grid.append(...category.products.map(createProductCard));
      empty.replaceWith(grid);
    } else if (!category.products.length && empty) {
      empty.querySelector("p").textContent = `There are no ${category.title} products listed yet. Check back when the catalog is updated.`;
    }
    const crumb = document.querySelector("#category-breadcrumb");
    if (crumb) crumb.textContent = category.title;
    const label = document.querySelector("#category-label");
    if (label) label.textContent = `${category.title.toUpperCase()} / CATEGORY`;
    const listingTitle = document.querySelector("#category-listing-title");
    if (listingTitle) listingTitle.textContent = `${category.title} products`;
    const categoryCount = document.querySelector("#category-count");
    if (categoryCount) categoryCount.textContent = `${category.products.length} ${category.products.length === 1 ? "listing" : "listings"}`;
    if (new URLSearchParams(location.search).get("checkout") === "cancelled") {
      const notice = document.createElement("p");
      notice.className = "admin-message";
      notice.textContent = "Checkout was cancelled. You can try again any time.";
      document.querySelector(".listing-head")?.after(notice);
    }
  } catch {
    const empty = document.querySelector(".empty-listing");
    const message = empty?.querySelector("p");
    if (message) message.textContent = "The catalog database is not connected yet.";
  }
}

async function hydrateSignIn() {
  const links = document.querySelectorAll(".login-link");
  if (!links.length) return;
  if (import.meta.env.DEV) {
    links.forEach((link) => link.addEventListener("click", (event) => {
      event.preventDefault();
      window.alert("Discord sign-in is handled by Cloudflare Pages Functions, which this visual-only preview does not run. Start the Pages preview with npm run pages:dev after setting the Discord app credentials in your local Cloudflare settings.");
    }));
  }
  try {
    const response = await fetch("/api/auth/me", { headers: { accept: "application/json" } });
    if (!response.ok) return;
    const { user } = await response.json();
    if (!user) return;
    links.forEach((link) => {
      link.href = user.isAdmin ? "/admin/" : "/account.html";
      link.textContent = user.isAdmin ? "Dev page" : "My account";
      link.setAttribute("aria-label", `${link.textContent} for ${user.username}`);
    });
  } catch {
    // The sign-in link remains visible if the auth service is not configured.
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-checkout-id]");
  if (!button || button.disabled) return;
  button.disabled = true;
  const original = button.textContent;
  button.textContent = "Opening checkout…";
  try {
    const response = await fetch("/api/checkout", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ productId: button.dataset.checkoutId, quantity: 1 }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.url) throw new Error(payload.error || "Checkout is unavailable.");
    location.assign(payload.url);
  } catch (cause) {
    window.alert(cause.message || "Checkout is unavailable. Please try again later.");
    button.disabled = false;
    button.textContent = original;
  }
});

void hydrateCategoryGrid();
void hydrateCategoryPage();
void hydrateSignIn();
