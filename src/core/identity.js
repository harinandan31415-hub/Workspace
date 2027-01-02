import { ExtractionError } from "./errors.js";

export function messageIdentity(message) {
  const role = String(message.role || "");
  if (role !== "user" && role !== "assistant") {
    throw new ExtractionError("UNKNOWN_ROLE", "A visible message has an unsupported role.");
  }
  if (message.sourceId) return "id:" + role + ":" + String(message.sourceId);
  const position = message.positionFromBottom;
  if (typeof position === "number" && Number.isFinite(position)) {
    return "pos:" + role + ":" + Math.round(position * 2) / 2;
  }
  return null;
}

export function createCollectionState() {
  return {
    byIdentity: new Map(),
    ordered: [],
    lastBatchIdentities: new Set(),
    batches: 0,
    contentBlocks: 0,
    estimatedBytes: 0
  };
}

export function mergeSnapshot(state, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.messages) || snapshot.messages.length === 0) {
    throw new ExtractionError("INVALID_SNAPSHOT", "A conversation batch could not be read.");
  }

  const local = new Set();
  const fresh = [];
  let overlapWithPreviousBatch = 0;

  for (const raw of snapshot.messages) {
    const identity = raw.identity || messageIdentity(raw);
    if (!identity) {
      throw new ExtractionError("UNSTABLE_IDENTITY", "A message has no stable identifier or usable position.");
    }
    if (local.has(identity)) {
      throw new ExtractionError("DUPLICATE_IN_BATCH", "The page exposed the same message identity twice in one batch.");
    }
    local.add(identity);
    if (state.lastBatchIdentities.has(identity)) overlapWithPreviousBatch += 1;

    const message = { ...raw, identity };
    const signature = String(message.signature || "");
    const existing = state.byIdentity.get(identity);
    if (existing) {
      if (existing.signature !== signature || existing.role !== message.role) {
        throw new ExtractionError("MESSAGE_CHANGED", "A previously captured message changed while history was loading.");
      }
      if (typeof message.positionFromBottom !== "number" || !Number.isFinite(message.positionFromBottom)) {
        throw new ExtractionError("ORDER_POSITION_MISSING", "A message lost its measurable position during extraction.");
      }
      existing.positionFromBottom = message.positionFromBottom;
      continue;
    }

    state.byIdentity.set(identity, message);
    fresh.push(message);
    state.contentBlocks += Number(message.contentBlockCount || 0);
    state.estimatedBytes += Number(message.estimatedBytes || JSON.stringify(message).length * 2);
  }

  if (state.batches > 0 && overlapWithPreviousBatch === 0) {
    throw new ExtractionError("BATCH_OVERLAP_MISSING", "Adjacent history batches did not overlap, so an extraction gap cannot be ruled out.");
  }

  if (fresh.length && state.ordered.length) {
    const newestFresh = fresh[fresh.length - 1];
    const oldestKnown = state.ordered[0];
    const a = Number(newestFresh.positionFromBottom);
    const b = Number(oldestKnown.positionFromBottom);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= b + 1) {
      throw new ExtractionError("ORDER_AMBIGUOUS", "Newly loaded history did not precede the already captured messages.");
    }
  }

  state.ordered = fresh.concat(state.ordered);
  state.lastBatchIdentities = local;
  state.batches += 1;
  return fresh;
}