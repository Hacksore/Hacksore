import { defineMiddleware } from "astro:middleware";

function needsNvimIsolation(pathname: string): boolean {
  return (
    pathname === "/nvim" ||
    pathname.startsWith("/nvim/") ||
    pathname === "/nvim-wasm" ||
    pathname.startsWith("/nvim-wasm/")
  );
}

/**
 * Neovim's browser WASM build needs SharedArrayBuffer, which requires
 * cross-origin isolation on the top-level document that creates the SAB.
 * Nested iframes cannot be isolated unless the parent is too — so /nvim
 * itself is the isolated editor page.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();

  if (needsNvimIsolation(context.url.pathname)) {
    response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    response.headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  }

  return response;
});
