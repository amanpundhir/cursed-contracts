// The ONLY module that talks to an LLM SDK. Everything else calls callLlm().
// Provider, model and key come from environment variables, read at call time:
//   LLM_PROVIDER ("google" | "bedrock"), LLM_MODEL, LLM_API_KEY.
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

interface GoogleConfig {
  model: string;
  apiKey: string;
}

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/**
 * Reads and checks the environment. Throws LlmConfigError before any network call.
 * Provider value is trimmed, then compared exactly (case-sensitive) to "google" / "bedrock".
 */
function readConfig(): GoogleConfig {
  const rawProvider = process.env.LLM_PROVIDER;
  if (isBlank(rawProvider)) {
    throw new LlmConfigError(
      'LLM_PROVIDER is not set. Supported providers: "google". ("bedrock" is not yet implemented.)'
    );
  }
  const provider = (rawProvider as string).trim();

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
  return { model: (model as string).trim(), apiKey: (apiKey as string).trim() };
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
  const { model, apiKey } = readConfig();

  const timeoutMs = options?.timeoutMs;
  const useTimeout =
    typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0;

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  let text: string | undefined;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const sdkCall = ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: schema,
        abortSignal: controller.signal,
      },
    });

    let response: { text?: string } | undefined;
    if (useTimeout) {
      // Race, so a hung call that ignores the abort signal still times out.
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new LlmTimeoutError());
          controller.abort();
        }, timeoutMs);
      });
      // If the timer wins, the SDK promise will later reject (abort); don't leave that unhandled.
      sdkCall.catch(() => undefined);
      response = await Promise.race([sdkCall, timeout]);
    } else {
      response = await sdkCall;
    }
    text = response?.text;
  } catch (err) {
    if (err instanceof LlmTimeoutError || err instanceof LlmConfigError) throw err;
    throw toApiError(err);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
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
