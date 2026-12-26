import { savedHero } from "./_hero.js";
import { freshPage, readPage } from "./_page.js";

// Long headlines, and long words, get a smaller size. Same rule as assets/js/admin-home.js.
const isLong = (title) => title.length > 36 || /\S{10,}/.test(title);

/** Puts the saved top section into the home page before it is sent, so visitors never see the old text first. */
export async function onRequestGet(context) {
  const { env } = context;
  const page = await readPage(context);

  let hero = null;
  try { hero = await savedHero(env); } catch { /* Without the database, the built-in section is shown. */ }
  if (!hero || !page.ok) return page;

  const response = new HTMLRewriter()
    // Shared links read like the page itself.
    .on('meta[property="og:title"]', { element: (node) => { node.setAttribute("content", hero.title); } })
    .on('meta[property="og:description"]', { element: (node) => { if (hero.lede) node.setAttribute("content", hero.lede); else node.remove(); } })
    // setInnerContent escapes the text, so saved content can never become markup.
    .on("#hero-title", { element: (node) => {
      node.setInnerContent(hero.title);
      if (isLong(hero.title)) node.setAttribute("class", "is-long");
    } })
    .on(".hero-lede", { element: (node) => { if (hero.lede) node.setInnerContent(hero.lede); else node.remove(); } })
    .on(".hero-action", { element: (node) => { node.setInnerContent(hero.buttonLabel); } })
    .on(".hero-art", {
      element: (node) => {
        if (!hero.imageUrl) return;
        node.setAttribute("src", hero.imageUrl);
        node.setAttribute("class", "hero-art is-custom");
        for (const [name, size] of [["width", hero.imageWidth], ["height", hero.imageHeight]]) {
          if (size) node.setAttribute(name, String(size)); else node.removeAttribute(name);
        }
      },
    })
    .transform(page);
  return freshPage(response);
}
