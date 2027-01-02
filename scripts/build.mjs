import { cp, mkdir, rm, copyFile, readFile } from "node:fs/promises";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const path = (value) => new URL(value, root);
const dist = path("dist/");
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(path("extension/"), dist, { recursive: true });
await mkdir(path("dist/vendor/"), { recursive: true });
await mkdir(path("dist/content/"), { recursive: true });

await build({
  entryPoints: [path("src/content/agent-entry.js").pathname],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  outfile: path("dist/content/agent.js").pathname,
  sourcemap: false,
  minify: true
});

const packageJson = JSON.parse(await readFile(path("node_modules/pdfmake/package.json"), "utf8"));
if (packageJson.version !== "0.3.16") {
  throw new Error("Unexpected pdfmake version. Expected 0.3.16.");
}
await copyFile(path("node_modules/pdfmake/build/pdfmake.min.js"), path("dist/vendor/pdfmake.min.js"));
await copyFile(path("node_modules/pdfmake/build/vfs_fonts.js"), path("dist/vendor/vfs_fonts.js"));
await copyFile(path("node_modules/pdfmake/LICENSE"), path("dist/vendor/pdfmake.LICENSE.txt"));
console.log("Built unpacked extension in dist/.");