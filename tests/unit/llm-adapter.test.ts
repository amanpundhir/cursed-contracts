// Unit tests for src/analysis/llm-adapter.ts. The SDK is mocked: no network calls, no real keys.
// Requirements 4.1, 4.2, 4.5, 4.6, 4.8, 4.9, 4.10.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContent, ctor } = vi.hoisted(() => ({
  generateContent: vi.fn(),
  ctor: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
    constructor(opts: unknown) {
      ctor(opts);
    }
  },
}));

import { callLlm } from "../../src/analysis/llm-adapter";
import { LLM_RESPONSE_JSON_SCHEMA } from "../../src/analysis/prompt";
import { LlmApiError, LlmConfigError, LlmTimeoutError } from "../../src/analysis/errors";

const KEY = "SECRET-KEY-abc123XYZ";
const PROMPT = "PROMPT-TEXT-with-contract";

function setEnv(provider: string | undefined, model: string | undefined, key: string | undefined) {
  for (const [name, v] of [
    ["LLM_PROVIDER", provider],
    ["LLM_MODEL", model],
    ["LLM_API_KEY", key],
  ] as const) {
    if (v === undefined) vi.stubEnv(name, undefined as unknown as string);
    else vi.stubEnv(name, v);
  }
  // vi.stubEnv with undefined is not reliable across versions; delete explicitly.
  if (provider === undefined) delete process.env.LLM_PROVIDER;
  if (model === undefined) delete process.env.LLM_MODEL;
  if (key === undefined) delete process.env.LLM_API_KEY;
}

beforeEach(() => {
  generateContent.mockReset();
  ctor.mockReset();
  setEnv("google", "test-model", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("callLlm success", () => {
  it("returns parsed JSON and calls the SDK with env config", async () => {
    generateContent.mockResolvedValue({ text: '{"documentTitle":"T","findings":[]}' });
    const result = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA);
    expect(result).toEqual({ documentTitle: "T", findings: [] });
    expect(ctor).toHaveBeenCalledWith({ apiKey: KEY });
    const arg = generateContent.mock.calls[0][0];
    expect(arg.model).toBe("test-model");
    expect(arg.contents).toBe(PROMPT);
    expect(arg.config.responseMimeType).toBe("application/json");
    expect(arg.config.responseJsonSchema).toBe(LLM_RESPONSE_JSON_SCHEMA);
  });
});

describe("config errors", () => {
  it.each([
    ["unknown provider", "unknown"],
    ["missing provider", undefined],
    ["blank provider", "   "],
  ])("throws LlmConfigError for %s", async (_label, provider) => {
    setEnv(provider, "test-model", KEY);
    await expect(callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA)).rejects.toBeInstanceOf(LlmConfigError);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("says Bedrock is not yet implemented", async () => {
    setEnv("bedrock", "test-model", KEY);
    const p = callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA);
    await expect(p).rejects.toBeInstanceOf(LlmConfigError);
    await expect(p).rejects.toThrow("Bedrock not yet implemented");
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each([
    ["missing model", undefined, KEY, "LLM_MODEL"],
    ["blank model", "  ", KEY, "LLM_MODEL"],
    ["missing key", "test-model", undefined, "LLM_API_KEY"],
    ["blank key", "test-model", "   ", "LLM_API_KEY"],
  ])("throws LlmConfigError naming the variable for %s", async (_l, model, key, name) => {
    setEnv("google", model, key);
    const p = callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA, { timeoutMs: 1000 });
    await expect(p).rejects.toBeInstanceOf(LlmConfigError);
    await expect(p).rejects.toThrow(name);
    expect(generateContent).not.toHaveBeenCalled();
    expect(ctor).not.toHaveBeenCalled();
  });
});

describe("API errors", () => {
  it("maps a network error to LlmApiError without leaking secrets", async () => {
    generateContent.mockRejectedValue(new Error(`fetch failed ${KEY} ${PROMPT}`));
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmApiError);
    expect((err as Error).message).not.toContain(KEY);
    expect((err as Error).message).not.toContain(PROMPT);
  });

  it("includes the status for status-bearing errors", async () => {
    generateContent.mockRejectedValue(Object.assign(new Error(`quota ${KEY}`), { status: 429 }));
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmApiError);
    expect((err as Error).message).toContain("429");
    expect((err as Error).message).not.toContain(KEY);
  });

  it.each([
    ["empty text", { text: "" }],
    ["blank text", { text: "   " }],
    ["undefined text", { text: undefined }],
    ["invalid JSON", { text: "not json {" }],
  ])("throws LlmApiError for %s", async (_l, response) => {
    generateContent.mockResolvedValue(response);
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmApiError);
    expect((err as Error).message).not.toContain(KEY);
  });

  it("does not turn LlmConfigError into LlmApiError", async () => {
    setEnv("nope", "test-model", KEY);
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmConfigError);
    expect(err).not.toBeInstanceOf(LlmApiError);
  });
});

