import { readFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(".");
const manifest = JSON.parse(await readFile(join(root, "extension/manifest.json"), "utf8"));
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const failures = [];

if (manifest.manifest_version !== 3) failures.push("Manifest V3 is required.");
const permissions = [...(manifest.permissions || [])].sort();
if (permissions.join(",") !== "activeTab,scripting") failures.push("Unexpected Chrome permissions: " + permissions.join(","));
if (manifest.host_permissions) failures.push("Host permissions must not be declared.");
if (manifest.content_security_policy?.extension_pages !== "script-src 'self'; object-src 'self'") {
  failures.push("The extension page CSP must prohibit remote executable code.");
}
if (Object.keys(pkg.dependencies || {}).join(",") !== "pdfmake") failures.push("Unexpected production dependency.");

const forbidden = [
  [/\\bfetch\\s*\\(/, "network fetch"],
  [/XMLHttpRequest/, "XMLHttpRequest"],
  [/WebSocket/, "WebSocket"],
  [/sendBeacon/, "beacon requests"],
  [/\\b(localStorage|sessionStorage|indexedDB)\\b/, "persistent web storage"],
  [/chrome\\.storage/, "Chrome storage"],
  [/console\\.(log|info|warn|error)/, "content-bearing or diagnostic console output"],
  [/\\b(innerHTML|outerHTML|insertAdjacentHTML)\\b/, "unsafe HTML rendering"]
];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const found = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await walk(full));
    else if (/\\.(js|mjs|html)$/.test(entry.name)) found.push(full);
  }
  return found;
}

for (const directory of ["src", "extension", "scripts"]) {
  for (const file of await walk(join(root, directory))) {
    const content = await readFile(file, "utf8");
    for (const [pattern, description] of forbidden) {
      if (pattern.test(content)) failures.push(file.replace(root + "/", "") + ": forbidden " + description);
    }
  }
}

if (failures.length) {
  process.stderr.write("Source security audit failed:\\n- " + failures.join("\\n- ") + "\\n");
  process.exitCode = 1;
} else {
  process.stdout.write("Source security audit passed: narrow manifest permissions, local-only source, no persistence or unsafe HTML rendering.\\n");
}