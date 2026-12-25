import { defineConfig } from "vite";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Shared header and footer. Pages write:
//   <!-- header active="status" -->          highlights that nav link (store or status)
//   <!-- header section="store" -->          same, for a page inside that section
//   <!-- header logout="account-logout" -->  sign-out button with that id instead of the sign-in link
//   <!-- footer -->
const partial = (name) => readFileSync(resolve(`public/partials/${name}.html`), "utf8");
const attribute = (text, name) => text.match(new RegExp(`${name}="([\\w-]+)"`))?.[1];

const sharedLayout = {
  name: "shared-layout",
  configureServer(server) {
    server.watcher.on("change", (file) => {
      if (/[\\/]partials[\\/]/.test(file)) server.ws.send({ type: "full-reload" });
    });
  },
  transformIndexHtml: {
    order: "pre",
    handler: (html) => html
      .replace(/<!-- header\b(.*?)-->/, (_, options) => {
        const active = attribute(options, "active");
        const section = attribute(options, "section");
        const logout = attribute(options, "logout");
        const auth = logout
          ? `<button class="button secondary nav-auth" id="${logout}" type="button">Sign out</button>`
          : '<a class="button secondary nav-auth login-link" href="/api/auth/discord/start">Sign in</a>';
        return partial("header")
          .replace("<!-- auth -->", () => auth)
          .replace(`data-nav="${active}"`, `data-nav="${active}" aria-current="page"`)
          .replace(`data-nav="${section}"`, `data-nav="${section}" aria-current="true"`);
      })
      .replace(/<!-- footer -->/, () => partial("footer")),
  },
};

const SITE = "https://zvroservices.ink";
const head = (tag, attrs) => ({ tag, attrs, injectTo: "head" });

// What every page's head has in common: the main font early, and the title, text and picture that
// Discord and search engines show for a link. functions/_page.js replaces these for products and categories.
const sharedHead = {
  name: "shared-head",
  transformIndexHtml: {
    order: "pre",
    handler: (html, { path }) => {
      const title = html.match(/<title>(.*?)<\/title>/)[1].replace(/ — Zvro Services$/, "");
      const description = html.match(/<meta name="description" content="(.*?)">/)?.[1];
      const tags = [head("link", { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: "/assets/fonts/gyByhwUxId8gMEwcGFU.woff2" })];
      // Asks for the products before the scripts have loaded.
      if (/catalog\.css/.test(html) && !path.startsWith("/admin/")) tags.push(head("link", { rel: "preload", as: "fetch", crossorigin: "", href: "/api/catalog" }));
      if (/<meta name="robots" content="noindex">/.test(html)) return tags;
      const url = SITE + path.replace(/index\.html$/, "").replace(/\.html$/, "");
      const property = (name, content) => head("meta", { property: `og:${name}`, content });
      return [...tags, head("link", { rel: "canonical", href: url }),
        property("site_name", "Zvro Services"), property("type", "website"), property("url", url), property("title", title), property("description", description),
        property("image", `${SITE}/assets/img/social.png`), head("meta", { name: "twitter:card", content: "summary_large_image" })];
    },
  },
};

// Scripts and database rows point at these images by their plain path, so ship them
// without a hashed name as well.
const fixedPathImages = {
  name: "fixed-path-images",
  apply: "build",
  generateBundle() {
    for (const folder of ["assets/img", "assets/img/categories"]) {
      for (const file of readdirSync(resolve("public", folder), { withFileTypes: true })) {
        if (!file.isFile()) continue;
        this.emitFile({ type: "asset", fileName: `${folder}/${file.name}`, source: readFileSync(resolve("public", folder, file.name)) });
      }
    }
    for (const file of ["_headers", "robots.txt"]) {
      this.emitFile({ type: "asset", fileName: file, source: readFileSync(resolve("public", file)) });
    }
  },
};

export default defineConfig({
  root: "public",
  publicDir: false,
  plugins: [sharedLayout, sharedHead, fixedPathImages],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // Only files with a hashed name go here, because _headers lets browsers keep them for good.
    assetsDir: "assets/built",
    rollupOptions: {
      input: {
        home: resolve("public/index.html"),
        status: resolve("public/status.html"),
        account: resolve("public/account.html"),
        cart: resolve("public/cart.html"),
        notFound: resolve("public/404.html"),
        product: resolve("public/product.html"),
        category: resolve("public/category.html"),
        r6: resolve("public/categories/r6.html"),
        rust: resolve("public/categories/rust.html"),
        hwid: resolve("public/categories/hwid.html"),
        admin: resolve("public/admin/index.html"),
        checkoutCrypto: resolve("public/checkout/crypto.html"),
        checkoutSuccess: resolve("public/checkout/success.html"),
      },
    },
  },
});
