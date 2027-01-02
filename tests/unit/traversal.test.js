import test from "node:test";
import assert from "node:assert/strict";
import { collectConversation } from "../../src/core/traversal.js";

function makeAdapter({ batches, generating = false, restoreOk = true, stallAt = null } = {}) {
  let index = 0;
  let top = 500;
  let restored = false;
  return {
    async begin() { return { top: 220, scrollHeight: 700, clientHeight: 200 }; },
    async moveToEnd() { top = 500; },
    async waitForStable() {},
    async getPosition() {
      return { top, max: 500, clientHeight: 200, atStart: top <= 0, atEnd: top >= 500 };
    },
    async getStatus() { return { generating, loading: false, unresolvedContent: false }; },
    async captureBatch() {
      const result = batches[index];
      if (!result) return { messages: [] };
      return result;
    },
    async scrollOlder(distance) {
      if (stallAt !== null && index >= stallAt) return;
      index += 1;
      top = Math.max(0, top - distance);
    },
    async restore() { restored = restoreOk; return { ok: restored }; },
    get restored() { return restored; }
  };
}

const msg = (role, id, position) => ({
  role,
  sourceId: id,
  positionFromBottom: position,
  signature: role + "|" + id,
  contentBlockCount: 1,
  estimatedBytes: 20,
  text: id
});

test("traverses oldest-to-newest and restores the starting position", async () => {
  const adapter = makeAdapter({
    batches: [
      { messages: [msg("user", "u2", 200), msg("assistant", "a2", 100)] },
      { messages: [msg("user", "u1", 400), msg("assistant", "a1", 300), msg("user", "u2", 200), msg("assistant", "a2", 100)] }
    ]
  });
  const result = await collectConversation(adapter, { limits: { settleTimeoutMs: 1000 } });
  assert.deepEqual(result.messages.map((item) => item.sourceId), ["u1", "a1", "u2", "a2"]);
  assert.equal(result.integrity.scrollRestored, true);
  assert.equal(adapter.restored, true);
});

test("does not export while the assistant is generating", async () => {
  const adapter = makeAdapter({ batches: [], generating: true });
  await assert.rejects(
    collectConversation(adapter, { limits: { settleTimeoutMs: 1000 } }),
    (error) => error.code === "GENERATION_IN_PROGRESS"
  );
  assert.equal(adapter.restored, true);
});

test("fails if history stalls before the beginning", async () => {
  const adapter = makeAdapter({
    batches: [{ messages: [msg("user", "u1", 200)] }],
    stallAt: 0
  });
  await assert.rejects(
    collectConversation(adapter, { limits: { settleTimeoutMs: 1000, retriesPerScroll: 2 } }),
    (error) => error.code === "SCROLL_STALLED"
  );
  assert.equal(adapter.restored, true);
});

test("scroll restoration failure overrides an otherwise successful capture", async () => {
  const adapter = makeAdapter({
    batches: [{ messages: [msg("user", "u1", 100)] }],
    restoreOk: false
  });
  await assert.rejects(
    collectConversation(adapter, { limits: { settleTimeoutMs: 1000 } }),
    (error) => error.code === "RESTORE_FAILED"
  );
});