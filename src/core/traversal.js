import { ExtractionError, throwIfAborted } from "./errors.js";
import { createCollectionState, mergeSnapshot } from "./identity.js";
import { verifyIntegrity } from "./integrity.js";

const DEFAULT_LIMITS = Object.freeze({
  maxMessages: 50000,
  maxEstimatedBytes: 64 * 1024 * 1024,
  maxBatches: 10000,
  maxDurationMs: 20 * 60 * 1000,
  settleTimeoutMs: 12000,
  retriesPerScroll: 3,
  scrollOverlapRatio: 0.6
});

export async function collectConversation(adapter, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
  const signal = options.signal;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : async () => {};
  const onBatch = typeof options.onBatch === "function" ? options.onBatch : async () => {};
  const startedAt = Date.now();
  const state = createCollectionState();
  let initial = null;
  let result = null;
  let failure = null;
  let restored = false;

  const progress = async (phase, detail = {}) => {
    await onProgress({
      phase,
      batches: state.batches,
      messages: state.ordered.length,
      users: state.ordered.filter((message) => message.role === "user").length,
      assistants: state.ordered.filter((message) => message.role === "assistant").length,
      ...detail
    });
  };

  try {
    throwIfAborted(signal);
    initial = await adapter.begin();
    await progress("loading-history");
    await adapter.moveToEnd();
    await adapter.waitForStable({ signal, timeoutMs: limits.settleTimeoutMs });
    throwIfAborted(signal);

    const endPosition = await adapter.getPosition();
    if (!endPosition.atEnd) {
      throw new ExtractionError("END_NOT_REACHED", "The newest end of the conversation could not be reached.");
    }
    const initialStatus = await adapter.getStatus();
    if (initialStatus.generating) {
      throw new ExtractionError("GENERATION_IN_PROGRESS", "ChatGPT is still generating a response. Wait for it to finish, then export again.");
    }
    if (initialStatus.loading) {
      throw new ExtractionError("LOADING_UNRESOLVED", "ChatGPT is still loading conversation content.");
    }

    await progress("extracting", { atEnd: true });
    let startReached = false;
    for (let index = 0; index < limits.maxBatches; index += 1) {
      throwIfAborted(signal);
      if (Date.now() - startedAt > limits.maxDurationMs) {
        throw new ExtractionError("TIME_LIMIT", "The export exceeded its safety time limit. No partial PDF was created.");
      }

      await adapter.waitForStable({ signal, timeoutMs: limits.settleTimeoutMs });
      const snapshot = await adapter.captureBatch();
      if (snapshot.loading) {
        throw new ExtractionError("LOADING_UNRESOLVED", "Conversation content was still loading during extraction.");
      }
      const fresh = mergeSnapshot(state, snapshot);

      if (state.ordered.length > limits.maxMessages) {
        throw new ExtractionError("MESSAGE_LIMIT", "The conversation exceeded the configured memory-safety limit. No partial PDF was created.");
      }
      if (state.estimatedBytes > limits.maxEstimatedBytes) {
        throw new ExtractionError("MEMORY_LIMIT", "The conversation exceeded the configured memory-safety limit. No partial PDF was created.");
      }

      if (fresh.length) await onBatch(fresh);
      await progress("extracting", { batchMessages: fresh.length });

      const before = await adapter.getPosition();
      if (before.atStart) {
        startReached = true;
        break;
      }

      let moved = false;
      const distance = Math.max(120, Math.floor(before.clientHeight * (1 - limits.scrollOverlapRatio)));
      for (let retry = 0; retry < limits.retriesPerScroll; retry += 1) {
        throwIfAborted(signal);
        await adapter.scrollOlder(distance);
        await adapter.waitForStable({ signal, timeoutMs: limits.settleTimeoutMs });
        const after = await adapter.getPosition();
        if (after.atStart || after.top < before.top - 1) {
          moved = true;
          break;
        }
      }
      if (!moved) {
        throw new ExtractionError("SCROLL_STALLED", "History stopped moving before the beginning of the conversation was reached.");
      }
    }

    if (!startReached) {
      const finalPosition = await adapter.getPosition();
      startReached = Boolean(finalPosition.atStart);
    }
    if (!startReached) {
      throw new ExtractionError("BATCH_LIMIT", "The beginning of the conversation was not reached within the resource limit.");
    }

    await adapter.waitForStable({ signal, timeoutMs: limits.settleTimeoutMs });
    const finalStatus = await adapter.getStatus();
    const integrity = verifyIntegrity({
      messages: state.ordered,
      batches: state.batches,
      startReached,
      endReached: true,
      loadingResolved: !finalStatus.loading,
      generationInProgress: finalStatus.generating,
      unresolvedContent: Boolean(finalStatus.unresolvedContent),
      restored: true
    });
    if (!integrity.ok) {
      throw new ExtractionError("INTEGRITY_FAILED", "Conversation completeness checks failed. No PDF was created.", { errors: integrity.errors });
    }

    const metadata = typeof adapter.getMetadata === "function" ? await adapter.getMetadata() : {};
    result = {
      messages: options.includeMessages === false ? undefined : state.ordered,
      integrity: {
        ...integrity,
        elapsedMs: Date.now() - startedAt,
        collectionBytes: state.estimatedBytes
      },
      metadata
    };
  } catch (error) {
    failure = error instanceof ExtractionError
      ? error
      : new ExtractionError("UNEXPECTED_ERROR", "The conversation could not be exported safely.");
  } finally {
    if (initial) {
      try {
        const restoreResult = await adapter.restore(initial);
        restored = Boolean(restoreResult && restoreResult.ok);
      } catch {
        restored = false;
      }
    } else {
      // begin() failed before the adapter changed scroll position.
      restored = true;
    }
    if (typeof adapter.dispose === "function") {
      try { adapter.dispose(); } catch { /* Best-effort observer cleanup. */ }
    }
  }

  if (!restored) {
    throw new ExtractionError("RESTORE_FAILED", "The original conversation position could not be restored reliably. Review the page before continuing.");
  }
  if (failure) throw failure;
  if (!result) throw new ExtractionError("NO_RESULT", "No complete conversation export was produced.");

  result.integrity.scrollRestored = true;
  await progress("verified", { integrity: result.integrity });
  return result;
}

export { DEFAULT_LIMITS };