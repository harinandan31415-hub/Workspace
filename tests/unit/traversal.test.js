import test from "node:test";
import assert from "node:assert/strict";
import { collectConversation } from "../../src/core/traversal.js";
import { ExtractionError } from "../../src/core/errors.js";

function makeAdapter({ batches, generating = false, restoreOk = true, stallAt = null, small = false } = {}) {
  let index = 0;
  let top = small ? 0 : 500;
  const max = small ? 0 : 500;
  let restored = false;
  return {
    async begin() { return { top: 220, scrollHeight: 700, clientHeight: 200 }; },
    async moveToEnd() { top = max; },
    async waitForStable() {},
    async getPosition() {
      return { top, max, clientHeight: 200, atStart: top <= 0, atEnd: top >= max - 1 };
    },
    async getStatus() { return { generating, loading: false, unresolvedContent: false }; },
    async captureBatch() { return batches[index] || { messages: [] }; },
    async scrollOlder() {
      if (stallAt !== null && index >= stallAt) return;
      index += 1;
      top = 0;
    },
    async restore() { restored = restoreOk; return { ok: restored }; },
    async getMetadata() { return { title: "fixture" }; },
    async dispose() {},
    get restored() { return restored; }
  };
}

const msg = (role, id, position) => ({
  role, sourceId: id, positionFromBottom: position,
  signature: role + "|" + id, contentBlockCount: 1, estimatedBytes: 20, text: id
});

test("traverses oldest-to-newest, streams batches, and restores the starting position", async () => {
  const adapter = makeAdapter({
    batches: [
      { messages: [msg("user", "u2", 200), msg("assistant", "a2", 100)] },
      { messages: [msg("user", "u1", 400), msg("assistant", "a1", 300), msg("user", "u2", 200), msg("assistant", "a2", 100)] }
    ]
  });
  const streamed = [];
  const result = await collectConversation(adapter, {
    limits: { settleTimeoutMs: 1000, scrollOverlapRatio: 0 },
    onBatch: async (batch) => streamed.push(...batch)
  });
  assert.deepEqual(result.messages.map((item) => item.sourceId), ["u1", "a1", "u2", "a2"]);
  assert.deepEqual(streamed.map((item) => item.sourceId), ["u2", "a2", "u1", "a1"]);
  assert.equal(result.integrity.scrollRestored, true);
  assert.equal(adapter.restored, true);
});

test("supports streaming without retaining a returned copy of all messages", async () => {
  const adapter = makeAdapter({
    small: true,
    batches: [{ messages: [msg("user", "u1", 100), msg("assistant", "a1", 50)] }]
  });
  const streamed = [];
  const result = await collectConversation(adapter, {
    includeMessages: false,
    onBatch: async (batch) => streamed.push(...batch),
    limits: { settleTimeoutMs: 1000 }
  });
  assert.equal(result.messages, undefined);
  assert.equal(result.integrity.messageCount, 2);
  assert.equal(streamed.length, 2);
});

test("does not export while the assistant is generating", async () => {
  const adapter = makeAdapter({ batches: [], generating: true });
  await assert.rejects(collectConversation(adapter), (error) => error.code === "GENERATION_IN_PROGRESS");
  assert.equal(adapter.restored, true);
});

test("fails if history stalls before the beginning", async () => {
  const adapter = makeAdapter({ batches: [{ messages: [msg("user", "u1", 200)] }], stallAt: 0 });
  await assert.rejects(
    collectConversation(adapter, { limits: { settleTimeoutMs: 1000, retriesPerScroll: 2 } }),
    (error) => error.code === "SCROLL_STALLED"
  );
  assert.equal(adapter.restored, true);
});

test("fails closed when adjacent batches do not overlap", async () => {
  const adapter = makeAdapter({
    batches: [
      { messages: [msg("user", "u2", 200), msg("assistant", "a2", 100)] },
      { messages: [msg("user", "u1", 400), msg("assistant", "a1", 300)] }
    ]
  });
  await assert.rejects(
    collectConversation(adapter, { limits: { settleTimeoutMs: 1000, scrollOverlapRatio: 0 } }),
    (error) => error.code === "BATCH_OVERLAP_MISSING"
  );
  assert.equal(adapter.restored, true);
});

test("begin failure preserves the original conversation detection error", async () => {
  const adapter = {
    async begin() { throw new ExtractionError("CONVERSATION_NOT_FOUND", "No conversation."); },
    async dispose() {}
  };
  await assert.rejects(
    collectConversation(adapter),
    (error) => error.code === "CONVERSATION_NOT_FOUND"
  );
});

test("cancellation before begin is reported as cancellation, not a restore failure", async () => {
  const controller = new AbortController();
  controller.abort();
  const adapter = {
    async begin() { throw new Error("begin should not be called"); },
    async dispose() {}
  };
  await assert.rejects(
    collectConversation(adapter, { signal: controller.signal }),
    (error) => error.code === "CANCELLED"
  );
});

test("scroll restoration failure overrides an otherwise successful capture", async () => {
  const adapter = makeAdapter({
    small: true,
    batches: [{ messages: [msg("user", "u1", 100)] }],
    restoreOk: false
  });
  await assert.rejects(collectConversation(adapter), (error) => error.code === "RESTORE_FAILED");
});