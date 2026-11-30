import { describe, it, expect } from "vitest";
import {
  ExtractionError,
  LlmConfigError,
  LlmApiError,
  LlmTimeoutError,
} from "@/analysis/errors";

describe("custom error classes", () => {
  it("ExtractionError keeps name, message and code", () => {
    const e = new ExtractionError("scanned-pdf", "no text layer");
    expect(e.name).toBe("ExtractionError");
    expect(e.message).toBe("no text layer");
    expect(e.code).toBe("scanned-pdf");
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(ExtractionError);
  });

  it("ExtractionError accepts every code", () => {
    for (const code of [
      "unsupported-type",
      "scanned-pdf",
      "empty-document",
      "too-long",
    ] as const) {
      expect(new ExtractionError(code, "x").code).toBe(code);
    }
  });

  it("LlmConfigError keeps name and message", () => {
    const e = new LlmConfigError("missing key");
    expect(e.name).toBe("LlmConfigError");
    expect(e.message).toBe("missing key");
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(LlmConfigError);
  });

  it("LlmApiError keeps name and message", () => {
    const e = new LlmApiError("bad gateway");
    expect(e.name).toBe("LlmApiError");
    expect(e.message).toBe("bad gateway");
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(LlmApiError);
  });

  it("LlmTimeoutError uses its default message", () => {
    const e = new LlmTimeoutError();
    expect(e.name).toBe("LlmTimeoutError");
    expect(e.message).toBe("LLM call timed out");
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(LlmTimeoutError);
  });

  it("LlmTimeoutError custom message overrides the default", () => {
    expect(new LlmTimeoutError("took 30s").message).toBe("took 30s");
  });

  it("classes are distinguishable with instanceof", () => {
    const e = new LlmApiError("x");
    expect(e).not.toBeInstanceOf(LlmConfigError);
    expect(e).not.toBeInstanceOf(ExtractionError);
    expect(e).not.toBeInstanceOf(LlmTimeoutError);
  });
});
