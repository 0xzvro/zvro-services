import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: "public",
  publicDir: false,
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve("public/index.html"),
        status: resolve("public/status.html"),
        account: resolve("public/account.html"),
        category: resolve("public/category.html"),
        r6: resolve("public/categories/r6.html"),
        rust: resolve("public/categories/rust.html"),
        hwid: resolve("public/categories/hwid.html"),
        admin: resolve("public/admin/index.html"),
        checkoutSuccess: resolve("public/checkout/success.html"),
      },
    },
  },
});
