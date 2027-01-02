import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else if (/\.(js|mjs)$/i.test(entry.name)) files.push(full);
  }
  return files;
}

const files = [
  ...await walk("src"),
  ...await walk("extension"),
  ...await walk("scripts"),
  ...await walk("tests")
];
let failed = false;
for (const file of files) {
  if (!file.endsWith(".js") && !file.endsWith(".mjs")) continue;
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    failed = true;
    process.stderr.write(file + "\n" + result.stderr);
  }
}
if (failed) process.exitCode = 1;
else process.stdout.write("JavaScript syntax checks passed for " + files.length + " files.\n");