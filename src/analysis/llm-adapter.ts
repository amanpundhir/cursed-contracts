// The ONLY module that talks to an LLM SDK. Everything else calls callLlm() (contract
// analysis) or chatLlm() (the Madame Clause chat).
// Provider, model and key come from environment variables, read at call time:
//   LLM_PROVIDER ("google" | "bedrock" | "mock"), LLM_MODEL, LLM_API_KEY.
// "mock" works ONLY when NODE_ENV is "test". It returns a JSON fixture from disk:
//   callLlm reads LLM_MOCK_FIXTURE, chatLlm reads LLM_MOCK_CHAT_FIXTURE.
// No model name is hard-coded here. The API key is never logged or put in an error message.
// Server-side only (reads process.env and holds the secret key).

import { GoogleGenAI } from "@google/genai";
import { LlmApiError, LlmConfigError, LlmTimeoutError } from "./errors";
import type { LlmJsonSchema } from "./prompt";

export interface CallLlmOptions {
  /**
   * Give up after this many milliseconds and throw LlmTimeoutError.
   * Values that are not positive finite numbers (0, negatives, NaN, Infinity)
   * are ignored, which means "no timeout".
   */
  timeoutMs?: number;
}

/** What chatLlm sends: the model's standing rules, the fenced data, and the reply schema. */
export interface ChatLlmRequest {
  /** Madame Clause's rules. Sent as Gemini's `config.systemInstruction`. */
  systemInstruction: string;
  /** The fenced data (document, findings, conversation, question). */
  prompt: string;
  schema: LlmJsonSchema;
}

/** Which environment variable names the mock fixture for each public function. */
type MockFixtureVar = "LLM_MOCK_FIXTURE" | "LLM_MOCK_CHAT_FIXTURE";

type GoogleConfig = { kind: "google"; model: string; apiKey: string };
type LlmConfig = GoogleConfig | { kind: "mock"; fixturePath: string };

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/**
 * NODE_ENV as the running process sees it.
 *
 * Deliberately NOT written as `process.env.NODE_ENV`, nor via an alias like
 * `const env = process.env; env.NODE_ENV`. Next.js (Turbopack) replaces those at build
 * time with "development" (next dev) or "production" (next build), which would hide the
 * real value Playwright sets and make "test" unreachable in the e2e server. Building the
 * key at run time forces a true lookup. The mock provider therefore works only when the
 * server process itself was started with NODE_ENV=test.
 */
function runtimeNodeEnv(): string | undefined {
  const key = ["NODE", "ENV"].join("_");
  return process.env[key];
}

/**
 * Reads and checks the environment. Throws LlmConfigError before any network call.
 * Provider value is trimmed, then compared exactly (case-sensitive) to "google" / "bedrock" / "mock".
 *
 * "mock" is a test-only provider. It is accepted ONLY when NODE_ENV is exactly "test";
 * in every other mode (development, production, unset, anything else) it is refused here,
 * before any file is read. `mockFixtureVar` names the variable that holds the fixture path.
 * Error messages may name a variable but never include its value.
 */
function readConfig(mockFixtureVar: MockFixtureVar): LlmConfig {
  const rawProvider = process.env.LLM_PROVIDER;
  if (isBlank(rawProvider)) {
    throw new LlmConfigError(
      'LLM_PROVIDER is not set. Supported providers: "google". ("bedrock" is not yet implemented.)'
    );
  }
  const provider = (rawProvider as string).trim();

  if (provider === "mock") {
    // Checked first, so no fixture variable or file is touched outside tests.
    if (runtimeNodeEnv() !== "test") {
      throw new LlmConfigError(
        'The "mock" LLM provider is only allowed when NODE_ENV is "test".'
      );
    }
    const fixturePath = process.env[mockFixtureVar];
    if (isBlank(fixturePath)) {
      throw new LlmConfigError(`${mockFixtureVar} is not set.`);
    }
    return { kind: "mock", fixturePath: (fixturePath as string).trim() };
  }
  if (provider === "bedrock") {
    throw new LlmConfigError("Bedrock not yet implemented");
  }
  if (provider !== "google") {
    throw new LlmConfigError(
      'LLM_PROVIDER is not a supported value. Supported providers: "google". ("bedrock" is not yet implemented.)'
    );
  }

  const model = process.env.LLM_MODEL;
  if (isBlank(model)) {
    throw new LlmConfigError("LLM_MODEL is not set.");
  }
  const apiKey = process.env.LLM_API_KEY;
  if (isBlank(apiKey)) {
    throw new LlmConfigError("LLM_API_KEY is not set.");
  }
  return { kind: "google", model: (model as string).trim(), apiKey: (apiKey as string).trim() };
}

/** Turns anything the SDK throws into a safe, human-readable LlmApiError. */
function toApiError(err: unknown): LlmApiError {
  if (typeof err === "object" && err !== null) {
    // The SDK's ApiError carries a numeric HTTP status (e.g. 429 for quota).
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && Number.isFinite(status)) {
      return new LlmApiError(`The AI service returned an error (status ${status}).`);
    }
  }
  // Network failures and anything else. Deliberately generic: raw messages could echo request details.
  return new LlmApiError("The AI service could not be reached or failed unexpectedly.");
}

