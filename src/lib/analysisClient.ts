// Browser call to POST /api/analyze with de-duplication, a timeout, a shape
// check and level generation. Requirements 8.4-8.8, 26.4.
//
// Imports only from @/lib/types, @/lib/schemas and @/level/generate (pure,
// no AI call). Never from src/analysis/ (the one-connection rule).
// Never log the contract text.
import { generateLevel } from "@/level/generate";
import { AnalyzeResponseSchema } from "@/lib/schemas";
import type { LevelDescription } from "@/lib/types";

export type AnalysisOutcome =
  | { ok: true; level: LevelDescription }
  | { ok: false; kind: "rate-limited"; retryAfterSec: number; message: string | null }
  | { ok: false; kind: "failed"; status: number | null; message: string | null };

/** Client-side limit. The server's AI timeout is 30 s and its maxDuration is 60 s. */
export const ANALYSIS_CLIENT_TIMEOUT_MS = 65_000;

/** Wait used when a 429 has no valid Retry-After header. */
const DEFAULT_RETRY_AFTER_SEC = 60;

const ANALYZE_URL = "/api/analyze";

interface RequestDeps {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface CachedRequest {
  text: string;
  attempt: number;
  promise: Promise<AnalysisOutcome>;
}

/** One request per (text, attempt). Survives Strict Mode double effects and Activity hide/show. */
let cached: CachedRequest | null = null;

/**
 * Starts (or reuses) the analysis request for this text and attempt.
 * A call with the same text and attempt returns the same promise and sends no new request.
 */
export function requestAnalysis(
  text: string,
  attempt: number,
  deps?: RequestDeps,
): Promise<AnalysisOutcome> {
  if (cached && cached.text === text && cached.attempt === attempt) {
    return cached.promise;
  }
  // Wrap the global fetch so it is never called with a foreign `this` ("Illegal invocation").
  const fetchFn: typeof fetch = deps?.fetch ?? ((input, init) => fetch(input, init));
  const promise = send(text, fetchFn, deps?.timeoutMs ?? ANALYSIS_CLIENT_TIMEOUT_MS);
  cached = { text, attempt, promise };
  return promise;
}

/** Forgets the cached request. Called when a new upload starts and on "Back to the start". */
export function resetAnalysisRequests(): void {
  cached = null;
}

async function send(text: string, fetchFn: typeof fetch, timeoutMs: number): Promise<AnalysisOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetchFn(ANALYZE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
    } catch {
      return { ok: false, kind: "failed", status: null, message: null };
    }

    let body: unknown;
    let bodyRead = true;
    try {
      body = await response.json();
    } catch {
      // A timeout while reading the body counts as no response.
      if (controller.signal.aborted) {
        return { ok: false, kind: "failed", status: null, message: null };
      }
      bodyRead = false;
    }

    if (response.status === 200) {
      const parsed = bodyRead ? AnalyzeResponseSchema.safeParse(body) : null;
      if (!parsed || !parsed.success) {
        return { ok: false, kind: "failed", status: 200, message: null };
      }
      return { ok: true, level: generateLevel(parsed.data.result) };
    }

    const message = serverMessage(body);
    if (response.status === 429) {
      return {
        ok: false,
        kind: "rate-limited",
        retryAfterSec: parseRetryAfter(response.headers.get("Retry-After")),
        message,
      };
    }
    return { ok: false, kind: "failed", status: response.status, message };
  } finally {
    clearTimeout(timer);
  }
}

/** Retry-After in whole seconds (integer ≥ 1); 60 when missing or invalid. */
function parseRetryAfter(header: string | null): number {
  const value = header?.trim() ?? "";
  if (!/^\d+$/.test(value)) return DEFAULT_RETRY_AFTER_SEC;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) && seconds >= 1 ? seconds : DEFAULT_RETRY_AFTER_SEC;
}

/** The body's string `message`, or null. */
function serverMessage(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const message = (body as Record<string, unknown>).message;
  return typeof message === "string" && message.length > 0 ? message : null;
}
