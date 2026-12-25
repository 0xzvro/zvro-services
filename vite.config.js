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
  },
};

export default defineConfig({
  root: "public",
  publicDir: false,
  plugins: [sharedLayout, fixedPathImages],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve("public/index.html"),
        status: resolve("public/status.html"),
        account: resolve("public/account.html"),
        cart: resolve("public/cart.html"),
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
