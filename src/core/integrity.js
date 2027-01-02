export function verifyIntegrity(input) {
  const messages = Array.isArray(input.messages) ? input.messages : [];
  const errors = [];
  const identities = new Set();
  let users = 0;
  let assistants = 0;
  let blocks = 0;
  let bytes = 0;

  if (!messages.length) errors.push("NO_MESSAGES");
  if (!input.startReached) errors.push("START_NOT_REACHED");
  if (!input.endReached) errors.push("END_NOT_REACHED");
  if (!input.loadingResolved) errors.push("LOADING_UNRESOLVED");
  if (input.generationInProgress) errors.push("GENERATION_IN_PROGRESS");
  if (input.unresolvedContent) errors.push("UNRESOLVED_CONTENT");
  if (!input.restored) errors.push("SCROLL_NOT_RESTORED");
  if (!Number.isInteger(input.batches) || input.batches < 1) errors.push("NO_BATCHES");

  let previousPosition = Infinity;
  let allPositions = true;
  for (const message of messages) {
    if (message.role === "user") users += 1;
    else if (message.role === "assistant") assistants += 1;
    else errors.push("UNKNOWN_ROLE");

    if (!message.identity || identities.has(message.identity)) errors.push("DUPLICATE_OR_MISSING_IDENTITY");
    identities.add(message.identity);
    blocks += Number(message.contentBlockCount || 0);
    bytes += Number(message.estimatedBytes || 0);

    const position = Number(message.positionFromBottom);
    if (!Number.isFinite(position)) {
      allPositions = false;
    } else {
      if (position >= previousPosition) errors.push("ORDER_INVERSION");
      previousPosition = position;
    }
  }

  if (allPositions && messages.length > 1 && errors.includes("ORDER_INVERSION")) {
    errors.push("POSITION_ORDER_INVALID");
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    messageCount: messages.length,
    userMessages: users,
    assistantMessages: assistants,
    contentBlocks: blocks,
    estimatedBytes: bytes,
    batches: Number(input.batches || 0),
    reachedBeginning: Boolean(input.startReached),
    reachedEnd: Boolean(input.endReached),
    loadingResolved: Boolean(input.loadingResolved),
    generationInProgress: Boolean(input.generationInProgress),
    unresolvedContent: Boolean(input.unresolvedContent),
    scrollRestored: Boolean(input.restored)
  };
}