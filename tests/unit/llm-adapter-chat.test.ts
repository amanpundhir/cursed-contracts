// Unit tests for chatLlm in src/analysis/llm-adapter.ts (the Madame Clause chat call).
// The SDK and fs reads are mocked/spied: no network calls, no real keys.
// Requirements 23.2, 23.4, 23.5, 23.6, 23.7, 23.8, 30.6.

import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContent, ctor, readFileSpy } = vi.hoisted(() => ({
  generateContent: vi.fn(),
  ctor: vi.fn(),
  readFileSpy: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
    constructor(opts: unknown) {
      ctor(opts);
    }
  },
}));

// Wrap the real readFile in a spy so we can prove when the adapter reads (or does not read) a file.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  readFileSpy.mockImplementation(actual.readFile);
  return { ...actual, readFile: readFileSpy, default: { ...actual, readFile: readFileSpy } };
});

import { callLlm, chatLlm, type ChatLlmRequest } from "../../src/analysis/llm-adapter";
import type { LlmJsonSchema } from "../../src/analysis/prompt";
import { LLM_RESPONSE_JSON_SCHEMA } from "../../src/analysis/prompt";
import { LlmApiError, LlmConfigError, LlmTimeoutError } from "../../src/analysis/errors";

// Distinctive fake values, so a leak into any error message is easy to spot.
const KEY = "SECRET-KEY-chat-q7Zx91";
const MODEL = "MODEL-chat-k3Vw55";
const SYSTEM = "SYSTEM-INSTRUCTION-madame-rules";
const PROMPT = "PROMPT-fenced-document-and-question";

// A local schema: madamePrompt.ts (which owns the real one) is written separately.
const SCHEMA: LlmJsonSchema = {
  type: "object",
  properties: {
    answer: { type: "string" },
    quotes: { type: "array", items: { type: "string" } },
    questionsForOtherParty: { type: "array", items: { type: "string" } },
  },
  required: ["answer", "quotes", "questionsForOtherParty"],
};

const REQUEST: ChatLlmRequest = { systemInstruction: SYSTEM, prompt: PROMPT, schema: SCHEMA };

// The e2e fixture, given as a path relative to the project root (vitest runs from there).
const CHAT_FIXTURE_REL = join("tests", "e2e", "fixtures", "madame-mock.json");
const CHAT_FIXTURE_JSON: unknown = JSON.parse(readFileSync(CHAT_FIXTURE_REL, "utf8"));

const LLM_VARS = [
  "LLM_PROVIDER",
  "LLM_MODEL",
  "LLM_API_KEY",
  "LLM_MOCK_FIXTURE",
  "LLM_MOCK_CHAT_FIXTURE",
] as const;

function clearLlmEnv() {
  for (const name of LLM_VARS) delete process.env[name];
}

beforeEach(() => {
  generateContent.mockReset();
  ctor.mockReset();
  readFileSpy.mockClear(); // keep the real implementation
  clearLlmEnv();
  vi.stubEnv("LLM_PROVIDER", "google");
  vi.stubEnv("LLM_MODEL", MODEL);
  vi.stubEnv("LLM_API_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
  clearLlmEnv();
  vi.useRealTimers();
});

describe("chatLlm success", () => {
  it("sends the model, prompt, schema and system instruction, and returns parsed JSON", async () => {
    generateContent.mockResolvedValue({
      text: '{"answer":"A","quotes":[],"questionsForOtherParty":[]}',
    });
    const result = await chatLlm(REQUEST);
    expect(result).toEqual({ answer: "A", quotes: [], questionsForOtherParty: [] });

    expect(ctor).toHaveBeenCalledWith({ apiKey: KEY });
    expect(generateContent).toHaveBeenCalledTimes(1);
    const arg = generateContent.mock.calls[0][0];
    expect(arg.model).toBe(MODEL);
    expect(arg.contents).toBe(PROMPT);
    expect(arg.config.responseMimeType).toBe("application/json");
    expect(arg.config.responseJsonSchema).toBe(SCHEMA);
    expect(arg.config.systemInstruction).toBe(SYSTEM);
    expect(readFileSpy).not.toHaveBeenCalled();
  });

  it("leaves callLlm's request without a system instruction", async () => {
    generateContent.mockResolvedValue({ text: "{}" });
    await callLlm(PROMPT, LLM_RESPONSE_JSON_SCHEMA);
    const arg = generateContent.mock.calls[0][0];
    expect(arg.config).not.toHaveProperty("systemInstruction");
  });

  it.each([
    ["missing model", "LLM_MODEL"],
    ["missing key", "LLM_API_KEY"],
  ])("uses the same config rules as callLlm: %s throws LlmConfigError", async (_l, name) => {
    delete process.env[name];
    const p = chatLlm(REQUEST);
    await expect(p).rejects.toBeInstanceOf(LlmConfigError);
    await expect(p).rejects.toThrow(name);
    expect(ctor).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });
});

describe("chatLlm mock provider (test-only)", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "llm-chat-mock-"));
    clearLlmEnv();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("LLM_MOCK_CHAT_FIXTURE", CHAT_FIXTURE_REL);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("returns the LLM_MOCK_CHAT_FIXTURE JSON with no network call", async () => {
    const result = await chatLlm(REQUEST);
    expect(result).toEqual(CHAT_FIXTURE_JSON);
    expect(ctor).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
    expect(readFileSpy).toHaveBeenCalledTimes(1);
  });

  it("reads LLM_MOCK_CHAT_FIXTURE, not LLM_MOCK_FIXTURE", async () => {
    const other = join(dir, "analysis.json");
    await writeFile(other, JSON.stringify({ documentTitle: "Wrong file", findings: [] }));
    vi.stubEnv("LLM_MOCK_FIXTURE", other);
    await expect(chatLlm(REQUEST)).resolves.toEqual(CHAT_FIXTURE_JSON);
  });

  it.each([["development"], ["production"], [""], [undefined]])(
    "throws LlmConfigError when NODE_ENV is %j, before reading any file",
    async (nodeEnv) => {
      if (nodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
      else vi.stubEnv("NODE_ENV", nodeEnv);
      const err = await chatLlm(REQUEST).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LlmConfigError);
      expect(readFileSpy).not.toHaveBeenCalled();
      expect(generateContent).not.toHaveBeenCalled();
    }
  );

  it("refuses outside tests even when the fixture path does not exist (config error, not file error)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LLM_MOCK_CHAT_FIXTURE", join(dir, "does-not-exist.json"));
    const err = await chatLlm(REQUEST).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmConfigError);
    expect(err).not.toBeInstanceOf(LlmApiError);
    expect(readFileSpy).not.toHaveBeenCalled();
  });

  it.each([[undefined], ["   "]])(
    "throws LlmConfigError naming LLM_MOCK_CHAT_FIXTURE when it is %j",
    async (v) => {
      if (v === undefined) delete process.env.LLM_MOCK_CHAT_FIXTURE;
      else vi.stubEnv("LLM_MOCK_CHAT_FIXTURE", v);
      // The analysis fixture being set must not stand in for the chat one.
      vi.stubEnv("LLM_MOCK_FIXTURE", CHAT_FIXTURE_REL);
      const p = chatLlm(REQUEST);
      await expect(p).rejects.toBeInstanceOf(LlmConfigError);
      await expect(p).rejects.toThrow("LLM_MOCK_CHAT_FIXTURE is not set.");
      expect(readFileSpy).not.toHaveBeenCalled();
    }
  );
});

