export class ExtractionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "ExtractionError";
    this.code = code;
    this.details = details;
  }
}

export function throwIfAborted(signal) {
  if (signal && signal.aborted) {
    throw new ExtractionError("CANCELLED", "Export cancelled.");
  }
}

export function asExtractionError(error) {
  if (error instanceof ExtractionError) return error;
  return new ExtractionError("UNEXPECTED_ERROR", "The conversation could not be exported safely.");
}