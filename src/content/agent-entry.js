import { ExtractionError, asExtractionError } from "../core/errors.js";
import { collectConversation } from "../core/traversal.js";
import { createChatGPTAdapter } from "./chatgpt-adapter.js";

(() => {
  if (globalThis.__CGE_AGENT_READY__) return;
  globalThis.__CGE_AGENT_READY__ = true;

  let active = null;

  async function send(payload) {
    try {
      await chrome.runtime.sendMessage(payload);
      return true;
    } catch {
      return false;
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || typeof message !== "object") return;
    if (message.type === "CGE_CANCEL") {
      if (active && active.jobId === message.jobId) active.controller.abort();
      return;
    }
    if (message.type !== "CGE_START") return;
    if (active) {
      void send({
        type: "CGE_ERROR",
        jobId: message.jobId,
        code: "EXPORT_ALREADY_RUNNING",
        message: "An export is already running in this tab."
      });
      return;
    }

    const job = { jobId: message.jobId, controller: new AbortController() };
    active = job;

    const run = async () => {
      try {
        if (!await send({ type: "CGE_PROGRESS", jobId: job.jobId, phase: "detecting" })) {
          throw new ExtractionError("POPUP_DISCONNECTED", "The export window closed. Reopen it to start again.");
        }

        const adapter = createChatGPTAdapter();
        const result = await collectConversation(adapter, {
          signal: job.controller.signal,
          includeMessages: false,
          onProgress: async (progress) => {
            if (!await send({ type: "CGE_PROGRESS", jobId: job.jobId, ...progress })) {
              throw new ExtractionError("POPUP_DISCONNECTED", "The export window closed. Reopen it to start again.");
            }
          },
          onBatch: async (messages) => {
            if (!await send({ type: "CGE_BATCH", jobId: job.jobId, messages })) {
              throw new ExtractionError("POPUP_DISCONNECTED", "The export window closed. Reopen it to start again.");
            }
          }
        });

        if (!await send({
          type: "CGE_COMPLETE",
          jobId: job.jobId,
          integrity: result.integrity,
          metadata: result.metadata
        })) {
          throw new ExtractionError("POPUP_DISCONNECTED", "The export window closed before PDF generation.");
        }
      } catch (error) {
        const safe = asExtractionError(error);
        await send({
          type: "CGE_ERROR",
          jobId: job.jobId,
          code: safe.code,
          message: safe.message
        });
      } finally {
        active = null;
      }
    };

    void run();
  });
})();