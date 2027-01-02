import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";

const bridgePath = "test-results/adapter-bridge.js";

test.beforeAll(async () => {
  await mkdir("test-results", { recursive: true });
  await build({
    entryPoints: ["tests/browser/bridge-entry.js"],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["chrome120"],
    outfile: bridgePath
  });
});

test.afterAll(async () => { await rm(bridgePath, { force: true }); });

async function createFixture(page, count = 600) {
  await page.setContent(
    '<!doctype html><html><head><style>' +
    'body{margin:0}#scroller{height:420px;overflow-y:auto;position:relative;border:1px solid #ccc}' +
    '#conversation{height:' + (count * 72) + 'px;position:relative}' +
    '.turn{position:absolute;left:0;right:0;height:64px;padding:5px 12px;box-sizing:border-box}' +
    '.message{font:14px sans-serif;white-space:pre-wrap}' +
    '</style></head><body><div id="scroller"><main id="conversation" data-thread-find-target="conversation"></main></div></body></html>'
  );
  await page.evaluate((total) => {
    const scroller = document.getElementById("scroller");
    const root = document.getElementById("conversation");
    const data = Array.from({ length: total }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      text: index % 37 === 0 ? "identical repeated message" : "fixture message " + index,
      id: "turn-" + index
    }));
    const render = () => {
      const start = Math.max(0, Math.floor(scroller.scrollTop / 72) - 5);
      const end = Math.min(total, Math.ceil((scroller.scrollTop + scroller.clientHeight) / 72) + 6);
      root.replaceChildren();
      for (let index = start; index < end; index += 1) {
        const item = data[index];
        const turn = document.createElement("article");
        turn.className = "turn";
        turn.dataset.turnKey = item.id;
        turn.style.top = (index * 72) + "px";
        const marker = document.createElement("div");
        marker.className = "message";
        marker.dataset.conversationRole = item.role;
        marker.textContent = item.text;
        turn.append(marker);
        root.append(turn);
      }
    };
    scroller.addEventListener("scroll", () => setTimeout(render, 15));
    render();
    window.__fixtureData = data;
  }, count);
  await page.addScriptTag({ path: bridgePath });
}

test("captures every item from a large virtualized conversation and restores scroll", async ({ page }) => {
  test.setTimeout(120000);
  await createFixture(page, 600);
  await page.evaluate(() => { document.getElementById("scroller").scrollTop = 9000; });
  await page.waitForTimeout(50);
  const initial = await page.evaluate(() => document.getElementById("scroller").scrollTop);
  const result = await page.evaluate(async () => {
    const adapter = window.__CGE_TEST__.createChatGPTAdapter({ stableIdleMs: 35, pollIntervalMs: 5 });
    const batches = [];
    const output = await window.__CGE_TEST__.collectConversation(adapter, {
      onBatch: async (messages) => batches.push(...messages),
      limits: { maxMessages: 1000, maxEstimatedBytes: 8 * 1024 * 1024, settleTimeoutMs: 4000, scrollOverlapRatio: 0.3 }
    });
    return {
      messageIds: output.messages.map((message) => message.sourceId),
      streamedCount: batches.length,
      integrity: output.integrity,
      scrollTop: document.getElementById("scroller").scrollTop
    };
  });
  const expected = await page.evaluate(() => window.__fixtureData.map(({ id, role }) => "turn-" + id + "-" + role + "-0"));
  expect(result.messageIds).toEqual(expected);
  expect(result.messageIds).toHaveLength(600);
  expect(result.streamedCount).toBe(600);
  expect(result.integrity.ok).toBe(true);
  expect(result.integrity.userMessages).toBe(300);
  expect(result.integrity.assistantMessages).toBe(300);
  expect(result.scrollTop).toBeCloseTo(initial, 0);
});

test("captures and exactly orders 2,000 messages across virtualized windows", async ({ page }) => {
  test.setTimeout(120000);
  await createFixture(page, 2000);
  const result = await page.evaluate(async () => {
    const adapter = window.__CGE_TEST__.createChatGPTAdapter({ stableIdleMs: 30, pollIntervalMs: 5 });
    const output = await window.__CGE_TEST__.collectConversation(adapter, {
      limits: {
        maxMessages: 2500,
        maxEstimatedBytes: 24 * 1024 * 1024,
        maxDurationMs: 120000,
        maxBatches: 3000,
        settleTimeoutMs: 4000,
        scrollOverlapRatio: 0.3
      }
    });
    return {
      ids: output.messages.map((message) => message.sourceId),
      stats: output.integrity
    };
  });
  const expected = await page.evaluate(() => window.__fixtureData.map(({ id, role }) => "turn-" + id + "-" + role + "-0"));
  expect(result.ids).toEqual(expected);
  expect(result.stats.messageCount).toBe(2000);
  expect(result.stats.userMessages).toBe(1000);
  expect(result.stats.assistantMessages).toBe(1000);
  expect(result.stats.ok).toBe(true);
});

test("detects a generating response and restores the starting position", async ({ page }) => {
  await createFixture(page, 20);
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Stop generating");
    document.body.append(button);
    document.getElementById("scroller").scrollTop = 200;
  });
  const result = await page.evaluate(async () => {
    const adapter = window.__CGE_TEST__.createChatGPTAdapter({ stableIdleMs: 20, pollIntervalMs: 5 });
    try {
      await window.__CGE_TEST__.collectConversation(adapter, { limits: { settleTimeoutMs: 2000 } });
      return { code: "NO_ERROR" };
    } catch (error) {
      return { code: error.code, scrollTop: document.getElementById("scroller").scrollTop };
    }
  });
  expect(result.code).toBe("GENERATION_IN_PROGRESS");
  expect(result.scrollTop).toBe(200);
});

test("supports the newer user-bubble and assistant-markdown DOM fallback", async ({ page }) => {
  await page.setContent(
    '<main data-thread-find-target="conversation" style="height:700px;overflow:auto">' +
    '<article data-turn-key="modern-1" style="height:1100px">' +
    '<div data-chatgpt-search-unit-key="modern-1:0:user"><div data-user-message-bubble="true"><p>Question</p></div></div>' +
    '<h4 data-conversation-role="assistant">Assistant</h4>' +
    '<div data-markdown-text-style="assistant-message"><p>Answer with <strong>formatting</strong>.</p></div>' +
    '</article></main>'
  );
  await page.addScriptTag({ path: bridgePath });
  const roles = await page.evaluate(async () => {
    const adapter = window.__CGE_TEST__.createChatGPTAdapter({ stableIdleMs: 20, pollIntervalMs: 5 });
    const snapshot = await adapter.captureBatch();
    return snapshot.messages.map((message) => ({ role: message.role, text: message.text }));
  });
  expect(roles.map((message) => message.role)).toEqual(["user", "assistant"]);
  expect(roles[0].text).toContain("Question");
  expect(roles[1].text).toContain("Answer with formatting");
});