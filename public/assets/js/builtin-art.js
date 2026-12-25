// The store's own artwork. Database rows name these files by a fixed address, which browsers keep
// for hours. The build gives each file a new name when it changes, so use those names instead.
const categories = {
  r6: new URL("../img/categories/r6.svg", import.meta.url).href,
  rust: new URL("../img/categories/rust.svg", import.meta.url).href,
  hwid: new URL("../img/categories/hwid.svg", import.meta.url).href,
  default: new URL("../img/categories/default.svg", import.meta.url).href,
};

export const heroArt = new URL("../img/hero.svg", import.meta.url).href;
export const categoryArt = (slug) => (Object.hasOwn(categories, slug) ? categories[slug] : categories.default);
/** The address to show for a picture from the API, or the category's own artwork when there is none. */
export function pictureUrl(url, slug) {
  const builtIn = /^\/assets\/img\/categories\/([a-z0-9]+)\.svg$/.exec(url || "");
  if (builtIn) return categoryArt(builtIn[1]);
  return url || categoryArt(slug);
}
