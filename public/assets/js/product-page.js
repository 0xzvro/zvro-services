// /product?slug=... shows one product from the store catalog.
import { LICENSES } from "./licenses.js";
import { STORE_NAME } from "./site.js";
import { saleBlock, statusBadge } from "./statuses.js";
import { artwork, buyArea, categoryHref, createProductCard, el, emptyListing, formatMoney, listingGrid, loadCatalog, loadFailed } from "./storefront.js";

const RELATED_LIMIT = 3;
const area = document.querySelector("#product");

function link(href, className, label) {
  const node = el("a", className, label);
  node.href = href;
  return node;
}

function breadcrumb(category, product) {
  const current = el("li", "", product.title);
  current.setAttribute("aria-current", "page");
  const nav = el("nav", "breadcrumb", el("ol", "",
    el("li", "", link("/", "", "Store")), el("li", "", link(categoryHref(category.slug), "", category.title)), current));
  nav.setAttribute("aria-label", "Breadcrumb");
  return nav;
}

function skeleton() {
  const box = el("div", "product-layout",
    el("div", "product-art skeleton"),
    el("div", "product-buy is-loading", el("span", "skeleton line-title"), el("span", "skeleton line-text"), el("span", "skeleton line-buy")));
  box.setAttribute("aria-hidden", "true");
  return box;
}

/** What the customer gets and how it reaches them, from the product's delivery setup on the Dev page. */
function facts({ delivery = {} }, payments) {
  const { key, download } = delivery;
  const gets = key && download ? "A key and a download" : key ? "A key" : download ? "A download" : "";
  const rows = [
    ["You get", gets ? `${gets}, on your account as soon as the payment is confirmed` : "Delivered by hand after you pay. It shows up on your account"],
    ...(payments ? [["Pay with", payments]] : []),
    ["Sign in with", "Discord or your email"],
  ];
  return el("dl", "product-facts", ...rows.map(([term, value]) => el("div", "", el("dt", "", term), el("dd", "", value))));
}

/** Left out while the product's status keeps it off sale, so "In stock" never sits above a button that can't be used. */
function stockLine(product, { soldOut } = product) {
  if (saleBlock(product.status)) return "";
  const stock = el("p", "product-stock", soldOut ? "Out of stock" : "In stock");
  stock.dataset.stock = soldOut ? "out" : "in";
  return stock;
}

/** The license lengths to choose from. Choosing one shows its price, stock and button below. */
function licensePicker(product) {
  const result = el("div", "license-result");
  const show = (item) => result.replaceChildren(stockLine(product, item), buyArea(product, item));
  const first = product.licenses.find((item) => !item.soldOut) || product.licenses[0];
  const options = product.licenses.map((item) => {
    const input = el("input");
    Object.assign(input, { type: "radio", name: "license", value: item.license, checked: item === first });
    // Going back to this page can restore an earlier choice without a change event.
    input.autocomplete = "off";
    input.addEventListener("change", () => show(item));
    const name = el("span", "license-name", LICENSES[item.license]);
    if (item.soldOut) name.append(el("small", "", "Out of stock"));
    return el("label", "license-option", input, name, el("span", "license-price", formatMoney(item.priceCents, product.currency)));
  });
  show(first);
  return [el("fieldset", "license-picker", el("legend", "", "License length"), ...options), result];
}

function showProduct(product, category, payments) {
  document.title = `${product.title} — ${STORE_NAME}`;
  if (product.description) document.querySelector('meta[name="description"]').content = product.description.slice(0, 160);

  const panel = el("div", "product-buy listing-content", el("h1", "", product.title), statusBadge(product.status));
  if (product.licenses?.length) panel.append(...licensePicker(product));
  else panel.append(...(Number(product.priceCents) > 0 ? [stockLine(product)] : []), buyArea(product));
  if (Number(product.priceCents) > 0) panel.append(facts(product, payments));

  const about = el("section", "product-about", el("h2", "", "About this product"),
    el("p", "", product.description || "No description has been added yet. Ask on Discord if you want to know more."));

  const related = category.products.filter((item) => item.id !== product.id).slice(0, RELATED_LIMIT);
  area.replaceChildren(breadcrumb(category, product),
    el("div", "product-layout", el("div", "product-art", artwork(product.imageUrl, category.slug, false)), panel, about));
  if (related.length) {
    area.append(el("section", "product-related",
      el("div", "section-head", el("h2", "", `More in ${category.title}`), link(categoryHref(category.slug), "text-link", `See all ${category.title}`)),
      listingGrid(related.map((item) => createProductCard(item, category)))));
  }
}

// Empty and error messages stand in for the whole page, so their heading is the page's h1.
function showMessage(box) {
  const title = box.querySelector("h3");
  title.replaceWith(el("h1", "", title.textContent));
  area.replaceChildren(box);
}

async function hydrateProduct() {
  const slug = new URLSearchParams(location.search).get("slug");
  const browse = () => link("/#products", "button", "Browse the store");
  if (!slug) {
    showMessage(emptyListing("No product selected", "Choose a product in the store to see its details.", browse()));
    return;
  }
  area.setAttribute("aria-busy", "true");
  area.replaceChildren(skeleton());
  try {
    const { categories, payments } = await loadCatalog();
    const category = categories.find((item) => item.products.some((product) => product.slug === slug));
    if (category) showProduct(category.products.find((product) => product.slug === slug), category, payments);
    else showMessage(emptyListing("This product isn’t available", "It may have been renamed or taken off the store.", browse()));
  } catch {
    showMessage(loadFailed(hydrateProduct));
  } finally {
    area.removeAttribute("aria-busy");
  }
}

void hydrateProduct();
