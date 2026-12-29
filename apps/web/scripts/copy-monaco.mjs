import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Monaco is loaded from same-origin static files instead of a CDN, so the
// workspace still works offline, behind firewalls and in self-hosted setups.
const require = createRequire(import.meta.url);
// `monaco-editor/package.json` is not exported, so resolve its CommonJS entry
// (`min/vs/index.js`) and walk up to the package root.
const monacoRoot = path.resolve(path.dirname(require.resolve("monaco-editor")), "../..");
const source = path.resolve(monacoRoot, "min/vs");
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.resolve(webRoot, "public/monaco/vs");

if (!existsSync(source)) {
  throw new Error(`Could not find Monaco assets at ${source}`);
}

rmSync(destination, { recursive: true, force: true });
mkdirSync(path.dirname(destination), { recursive: true });
cpSync(source, destination, { recursive: true });

console.log(`[web] Copied Monaco assets to ${path.relative(webRoot, destination)}`);