describe("chatLlm timeout", () => {
  it("throws LlmTimeoutError for a hung call and aborts the signal", async () => {
    generateContent.mockImplementation(() => new Promise(() => {})); // never resolves
    const started = Date.now();
    await expect(chatLlm(REQUEST, { timeoutMs: 1 })).rejects.toBeInstanceOf(LlmTimeoutError);
    expect(Date.now() - started).toBeLessThan(1000);
    const signal: AbortSignal = generateContent.mock.calls[0][0].config.abortSignal;
    expect(signal.aborted).toBe(true);
  });

  it("does not fire for a fast call and leaves no timer behind", async () => {
    vi.useFakeTimers();
    generateContent.mockResolvedValue({ text: "{}" });
    await expect(chatLlm(REQUEST, { timeoutMs: 30_000 })).resolves.toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("chatLlm error messages leak no secrets or env values", () => {
  const PROVIDER_BAD = "PROVIDER-bogus-m4Tq20";
  const FIXTURE_SECRET = "FIXTURE-PATH-secret-p8Rn66.json";

  async function collectErrors(dir: string): Promise<unknown[]> {
    const errors: unknown[] = [];
    const capture = async (run: () => Promise<unknown>) => {
      errors.push(await run().then(() => new Error("expected a rejection"), (e: unknown) => e));
    };

    // Unknown provider value.
    vi.stubEnv("LLM_PROVIDER", PROVIDER_BAD);
    await capture(() => chatLlm(REQUEST));
    vi.stubEnv("LLM_PROVIDER", "google");

    // SDK errors that echo the key, model, prompt and system instruction.
    generateContent.mockRejectedValueOnce(new Error(`fetch failed ${KEY} ${MODEL} ${PROMPT} ${SYSTEM}`));
    await capture(() => chatLlm(REQUEST));
    generateContent.mockRejectedValueOnce(
      Object.assign(new Error(`quota ${KEY} ${MODEL}`), { status: 429 })
    );
    await capture(() => chatLlm(REQUEST));

    // Empty and non-JSON replies.
    generateContent.mockResolvedValueOnce({ text: "" });
    await capture(() => chatLlm(REQUEST));
    generateContent.mockResolvedValueOnce({ text: `not json ${KEY}` });
    await capture(() => chatLlm(REQUEST));

    // Timeout.
    generateContent.mockImplementationOnce(() => new Promise(() => {}));
    await capture(() => chatLlm(REQUEST, { timeoutMs: 1 }));

    // Mock provider refused outside tests, and an unreadable fixture inside tests.
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("LLM_MOCK_CHAT_FIXTURE", join(dir, FIXTURE_SECRET));
    vi.stubEnv("NODE_ENV", "production");
    await capture(() => chatLlm(REQUEST));
    vi.stubEnv("NODE_ENV", "test");
    await capture(() => chatLlm(REQUEST));

    return errors;
  }

  it("never includes the API key, model, provider value or fixture path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "llm-chat-leak-"));
    try {
      const errors = await collectErrors(dir);
      expect(errors).toHaveLength(8);
      expect(errors[0]).toBeInstanceOf(LlmConfigError);
      expect(errors[2]).toBeInstanceOf(LlmApiError);
      expect((errors[2] as Error).message).toContain("429");
      expect(errors[5]).toBeInstanceOf(LlmTimeoutError);
      expect(errors[6]).toBeInstanceOf(LlmConfigError);
      expect(errors[7]).toBeInstanceOf(LlmApiError);
      for (const err of errors) {
        expect(err).toBeInstanceOf(Error);
        const message = (err as Error).message;
        for (const secret of [KEY, MODEL, PROVIDER_BAD, FIXTURE_SECRET, dir, PROMPT, SYSTEM]) {
          expect(message).not.toContain(secret);
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
