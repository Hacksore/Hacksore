#!/usr/bin/env node
import { execFile } from "node:child_process";
/**
 * Download Neovim's official nightly WASM browser demo into public/nvim-wasm/.
 * Binaries are intentionally not committed — run before build / local /nvim use.
 */
import { createWriteStream, existsSync } from "node:fs";
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "nvim-wasm");
const ZIP_URL =
  process.env.NVIM_WASM_URL ??
  "https://github.com/neovim/neovim/releases/download/nightly/nvim-wasm-emscripten.zip";
const MSGPACKR_URL = "https://cdn.jsdelivr.net/npm/msgpackr/dist/index.js";

const KEEP_FILES = new Set([
  "nvim-worker.js",
  "nvim.js",
  "nvim.wasm",
  "nvim.data",
  "app.js",
  "rpc.js",
  "msgpack.js",
  "msgpackrpc.js",
  "style.css",
]);

async function download(url, dest) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download ${url}: ${res.status} ${res.statusText}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

async function extractZip(zipPath, destDir) {
  // Prefer system unzip — Node has no built-in zip extractor.
  await execFileAsync("unzip", ["-o", zipPath, "-d", destDir]);
}

async function patchAppWorkerPath(appPath) {
  let appSrc = await readFile(appPath, "utf8");
  if (!appSrc.includes('new WorkerTransport("/nvim-wasm/nvim-worker.js"')) {
    const patched = appSrc.replace(
      'new WorkerTransport("nvim-worker.js"',
      'new WorkerTransport("/nvim-wasm/nvim-worker.js"',
    );
    if (patched === appSrc) {
      throw new Error("Failed to patch Worker path in app.js — upstream demo changed?");
    }
    appSrc = patched;
  }

  // Smaller default grid so messages / statusline fit under the site chrome.
  appSrc = appSrc
    .replace(/cols:\s*120,\s*rows:\s*40/, "cols: 100,\n    rows: 28")
    .replace(/new UiState\(\s*120,\s*40\s*\)/, "new UiState(100, 28)")
    .replace(
      /nvim_ui_attach",\s*\[\s*110,\s*40,/,
      'nvim_ui_attach", [\n          100,\n          28,',
    );

  await writeFile(appPath, appSrc);
}

function shellHtml() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>nvim.wasm</title>
    <link rel="stylesheet" href="style.css" />
    <style>
      html,
      body {
        height: 100%;
        margin: 0;
        background: #050912;
        color: #dfe5f1;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }

      #shell {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 100dvh;
        box-sizing: border-box;
        padding: 8px;
        gap: 8px;
      }

      #bar {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        font-size: 12px;
        color: #9aa7bd;
      }

      #status {
        color: #7ddea5;
      }

      #grid {
        flex: 1;
        font-size: 14px;
        line-height: 1.35;
        white-space: pre;
        background: #050912;
        color: #dfe5f1;
        border: 1px solid #2a3346;
        border-radius: 8px;
        padding: 8px;
        outline: none;
        overflow: auto;
        min-height: 0;
      }

      #grid:focus {
        border-color: #5ad1ff;
      }

      .cursor {
        outline: 1px solid currentColor;
      }

      #compat {
        display: none;
        max-width: 42rem;
        margin: 2rem auto;
        padding: 1.25rem 1.5rem;
        border: 1px solid #2a3346;
        border-radius: 10px;
        background: #0b1220;
        line-height: 1.5;
      }

      #compat h1 {
        margin: 0 0 0.75rem;
        font-size: 1.1rem;
        color: #fff;
      }

      #compat ul {
        margin: 0.75rem 0 0;
        padding-left: 1.2rem;
      }

      #compat code {
        color: #5ad1ff;
      }
    </style>
  </head>
  <body>
    <div id="compat" role="alert">
      <h1>This browser can’t run nvim.wasm yet</h1>
      <p id="compat-reason"></p>
      <ul>
        <li>Chrome / Edge 137+ — works out of the box</li>
        <li>Firefox 152+ — works out of the box</li>
        <li>Safari — not supported yet (no JSPI)</li>
      </ul>
      <p>
        Stock Neovim via the official
        <a href="https://github.com/neovim/neovim/releases/tag/nightly">nightly WASM build</a>.
        SharedArrayBuffer also needs COOP/COEP isolation on this origin.
      </p>
    </div>

    <div id="shell">
      <div id="bar">
        <span>nvim.wasm</span>
        <span id="status">checking browser…</span>
      </div>
      <div id="grid" role="application" tabindex="0" aria-label="Neovim grid"></div>
    </div>

    <script src="./msgpackr.js"></script>
    <script src="./msgpack.js"></script>
    <script src="./msgpackrpc.js"></script>
    <script src="./rpc.js"></script>
    <script>
      (function () {
        const statusEl = document.getElementById("status");
        const compat = document.getElementById("compat");
        const shell = document.getElementById("shell");
        const reasonEl = document.getElementById("compat-reason");

        const hasJspi =
          typeof WebAssembly !== "undefined" &&
          typeof WebAssembly.Suspending === "function" &&
          typeof WebAssembly.promising === "function";

        const problems = [];
        if (!hasJspi) {
          problems.push("WebAssembly JSPI (Suspending / promising) is missing.");
        }
        if (typeof SharedArrayBuffer === "undefined") {
          problems.push("SharedArrayBuffer is unavailable.");
        }
        if (!crossOriginIsolated) {
          problems.push(
            "Page is not cross-origin isolated (need COOP/COEP headers).",
          );
        }

        if (problems.length) {
          shell.style.display = "none";
          compat.style.display = "block";
          reasonEl.textContent = problems.join(" ");
          statusEl.textContent = "unsupported browser";
          return;
        }

        const boot = document.createElement("script");
        boot.src = "./app.js";
        document.body.appendChild(boot);
      })();
    </script>
  </body>
