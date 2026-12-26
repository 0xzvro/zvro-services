import { BUILT_IN, escapeHtml, footerColumnsHtml, fullSite, headerLinksHtml, pictureAddress, questionsHtml, richHtml, stepsHtml } from "../public/assets/js/site-content.js";
import { freshPage, readPage } from "./_page.js";
import { siteUrl } from "./_shared.js";
import { savedSite } from "./_site.js";

const SUFFIX = ` — ${BUILT_IN.header.name}`;
// The pages whose tab name and heading can be changed, by address.
const NAMED_PAGES = { "/status": "status", "/account": "account", "/cart": "cart" };

/**
 * Puts what was saved on the Dev page into every page before it is sent, so visitors never see the
 * original text first. public/_routes.json keeps pictures, styles and scripts from coming through here.
 */
export async function onRequest(context) {
  const { request, env, next, data } = context;
  const { pathname } = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method) || pathname.startsWith("/api/") || /\.(?!html$)\w+$/.test(pathname)) return next();

  let saved = null;
  try { saved = await savedSite(env); } catch { /* Without the database, the original storefront is shown. */ }
  if (!saved) return next();
  data.site = fullSite(saved); // describePage() in _page.js needs the store name.
  const page = await readPage(context);
  if (!/^text\/html/.test(page.headers.get("content-type") || "")) return page;
  const path = pathname.replace(/\/+$/, "") || "/";
  return freshPage(dress(page, data.site, path, saved.card && siteUrl(env, request) + pictureAddress(saved.card)));
}

/** sharePicture is the drawing of the home page for shared links, if there is one yet. */
function dress(page, site, path, sharePicture) {
  const { tab, header, home, buying, questions, footer, pages } = site;
  const words = (value) => ({ element: (node) => { node.setInnerContent(value); } }); // escapes the text
  const html = (value) => ({ element: (node) => { node.setInnerContent(value, { html: true }); } }); // for HTML from site-content.js
  const set = (values) => ({ element: (node) => { for (const [name, value] of Object.entries(values)) node.setAttribute(name, String(value)); } });
  const drop = { element: (node) => { node.remove(); } };
  const rewriter = new HTMLRewriter();

  /* Browser tab, search engines and link previews */
  const named = NAMED_PAGES[path];
  if (path === "/") {
    // A shared link shows the headline and paragraph instead, from functions/index.js.
    rewriter.on("title", words(tab.title)).on('meta[name="description"]', set({ content: tab.description }));
  } else if (named) {
    rewriter
      .on("title", words(`${pages[`${named}Tab`]} — ${header.name}`))
      .on('meta[property="og:title"]', set({ content: pages[`${named}Tab`] }))
      .on('meta[name="description"], meta[property="og:description"]', set({ content: `Live service status for ${header.name}.` }))
      .on("main h1", words(pages[`${named}Heading`]));
  } else {
    let title = "";
    rewriter.on("title", { text: (chunk) => {
      title += chunk.text;
      if (!chunk.lastInTextNode) { chunk.remove(); return; }
      // The text is still escaped here, the way the page has it.
      chunk.replace(title.endsWith(SUFFIX) ? `${title.slice(0, -SUFFIX.length)} — ${escapeHtml(header.name)}` : title, { html: true });
    } });
  }
  rewriter.on('meta[property="og:site_name"]', set({ content: header.name }));
  if (tab.icon) rewriter.on('link[rel="icon"]', set({ href: pictureAddress(tab.icon), type: "image/png" }));
  if (sharePicture) {
    rewriter.on('meta[property="og:image"]', { element: (node) => {
      // Products and categories with their own picture keep it.
      if (node.getAttribute("content").endsWith("/assets/img/social.png")) node.setAttribute("content", sharePicture);
    } });
  }

  /* Header and footer */
  rewriter
    .on(".brand span", words(header.name))
    .on(".site-nav-links", html(headerLinksHtml(site, path)))
    .on(".login-link", words(header.signIn))
    .on(".discord-button", set({ "aria-label": `Join ${header.name} on Discord` }))
    .on(`a[href="${BUILT_IN.header.discord}"]`, set({ href: header.discord }))
    .on(".site-footer-main > nav", drop)
    .on(".site-footer-about", { element: (node) => { node.after(footerColumnsHtml(site), { html: true }); } })
    .on(".site-footer-about p", footer.about ? html(richHtml(site, footer.about)) : drop)
    .on(".copyright", footer.copyright ? words(footer.copyright) : drop);
  if (header.logo) rewriter.on(".brand img", set({ src: pictureAddress(header.logo), width: header.logo.width, height: header.logo.height }));
  if (path !== "/") return rewriter.transform(page);

  /* Home page, below its top section, which functions/index.js handles */
  rewriter.on("#categories-title", words(home.categories)).on("#listings-title", words(home.products));
  if (buying.show && buying.steps.length) rewriter.on("#how-title", words(buying.title)).on(".buy-steps", html(stepsHtml(site)));
  else rewriter.on("#how-it-works", drop);
  if (questions.show && questions.items.length) {
    rewriter.on("#questions-title", words(questions.title)).on(".question-list", html(questionsHtml(site)))
      .on(".questions-intro p", questions.intro ? html(richHtml(site, questions.intro)) : drop);
  } else rewriter.on(".questions", drop);
  return rewriter.transform(page);
}
