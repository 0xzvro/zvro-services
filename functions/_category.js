import { describePage, freshPage, missingPage, nameOfStore, readPage } from "./_page.js";
import { mediaUrl } from "./_shared.js";

// These have their own page. Every other category uses /category?slug=…
const BUILT_IN = ["r6", "rust", "hwid"];
export const categoryPath = (slug) => (BUILT_IN.includes(slug) ? `/categories/${slug}` : `/category?slug=${encodeURIComponent(slug)}`);

/** A category page with its saved name, description and picture for link previews. */
export async function categoryPage(context, slug) {
  const page = await readPage(context);
  if (!page.ok || !slug) return page;
  let category;
  try {
    category = await context.env.DB.prepare("SELECT * FROM categories WHERE slug = ? AND is_active = 1").bind(slug).first();
  } catch { return page; } // Without the database, the page's script says what is wrong.
  if (!category) return missingPage(page);
  return freshPage(describePage(context, page, {
    title: category.title,
    description: category.description ? `${category.title}: ${category.description}. Products and prices from ${nameOfStore(context)}.` : `${category.title} products and prices from ${nameOfStore(context)}.`,
    path: categoryPath(category.slug),
    imageUrl: category.image_key ? mediaUrl(category.image_key) : "",
  }));
}
