// Custom error types for contract analysis.
// Shared-safe: no Node-only or browser-only imports (extract.ts in the browser imports ExtractionError).

export class ExtractionError extends Error {
  constructor(
    public readonly code:
      | "unsupported-type"
      | "scanned-pdf"
      | "empty-document"
      | "too-long",
    message: string
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

export class LlmApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmApiError";
  }
}

export class LlmTimeoutError extends Error {
  constructor(message: string = "LLM call timed out") {
    super(message);
    this.name = "LlmTimeoutError";
  }
}

/** Error class names the API routes may write to the log. */
export const KNOWN_ERROR_NAMES = [
  "LlmApiError",
  "LlmTimeoutError",
  "LlmConfigError",
  "ExtractionError",
] as const;

export type KnownErrorName = (typeof KNOWN_ERROR_NAMES)[number];

/**
 * The name to log for a caught value: one of KNOWN_ERROR_NAMES, or
 * "UnknownError" for anything else (other Error subclasses, non-Error values).
 *
 * Matched by `name`, not `instanceof`, so it still works if the class was
 * loaded twice (the routes map errors the same way). Any other name could be
 * set by a library or by the thrower, so it is never logged.
 */
export function loggableErrorName(error: unknown): KnownErrorName | "UnknownError" {
  if (error instanceof Error) {
    const match = KNOWN_ERROR_NAMES.find((name) => name === error.name);
    if (match !== undefined) return match;
  }
  return "UnknownError";
}
