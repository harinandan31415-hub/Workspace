import test from "node:test";
import assert from "node:assert/strict";
import { buildDocumentDefinition, makePdfFilename, verifyMessagesForPdf } from "../../src/pdf/document.js";

const messages = [
  {
    role: "user",
    identity: "u1",
    positionFromBottom: 300,
    timestamp: "2027-01-02T10:00:00.000Z",
    blocks: [{ type: "paragraph", runs: [{ text: "Hello " }, { text: "bold", bold: true }] }]
  },
  {
    role: "assistant",
    identity: "a1",
    positionFromBottom: 200,
    blocks: [
      { type: "heading", level: 2, runs: [{ text: "Details" }] },
      { type: "list", ordered: false, items: [[{ type: "paragraph", runs: [{ text: "one" }] }]] },
      { type: "code", language: "js", text: "const x = 1;\\nconsole.log(x);" },
      { type: "table", rows: [[{ text: "A" }, { text: "B" }], [{ text: "1" }, { text: "2" }]] },
      { type: "quote", blocks: [{ type: "paragraph", runs: [{ text: "quoted" }] }] },
      { type: "math", tex: "x^2 + y^2" },
      { type: "notice", text: "[Video content not embedded]" },
      { type: "paragraph", runs: [{ text: "Open", link: "https://example.com" }, { text: " bad", link: "javascript:alert(1)" }] }
    ]
  }
];

const integrity = {
  ok: true,
  messageCount: 2,
  userMessages: 1,
  assistantMessages: 1,
  reachedBeginning: true,
  reachedEnd: true,
  loadingResolved: true,
  generationInProgress: false,
  scrollRestored: true
};

test("PDF document definition preserves structured blocks and metadata", () => {
  const definition = buildDocumentDefinition(messages, { title: "Test transcript", integrity }, new Date("2027-01-02T12:00:00Z"));
  assert.equal(definition.info.title, "Test transcript");
  assert.equal(definition.pageSize, "A4");
  assert.ok(definition.footer);
  assert.ok(definition.content.some((item) => item.table));
  assert.ok(definition.content.some((item) => item.ul || item.ol));
  const code = definition.content.find((item) => item.stack?.some((child) => child.style === "codeBlock"));
  assert.ok(code);
  assert.ok(definition.content.some((item) => item.text === "Equation (source notation): x^2 + y^2"));
});

test("PDF gate rejects mismatched message counts and unsafe ordering", () => {
  assert.equal(verifyMessagesForPdf(messages, integrity).ok, true);
  assert.ok(verifyMessagesForPdf(messages, { ...integrity, messageCount: 99 }).errors.includes("MESSAGE_COUNT_MISMATCH"));
  assert.throws(() => buildDocumentDefinition(messages.slice().reverse(), { integrity }));
});

test("PDF gate preserves distinct identical messages rather than text-deduplicating", () => {
  const copies = [
    { ...messages[0], identity: "u1", positionFromBottom: 300 },
    { ...messages[0], identity: "u2", positionFromBottom: 200 }
  ];
  assert.equal(verifyMessagesForPdf(copies).ok, true);
});

test("generated filename strips path and traversal punctuation", () => {
  assert.equal(makePdfFilename("../../bad:name", new Date("2027-01-02T00:00:00Z")), "bad name - 2027-01-02.pdf");
});