describe("timeout", () => {
  it("throws LlmTimeoutError for a hung call and aborts the signal", async () => {
    generateContent.mockImplementation(() => new Promise(() => {})); // never resolves, ignores signal
    const started = Date.now();
    await expect(callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA, { timeoutMs: 1 })).rejects.toBeInstanceOf(
      LlmTimeoutError
    );
    expect(Date.now() - started).toBeLessThan(1000);
    const signal: AbortSignal = generateContent.mock.calls[0][0].config.abortSignal;
    expect(signal.aborted).toBe(true);
  });

  it("is LlmTimeoutError, not LlmApiError, even if the SDK rejects with an abort error", async () => {
    generateContent.mockImplementation(
      ({ config }: { config: { abortSignal: AbortSignal } }) =>
        new Promise((_, reject) => {
          config.abortSignal.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
          );
        })
    );
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA, { timeoutMs: 5 }).catch(
      (e: unknown) => e
    );
    expect(err).toBeInstanceOf(LlmTimeoutError);
  });

  it("does not fire when the call is fast, and leaves no timer behind", async () => {
    vi.useFakeTimers();
    generateContent.mockResolvedValue({ text: "{}" });
    const result = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA, { timeoutMs: 10_000 });
    expect(result).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
    const signal: AbortSignal = generateContent.mock.calls[0][0].config.abortSignal;
    expect(signal.aborted).toBe(false);
  });

  it("clears the timer when the call fails", async () => {
    vi.useFakeTimers();
    generateContent.mockRejectedValue(new Error("boom"));
    await expect(
      callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA, { timeoutMs: 10_000 })
    ).rejects.toBeInstanceOf(LlmApiError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([0, -5, NaN])("ignores invalid timeoutMs %s (no timer)", async (timeoutMs) => {
    vi.useFakeTimers();
    generateContent.mockResolvedValue({ text: "{}" });
    await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA, { timeoutMs });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("mock provider (test-only)", () => {
  let dir: string;
  let fixture: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "llm-mock-"));
    fixture = join(dir, "fixture.json");
    await writeFile(fixture, JSON.stringify({ documentTitle: "Mock", findings: [] }));
    vi.stubEnv("NODE_ENV", "test");
    setEnv("mock", undefined, undefined);
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("LLM_MOCK_FIXTURE", fixture);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("returns the parsed fixture in NODE_ENV=test without touching the SDK", async () => {
    const result = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA);
    expect(result).toEqual({ documentTitle: "Mock", findings: [] });
    expect(ctor).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("does not require LLM_MODEL or LLM_API_KEY", async () => {
    delete process.env.LLM_MODEL;
    delete process.env.LLM_API_KEY;
    await expect(callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA)).resolves.toBeDefined();
  });

  it.each([["development"], ["production"], [""], [undefined]])(
    "throws LlmConfigError when NODE_ENV is %j, even if the fixture exists",
    async (nodeEnv) => {
      if (nodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
      else vi.stubEnv("NODE_ENV", nodeEnv);
      const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LlmConfigError);
      expect((err as Error).message).not.toContain(fixture);
      expect(generateContent).not.toHaveBeenCalled();
    }
  );

  it("refuses before reading the file (nonexistent path still gives LlmConfigError)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LLM_MOCK_FIXTURE", join(dir, "does-not-exist.json"));
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmConfigError);
    expect(err).not.toBeInstanceOf(LlmApiError);
  });

  it.each([[undefined], ["   "]])("throws LlmConfigError when LLM_MOCK_FIXTURE is %j", async (v) => {
    if (v === undefined) delete process.env.LLM_MOCK_FIXTURE;
    else vi.stubEnv("LLM_MOCK_FIXTURE", v);
    await expect(callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA)).rejects.toBeInstanceOf(LlmConfigError);
  });

  it("throws LlmApiError for an unreadable file, without leaking the path or key", async () => {
    vi.stubEnv("LLM_API_KEY", KEY);
    vi.stubEnv("LLM_MOCK_FIXTURE", join(dir, "missing.json"));
    const err = await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmApiError);
    expect((err as Error).message).not.toContain("missing.json");
    expect((err as Error).message).not.toContain(KEY);
  });

  it("throws LlmApiError for invalid JSON", async () => {
    await writeFile(fixture, "not json {");
    await expect(callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA)).rejects.toBeInstanceOf(LlmApiError);
  });
});
