import { describe, it, expect } from "vitest";
import {
  ExtractionError,
  LlmConfigError,
  LlmApiError,
  LlmTimeoutError,
  KNOWN_ERROR_NAMES,
  loggableErrorName,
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

describe("loggableErrorName", () => {
  it("returns the class name for each of our known error classes", () => {
    expect(loggableErrorName(new LlmApiError("a"))).toBe("LlmApiError");
    expect(loggableErrorName(new LlmTimeoutError())).toBe("LlmTimeoutError");
    expect(loggableErrorName(new LlmConfigError("c"))).toBe("LlmConfigError");
    expect(loggableErrorName(new ExtractionError("too-long", "t"))).toBe("ExtractionError");
    expect([...KNOWN_ERROR_NAMES].sort()).toEqual(
      ["ExtractionError", "LlmApiError", "LlmConfigError", "LlmTimeoutError"],
    );
  });

  it("returns UnknownError for any other Error or Error subclass", () => {
    class SecretLeakingError extends Error {
      constructor() {
        super("contains the contract text");
        this.name = "SecretLeakingError";
      }
    }
    expect(loggableErrorName(new Error("e"))).toBe("UnknownError");
    expect(loggableErrorName(new TypeError("t"))).toBe("UnknownError");
    expect(loggableErrorName(new SecretLeakingError())).toBe("UnknownError");
    expect(loggableErrorName(Object.assign(new Error("x"), { name: "sk-secret-key" }))).toBe("UnknownError");
  });

  it("returns UnknownError for non-Error values, even ones that look like our errors", () => {
    for (const value of ["LlmApiError", 42, null, undefined, { name: "LlmApiError", message: "m" }]) {
      expect(loggableErrorName(value)).toBe("UnknownError");
    }
  });
});
