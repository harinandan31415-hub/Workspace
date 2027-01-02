import { mkdir, rm, copyFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const fromRoot = (...parts) => join(root, ...parts);
const dist = fromRoot("dist");
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await mkdir(fromRoot("dist", "vendor"), { recursive: true });
await mkdir(fromRoot("dist", "content"), { recursive: true });

// Copy only runtime extension assets. Keep the unbundled popup source out of dist.
for (const file of ["manifest.json", "popup.html", "popup.css"]) {
  await copyFile(fromRoot("extension", file), fromRoot("dist", file));
}

await build({
  entryPoints: [fromRoot("src", "content", "agent-entry.js")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  outfile: fromRoot("dist", "content", "agent.js"),
  sourcemap: false,
  minify: true
});

await build({
  entryPoints: [fromRoot("extension", "popup.js")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  outfile: fromRoot("dist", "popup.bundle.js"),
  sourcemap: false,
  minify: true
});

const packageJson = JSON.parse(await readFile(fromRoot("node_modules", "pdfmake", "package.json"), "utf8"));
if (packageJson.version !== "0.3.16") throw new Error("Unexpected pdfmake version. Expected 0.3.16.");
await copyFile(fromRoot("node_modules", "pdfmake", "build", "pdfmake.min.js"), fromRoot("dist", "vendor", "pdfmake.min.js"));
await copyFile(fromRoot("node_modules", "pdfmake", "build", "vfs_fonts.js"), fromRoot("dist", "vendor", "vfs_fonts.js"));
await copyFile(fromRoot("node_modules", "pdfmake", "LICENSE"), fromRoot("dist", "vendor", "pdfmake.LICENSE.txt"));
console.log("Built unpacked extension in dist/.");