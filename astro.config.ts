import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, envField } from "astro/config";

export default defineConfig({
  site: "https://seanboult.dev",
  prefetch: true,
  output: "server",
  compressHTML: true,
  vite: {
    plugins: [
      tailwindcss(),
      {
        name: "nvim-wasm-coop-coep",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const url = req.url?.split("?")[0] ?? "";
            if (
              url === "/nvim" ||
              url.startsWith("/nvim/") ||
              url === "/nvim-wasm" ||
              url.startsWith("/nvim-wasm/")
            ) {
              res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
              res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
              res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
            }
            next();
          });
        },
      },
    ],
    build: {
      // Disabled: page-specific CSS chunks (e.g. cape.CasOR9cR.css) were 404ing on Vercel.
      // Single CSS bundle avoids the issue with outputDirectory/dist path mismatch.
      cssCodeSplit: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{ name: "three", test: /[\\/]node_modules[\\/]three[\\/]/ }],
          },
        },
      },
    },
  },
  env: {
    schema: {
      R2_BUCKET_NAME: envField.string({ context: "server", access: "secret" }),
      R2_PUBLIC_URL: envField.string({ context: "server", access: "secret" }),
      R2_ACCOUNT_ID: envField.string({ context: "server", access: "secret" }),
      R2_ACCESS_KEY_ID: envField.string({ context: "server", access: "secret" }),
      R2_SECRET_ACCESS_KEY: envField.string({ context: "server", access: "secret" }),
      DEVTO_TOKEN: envField.string({ context: "server", access: "secret" }),
    }
  },
  integrations: [
    react(),
    mdx(),
    sitemap({
      filter: (page) => page !== "https://hacksore.com/404/",
    }),
  ],
  adapter: vercel(),
});
