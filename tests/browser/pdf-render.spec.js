import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";

const definitionBundle = "test-results/pdf-document-bridge.js";

test.beforeAll(async () => {
  await mkdir("test-results", { recursive: true });
  await build({
    entryPoints: ["src/pdf/document.js"],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["chrome120"],
    outfile: definitionBundle,
    globalName: "CgePdf"
  });
});

test("bundled PDFMake generates a parseable local PDF without fetching links", async ({ page }) => {
  const outbound = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("file:") && !request.url().startsWith("data:") && !request.url().startsWith("about:")) {
      outbound.push(request.url());
    }
  });
  await page.setContent("<!doctype html><html><body>PDF fixture</body></html>");
  await page.addScriptTag({ path: "node_modules/pdfmake/build/pdfmake.min.js" });
  await page.addScriptTag({ path: "node_modules/pdfmake/build/vfs_fonts.js" });
  await page.addScriptTag({ path: definitionBundle });

  const result = await page.evaluate(async () => {
    const messages = [
      {
        role: "user", identity: "u1", positionFromBottom: 300,
        blocks: [{ type: "paragraph", runs: [{ text: "Hello, local PDF." }] }]
      },
      {
        role: "assistant", identity: "a1", positionFromBottom: 200,
        blocks: [
          { type: "heading", level: 2, runs: [{ text: "Formatting" }] },
          { type: "code", language: "js", text: "const n = 42;\\nreturn n;" },
          { type: "table", rows: [[{ text: "Key" }, { text: "Value" }], [{ text: "n" }, { text: "42" }]] },
          { type: "paragraph", runs: [{ text: "link", link: "https://example.com" }] }
        ]
      }
    ];
    const integrity = {
      ok: true, messageCount: 2, userMessages: 1, assistantMessages: 1,
      reachedBeginning: true, reachedEnd: true, loadingResolved: true,
      generationInProgress: false, scrollRestored: true
    };
    const definition = window.CgePdf.buildDocumentDefinition(messages, { title: "PDF fixture", integrity }, new Date("2027-01-02T12:00:00Z"));
    const blob = await window.pdfMake.createPdf(definition).getBlob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      size: blob.size,
      header: Array.from(bytes.slice(0, 5)).map((n) => String.fromCharCode(n)).join("")
    };
  });
  expect(result.size).toBeGreaterThan(500);
  expect(result.header).toBe("%PDF-");
  expect(outbound).toEqual([]);
});