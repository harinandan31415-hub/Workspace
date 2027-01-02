import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

const manifest = JSON.parse(await readFile("extension/manifest.json", "utf8"));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const failures = [];

if (manifest.manifest_version !== 3) failures.push("Manifest V3 is required.");
const permissions = [...(manifest.permissions || [])].sort();
if (permissions.join(",") !== "activeTab,scripting") failures.push("Unexpected Chrome permissions: " + permissions.join(","));
if (manifest.host_permissions) failures.push("Host permissions must not be declared.");
if (manifest.optional_permissions?.length) failures.push("Optional permissions are not currently justified.");
if (manifest.content_security_policy?.extension_pages !== "script-src 'self'; object-src 'self'") {
  failures.push("The extension page CSP must prohibit remote executable code.");
}
if (pkg.dependencies?.pdfmake !== "0.3.16") failures.push("pdfmake must remain pinned to the reviewed version.");
if (Object.keys(pkg.dependencies || {}).join(",") !== "pdfmake") failures.push("Unexpected production dependencies.");

const forbidden = [
  [/\bfetch\s*\(/, "network fetch"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest"],
  [/\bWebSocket\b/, "WebSocket"],
  [/\bsendBeacon\b/, "beacon requests"],
  [/\b(localStorage|sessionStorage|indexedDB)\b/, "persistent web storage"],
  [/chrome\.storage\b/, "Chrome storage"],
  [/console\.(log|info|warn|error)\s*\(/, "console output"],
  [/\b(innerHTML|outerHTML|insertAdjacentHTML)\b/, "unsafe HTML rendering"],
  [/https?:\/\/(?!www\.w3\.org|schema\.org)/i, "hard-coded remote URL in runtime source"]
];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else if (/\.(js|mjs|html)$/i.test(entry.name)) files.push(full);
  }
  return files;
}

for (const directory of ["src", "extension"]) {
  for (const file of await walk(directory)) {
    const content = await readFile(file, "utf8");
    for (const [pattern, description] of forbidden) {
      if (pattern.test(content)) failures.push(relative(".", file) + ": forbidden " + description);
    }
  }
}

if (failures.length) {
  process.stderr.write("Source security audit failed:\n- " + failures.join("\n- ") + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("Source security audit passed: MV3, activeTab+scripting only, no remote code, network primitives, persistent content storage, console output, or unsafe HTML rendering.\n");
}