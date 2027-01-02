import { collectConversation } from "../core/traversal.js";
import { asExtractionError } from "../core/errors.js";
import { createChatGPTAdapter } from "./chatgpt-adapter.js";

(() => {
  if (globalThis.__CGE_AGENT_READY__) return;
  globalThis.__CGE_AGENT_READY__ = true;

  let active = null;

  const send = async (payload) => {
    try {
      await chrome.runtime.sendMessage(payload);
    } catch {
      // The popup may have closed; its disconnect path will cancel the operation.
    }
  };

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || typeof message !== "object") return;
    if (message.type === "CGE_CANCEL") {
      if (active && active.jobId === message.jobId) active.controller.abort();
      return;
    }
    if (message.type !== "CGE_START" || active) return;

    const controller = new AbortController();
    const job = { jobId: message.jobId, controller };
    active = job;

    const run = async () => {
      try {
        await send({ type: "CGE_PROGRESS", jobId: job.jobId, phase: "detecting" });
        const adapter = createChatGPTAdapter();
        const result = await collectConversation(adapter, {
          signal: controller.signal,
          onProgress: async (progress) => {
            await send({ type: "CGE_PROGRESS", jobId: job.jobId, ...progress });
          }
        });
        for (let offset = 0; offset < result.messages.length; offset += 8) {
          if (controller.signal.aborted) throw new Error("CANCELLED");
          const batch = result.messages.slice(offset, offset + 8);
          await send({ type: "CGE_BATCH", jobId: job.jobId, messages: batch });
        }
        await send({ type: "CGE_COMPLETE", jobId: job.jobId, integrity: result.integrity });
      } catch (error) {
        const safe = asExtractionError(error);
        await send({ type: "CGE_ERROR", jobId: job.jobId, code: safe.code, message: safe.message });
      } finally {
        active = null;
      }
    };

    void run();
  });
})();