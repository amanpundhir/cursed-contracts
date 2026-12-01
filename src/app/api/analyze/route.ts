// POST /api/analyze — analyses contract text and returns an AnalysisResult.
// Requirements 7.1-7.11, 6.13.
//
// Route files may only export HTTP handlers and segment config, so the rate
// limiter lives in src/lib/rateLimit.ts. This file must stay free of PDF code
// (PDF reading happens in the browser).
//
// Same-origin only: no CORS headers are sent. OPTIONS answers with Allow only.
// Never log or return LLM_* env vars, the contract text, or the prompt.
import { analyze } from "@/analysis/analyze";
import { loggableErrorName } from "@/analysis/errors";
import { MSG_EMPTY_DOCUMENT, MSG_TOO_LONG, MAX_EXTRACTED_BYTES, utf8ByteLength } from "@/lib/constants";
import { analyzeRateLimiter } from "@/lib/rateLimit";

export const maxDuration = 60;

const ALLOW = "POST, OPTIONS";
/** Content-Length above this is rejected without reading the body (JSON escaping overhead allowed). */
const MAX_CONTENT_LENGTH = MAX_EXTRACTED_BYTES * 2 + 1024;

const MSG_RATE_LIMITED = "Too many requests. Please wait a moment before trying again.";
const MSG_TIMEOUT = "The spirits are taking too long to answer. Please try again.";
const MSG_CONFIG = "Server configuration error. Contact the site administrator.";
const MSG_INTERNAL = "Something went wrong on our side. Please try again.";
const MSG_INVALID = 'Request body must be JSON in the form { "text": "<contract text>" }.';

function json(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return "unknown";
}

function mapError(error: unknown): Response {
  const name = loggableErrorName(error);
  // Log the error class only, and only if it is one of ours: messages (and
  // names set by other code) can contain contract text or config details.
  console.error(`[api/analyze] ${name}`);

  if (name === "LlmApiError") {
    return json({ error: "analysis-failed", message: (error as Error).message }, 502);
  }
  if (name === "LlmTimeoutError") {
    return json({ error: "timeout", message: MSG_TIMEOUT }, 504);
  }
  if (name === "ExtractionError") {
    const { code, message } = error as Error & { code: string };
    if (code === "too-long") return json({ error: "too-long", message: MSG_TOO_LONG }, 413);
    return json({ error: code, message }, 422);
  }
  if (name === "LlmConfigError") {
    return json({ error: "config-error", message: MSG_CONFIG }, 500);
  }
  return json({ error: "internal-error", message: MSG_INTERNAL }, 500);
}

export async function POST(request: Request): Promise<Response> {
  // (a) Rate limit first, before touching the body.
  const limit = analyzeRateLimiter.check(clientIp(request));
  if (!limit.allowed) {
    return json({ error: "rate-limited", message: MSG_RATE_LIMITED }, 429, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  // (b) Cheap pre-check on the declared size.
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_CONTENT_LENGTH) {
    return json({ error: "too-long", message: MSG_TOO_LONG }, 413);
  }

  // (c) Parse safely.
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return json({ error: "invalid-request", message: MSG_INVALID }, 422);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return json({ error: "invalid-request", message: MSG_INVALID }, 422);
  }
  const text = (body as Record<string, unknown>).text;
  if (typeof text !== "string") {
    return json({ error: "invalid-request", message: MSG_INVALID }, 422);
  }

  // (d) Empty input.
  if (text.trim().length === 0) {
    return json({ error: "empty-document", message: MSG_EMPTY_DOCUMENT }, 422);
  }

  // (e) Size cap in UTF-8 bytes.
  if (utf8ByteLength(text) > MAX_EXTRACTED_BYTES) {
    return json({ error: "too-long", message: MSG_TOO_LONG }, 413);
  }

  // (f) Analyse.
  try {
    const result = await analyze(text);
    return json({ result, meta: { rejectedCount: result.rejectionLog.length } }, 200);
  } catch (error) {
    return mapError(error);
  }
}

function methodNotAllowed(): Response {
  return json({ error: "method-not-allowed" }, 405, { Allow: ALLOW });
}

export const GET = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const HEAD = methodNotAllowed;

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: { Allow: ALLOW, "Cache-Control": "no-store" },
  });
}
