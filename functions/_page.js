import { BUILT_IN } from "../public/assets/js/site-content.js";
import { siteUrl } from "./_shared.js";

/** The built page, always in full: its file can be unchanged while the saved content is not. */
export function readPage({ request, next }) {
  const headers = new Headers(request.headers);
  headers.delete("if-none-match");
  headers.delete("if-modified-since");
  return next(new Request(request, { headers }));
}

/** A page whose content comes from the database, so browsers have to ask again each time. */
export function freshPage(response, status = response.status) {
  const result = new Response(response.body, { status, headers: response.headers });
  result.headers.delete("etag");
  result.headers.delete("last-modified");
  result.headers.set("cache-control", "no-cache");
  return result;
}

const PICTURE = /\.(png|jpe?g|webp)$/i;

/** The store name in use. functions/_middleware.js fills data.site when the Dev page changed something. */
export const nameOfStore = ({ data }) => (data.site || BUILT_IN).header.name;

/**
 * Writes the name, description and picture into the page before it is sent. Discord and search
 * engines read them there, because they don't run the page's scripts.
 */
export function describePage(context, page, { title, description, path, imageUrl }) {
  const { request, env } = context;
  const site = siteUrl(env, request);
  const set = (attribute, value) => ({ element: (node) => { node.setAttribute(attribute, value); } });
  const rewriter = new HTMLRewriter()
    // setInnerContent and setAttribute escape the text, so saved content can never become markup.
    .on("title", { element: (node) => { node.setInnerContent(`${title} — ${nameOfStore(context)}`); } })
    .on('meta[property="og:title"]', set("content", title))
    .on('meta[name="description"], meta[property="og:description"]', set("content", description))
    .on('meta[property="og:url"]', set("content", site + path))
    .on('link[rel="canonical"]', set("href", site + path));
  // The line art is SVG, which link previews can't show. Those pages keep the store's own picture.
  if (PICTURE.test(imageUrl)) rewriter.on('meta[property="og:image"]', set("content", site + imageUrl));
  return rewriter.transform(page);
}

/** Sends the page as "not found". Its script still explains what happened. */
export const missingPage = (page) => freshPage(page, 404);
