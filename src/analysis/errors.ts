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
