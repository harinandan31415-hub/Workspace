import test from "node:test";
import assert from "node:assert/strict";
import { createCollectionState, mergeSnapshot, messageIdentity } from "../../src/core/identity.js";

const message = (role, sourceId, position, text) => ({
  role, sourceId, positionFromBottom: position,
  signature: role + "|" + text,
  contentBlockCount: 1,
  estimatedBytes: text.length * 2,
  text
});

test("stable identities distinguish roles inside a shared turn", () => {
  assert.equal(messageIdentity({ role: "user", sourceId: "turn-1:user:0" }), "id:user:turn-1:user:0");
  assert.notEqual(
    messageIdentity({ role: "user", sourceId: "turn-1:user:0" }),
    messageIdentity({ role: "assistant", sourceId: "turn-1:assistant:0" })
  );
});

test("position fallback keeps identical repeated messages distinct", () => {
  assert.notEqual(
    messageIdentity({ role: "user", positionFromBottom: 400 }),
    messageIdentity({ role: "user", positionFromBottom: 200 })
  );
  assert.equal(messageIdentity({ role: "user", positionFromBottom: null }), null);
  assert.equal(messageIdentity({ role: "user" }), null);
});

test("overlapping snapshots deduplicate by identity, not text", () => {
  const state = createCollectionState();
  const batch1 = [message("user", "u2", 200, "same"), message("assistant", "a2", 100, "same")];
  const batch2 = [message("user", "u1", 400, "same"), ...batch1];
  assert.equal(mergeSnapshot(state, { messages: batch1 }).length, 2);
  assert.equal(mergeSnapshot(state, { messages: batch2 }).length, 1);
  assert.deepEqual(state.ordered.map((item) => item.sourceId), ["u1", "u2", "a2"]);
  assert.equal(state.ordered.length, 3);
});

test("changed content under a previously observed stable ID is rejected", () => {
  const state = createCollectionState();
  mergeSnapshot(state, { messages: [message("user", "u1", 200, "original")] });
  assert.throws(
    () => mergeSnapshot(state, { messages: [message("user", "u1", 200, "changed")] }),
    (error) => error.code === "MESSAGE_CHANGED"
  );
});

test("same text with different stable IDs is retained", () => {
  const state = createCollectionState();
  mergeSnapshot(state, { messages: [message("user", "u1", 300, "repeat")] });
  mergeSnapshot(state, { messages: [message("user", "u0", 500, "repeat"), message("user", "u1", 300, "repeat")] });
  assert.equal(state.ordered.length, 2);
});