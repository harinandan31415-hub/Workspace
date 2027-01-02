import test from "node:test";
import assert from "node:assert/strict";
import { verifyIntegrity } from "../../src/core/integrity.js";

const message = (identity, role, position) => ({
  identity, role, positionFromBottom: position, contentBlockCount: 2, estimatedBytes: 100
});
const valid = {
  messages: [message("u1", "user", 300), message("a1", "assistant", 200)],
  batches: 2,
  startReached: true,
  endReached: true,
  loadingResolved: true,
  generationInProgress: false,
  unresolvedContent: false,
  restored: true
};

test("complete extraction passes independent integrity gates", () => {
  const result = verifyIntegrity(valid);
  assert.equal(result.ok, true);
  assert.equal(result.messageCount, 2);
  assert.equal(result.userMessages, 1);
  assert.equal(result.assistantMessages, 1);
});

test("missing beginning or end fails closed", () => {
  assert.ok(verifyIntegrity({ ...valid, startReached: false }).errors.includes("START_NOT_REACHED"));
  assert.ok(verifyIntegrity({ ...valid, endReached: false }).errors.includes("END_NOT_REACHED"));
});

test("generating or unresolved content cannot be marked complete", () => {
  const result = verifyIntegrity({ ...valid, generationInProgress: true, unresolvedContent: true });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("GENERATION_IN_PROGRESS"));
  assert.ok(result.errors.includes("UNRESOLVED_CONTENT"));
});

test("duplicate identities and order inversions are detected", () => {
  const result = verifyIntegrity({
    ...valid,
    messages: [message("u1", "user", 100), message("u1", "user", 200)]
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("DUPLICATE_OR_MISSING_IDENTITY"));
  assert.ok(result.errors.includes("ORDER_INVERSION"));
});

test("missing visual position prevents a completeness claim", () => {
  const result = verifyIntegrity({
    ...valid,
    messages: [message("u1", "user", 300), message("a1", "assistant", null)]
  });
  assert.ok(result.errors.includes("ORDER_POSITION_MISSING"));
});

test("scroll restoration is part of success criteria", () => {
  assert.ok(verifyIntegrity({ ...valid, restored: false }).errors.includes("SCROLL_NOT_RESTORED"));
});