/** One call's timeout: an abort signal for the SDK, a race helper, and cleanup. */
interface TimeoutRace {
  signal: AbortSignal;
  /** Races `work` against the timeout (if any). A hung call that ignores abort still times out. */
  race<T>(work: Promise<T>): Promise<T>;
  /** Clears the timer. Always call it in `finally`, so no timer is left behind. */
  clear(): void;
}

function createTimeoutRace(timeoutMs: number | undefined): TimeoutRace {
  const useTimeout =
    typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {
    signal: controller.signal,
    race: async <T>(work: Promise<T>): Promise<T> => {
      if (!useTimeout) return work;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new LlmTimeoutError());
          controller.abort();
        }, timeoutMs);
      });
      // If the timer wins, `work` may reject later (abort); don't leave that unhandled.
      work.catch(() => undefined);
      return Promise.race([work, timeout]);
    },
    clear: () => {
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

/** Test-only: returns the parsed JSON fixture. Nothing contract-specific lives in this file. */
async function readMockJson(fixturePath: string, timeout: TimeoutRace): Promise<unknown> {
  try {
    const raw = await timeout.race(readFixture(fixturePath));
    return JSON.parse(raw) as unknown;
  } catch (err) {
    if (err instanceof LlmTimeoutError) throw err;
    throw new LlmApiError("The mock fixture could not be read or is not valid JSON.");
  }
}

/**
 * Calls Gemini with structured JSON output and returns the parsed reply.
 * `systemInstruction` is sent only when given, so callLlm's request is unchanged.
 */
async function generateJson(
  config: GoogleConfig,
  contents: string,
  schema: LlmJsonSchema,
  timeout: TimeoutRace,
  systemInstruction?: string
): Promise<unknown> {
  let text: string | undefined;
  try {
    const ai = new GoogleGenAI({ apiKey: config.apiKey });
    const sdkCall = ai.models.generateContent({
      model: config.model,
      contents,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: schema,
        abortSignal: timeout.signal,
        ...(systemInstruction !== undefined ? { systemInstruction } : {}),
      },
    });

    const response: { text?: string } | undefined = await timeout.race(sdkCall);
    text = response?.text;
  } catch (err) {
    if (err instanceof LlmTimeoutError || err instanceof LlmConfigError) throw err;
    throw toApiError(err);
  } finally {
    timeout.clear();
  }

  if (typeof text !== "string" || text.trim() === "") {
    throw new LlmApiError("The AI service returned an empty response.");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new LlmApiError("The AI service returned a response that was not valid JSON.");
  }
}

/** The shared path for callLlm and chatLlm: config, then mock fixture or Gemini. */
async function requestJson(
  mockFixtureVar: MockFixtureVar,
  contents: string,
  schema: LlmJsonSchema,
  options: CallLlmOptions | undefined,
  systemInstruction?: string
): Promise<unknown> {
  const config = readConfig(mockFixtureVar);
  const timeout = createTimeoutRace(options?.timeoutMs);
  try {
    if (config.kind === "mock") {
      return await readMockJson(config.fixturePath, timeout);
    }
    return await generateJson(config, contents, schema, timeout, systemInstruction);
  } finally {
    timeout.clear();
  }
}

/**
 * Sends `prompt` to the configured LLM and returns the parsed JSON.
 * The result is `unknown` on purpose: the caller (analyze.ts) establishes its shape with zod.
 *
 * @throws LlmConfigError  bad or missing environment configuration (no network call is made)
 * @throws LlmTimeoutError the call took longer than options.timeoutMs
 * @throws LlmApiError     network/SDK failure, empty response, or response that is not JSON
 */
export async function callLlm(
  prompt: string,
  schema: LlmJsonSchema,
  options?: CallLlmOptions
): Promise<unknown> {
  return requestJson("LLM_MOCK_FIXTURE", prompt, schema, options);
}

/**
 * The grounded chat call for Madame Clause. Same provider rules, errors and timeout as
 * callLlm, plus a system instruction. In mock mode it returns the JSON in the file named
 * by LLM_MOCK_CHAT_FIXTURE. The result is `unknown`: the caller (madame.ts) checks its
 * shape with zod.
 *
 * @throws LlmConfigError  bad or missing environment configuration (no network call is made)
 * @throws LlmTimeoutError the call took longer than options.timeoutMs
 * @throws LlmApiError     network/SDK failure, empty response, or response that is not JSON
 */
export async function chatLlm(
  request: ChatLlmRequest,
  options?: CallLlmOptions
): Promise<unknown> {
  return requestJson(
    "LLM_MOCK_CHAT_FIXTURE",
    request.prompt,
    request.schema,
    options,
    request.systemInstruction
  );
}

/** Test-only helper. Dynamic imports keep fs/path out of the module's top level. */
async function readFixture(fixturePath: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  return readFile(path.resolve(process.cwd(), fixturePath), "utf8");
}
