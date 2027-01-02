import { ExtractionError } from "./errors.js";

export function messageIdentity(message) {
  const role = String(message.role || "");
  if (role !== "user" && role !== "assistant") {
    throw new ExtractionError("UNKNOWN_ROLE", "A visible message has an unsupported role.");
  }
  if (message.sourceId) {
    return "id:" + role + ":" + String(message.sourceId);
  }
  const position = Number(message.positionFromBottom);
  if (Number.isFinite(position)) {
    return "pos:" + role + ":" + Math.round(position * 2) / 2;
  }
  return null;
}

export function createCollectionState() {
  return {
    byIdentity: new Map(),
    ordered: [],
    batches: 0,
    contentBlocks: 0,
    estimatedBytes: 0
  };
}

export function mergeSnapshot(state, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.messages)) {
    throw new ExtractionError("INVALID_SNAPSHOT", "A conversation batch could not be read.");
  }
  const local = new Set();
  const fresh = [];
  for (const raw of snapshot.messages) {
    const identity = raw.identity || messageIdentity(raw);
    if (!identity) {
      throw new ExtractionError("UNSTABLE_IDENTITY", "A message has no stable identifier or usable position.");
    }
    if (local.has(identity)) {
      throw new ExtractionError("DUPLICATE_IN_BATCH", "The page exposed the same message identity twice in one batch.");
    }
    local.add(identity);
    const message = { ...raw, identity };
    const signature = String(message.signature || "");
    const existing = state.byIdentity.get(identity);
    if (existing) {
      if (existing.signature !== signature || existing.role !== message.role) {
        throw new ExtractionError("MESSAGE_CHANGED", "A previously captured message changed while history was loading.");
      }
      if (Number.isFinite(message.positionFromBottom)) {
        existing.positionFromBottom = message.positionFromBottom;
      }
      continue;
    }
    state.byIdentity.set(identity, message);
    fresh.push(message);
    state.contentBlocks += Number(message.contentBlockCount || 0);
    state.estimatedBytes += Number(message.estimatedBytes || JSON.stringify(message).length * 2);
  }

  if (fresh.length && state.ordered.length) {
    const newestFresh = fresh[fresh.length - 1];
    const oldestKnown = state.ordered[0];
    const a = Number(newestFresh.positionFromBottom);
    const b = Number(oldestKnown.positionFromBottom);
    if (Number.isFinite(a) && Number.isFinite(b) && a <= b + 1) {
      throw new ExtractionError("ORDER_AMBIGUOUS", "Newly loaded history did not precede the already captured messages.");
    }
  }

  state.ordered = fresh.concat(state.ordered);
  state.batches += 1;
  return fresh;
}