</html>
`;
}

async function main() {
  const force = process.argv.includes("--force");
  const stampPath = path.join(OUT_DIR, ".fetched.json");

  if (!force && existsSync(path.join(OUT_DIR, "nvim.wasm")) && existsSync(path.join(OUT_DIR, "nvim.data"))) {
    console.log(`nvim-wasm already present in ${OUT_DIR} (pass --force to re-fetch)`);
    // Always refresh the HTML shell + worker path patch so local edits stick.
    await patchAppWorkerPath(path.join(OUT_DIR, "app.js"));
    await writeFile(path.join(OUT_DIR, "index.html"), shellHtml());
    return;
  }

  const tmpDir = path.join(ROOT, ".tmp-nvim-wasm");
  await rm(tmpDir, { recursive: true, force: true });
  await mkdir(tmpDir, { recursive: true });
  await mkdir(OUT_DIR, { recursive: true });

  const zipPath = path.join(tmpDir, "nvim-wasm-emscripten.zip");
  console.log(`Downloading ${ZIP_URL}`);
  await download(ZIP_URL, zipPath);

  const extractDir = path.join(tmpDir, "extracted");
  await mkdir(extractDir, { recursive: true });
  console.log("Extracting…");
  await extractZip(zipPath, extractDir);

  // Wipe previous payload but keep the directory.
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  for (const name of KEEP_FILES) {
    const src = path.join(extractDir, name);
    if (!existsSync(src)) {
      throw new Error(`Expected ${name} in WASM zip`);
    }
    const dest = path.join(OUT_DIR, name);
    await copyFile(src, dest);
    if (name.endsWith(".wasm")) {
      await chmod(dest, 0o644);
    }
  }

  console.log(`Fetching msgpackr from ${MSGPACKR_URL}`);
  await download(MSGPACKR_URL, path.join(OUT_DIR, "msgpackr.js"));

  // /nvim is the public URL; patch the worker path so app.js works outside /nvim-wasm/.
  await patchAppWorkerPath(path.join(OUT_DIR, "app.js"));

  await writeFile(path.join(OUT_DIR, "index.html"), shellHtml());
  await writeFile(
    stampPath,
    JSON.stringify(
      {
        fetchedAt: new Date().toISOString(),
        source: ZIP_URL,
      },
      null,
      2,
    ),
  );

  await rm(tmpDir, { recursive: true, force: true });
  console.log(`Wrote stock Neovim WASM demo to ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
