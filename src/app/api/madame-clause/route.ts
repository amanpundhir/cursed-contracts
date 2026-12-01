// POST /api/madame-clause — answers one question about the player's document.
// Requirements 22.1-22.13, 24.3, 26.3, 29.5. Mirrors src/app/api/analyze/route.ts.
//
// Route files may only export HTTP handlers and segment config, so the rate
// limiter lives in src/lib/rateLimit.ts. No `runtime` export (Requirement 22.13).
//
// Same-origin only: no CORS headers are sent. OPTIONS answers with Allow only.
// Never log or return LLM_* env vars, the document text, the question or the prompt.
import { loggableErrorName } from "@/analysis/errors";
import { askMadameClause } from "@/analysis/madame";
import { MadameRequestSchema } from "@/analysis/madamePrompt";
import {
  MADAME_MAX_BODY_BYTES,
  MAX_EXTRACTED_BYTES,
  MSG_EMPTY_DOCUMENT,
  MSG_TOO_LONG,
  utf8ByteLength,
} from "@/lib/constants";
import { madameRateLimiter } from "@/lib/rateLimit";

export const maxDuration = 60;

const ALLOW = "POST, OPTIONS";

const MSG_RATE_LIMITED =
  "Madame Clause needs a moment to rest her crystal ball. Please wait and try again.";
const MSG_INVALID_JSON = "Request body must be valid JSON.";
const MSG_INVALID_BODY = "Request body must be a JSON object with the chat fields.";
const MSG_FAILED = "The crystal ball has gone cloudy. Please try again in a moment.";
const MSG_TIMEOUT = "The spirits are taking too long to answer. Please try again in a moment.";
const MSG_CONFIG =
  "Madame Clause cannot reach the spirit world tonight. Server configuration error: contact the site administrator.";
const MSG_INTERNAL = "Something stirred in the dark on our side. Please try again in a moment.";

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

function tooLong(): Response {
  return json({ error: "too-long", message: MSG_TOO_LONG }, 413);
}

function mapError(error: unknown): Response {
  const name = loggableErrorName(error);
  // Log the error class only, and only if it is one of ours: messages (and
  // names set by other code) can contain document text or config details.
  console.error(`[api/madame-clause] ${name}`);

  if (name === "LlmApiError") {
    return json({ error: "madame-failed", message: MSG_FAILED }, 502);
  }
  if (name === "LlmTimeoutError") {
    return json({ error: "timeout", message: MSG_TIMEOUT }, 504);
  }
  if (name === "LlmConfigError") {
    return json({ error: "config-error", message: MSG_CONFIG }, 500);
  }
  return json({ error: "internal-error", message: MSG_INTERNAL }, 500);
}

export async function POST(request: Request): Promise<Response> {
  // 1. Rate limit first, before touching the body (22.2, 22.3).
  const limit = madameRateLimiter.check(clientIp(request));
  if (!limit.allowed) {
    return json({ error: "rate-limited", message: MSG_RATE_LIMITED }, 429, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  // 2. Cheap pre-check on the declared size (22.4).
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MADAME_MAX_BODY_BYTES) {
    return tooLong();
  }

  // 3. Actual size: Content-Length can be missing or wrong (22.4).
  const raw = await request.text();
  if (utf8ByteLength(raw) > MADAME_MAX_BODY_BYTES) {
    return tooLong();
  }

  // 4. JSON (22.5).
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "invalid-request", message: MSG_INVALID_JSON }, 422);
  }

  // 5. Schema (22.5). The schema's own messages never echo field values; a
  // root-level issue (body not an object) gets a fixed message instead of zod's default.
  const parsed = MadameRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const message = issue && issue.path.length > 0 ? issue.message : MSG_INVALID_BODY;
    return json({ error: "invalid-request", message }, 422);
  }
  const input = parsed.data;

  // 6. Empty document (22.6).
  if (input.documentText.trim() === "") {
    return json({ error: "empty-document", message: MSG_EMPTY_DOCUMENT }, 422);
  }

  // 7. Document size in UTF-8 bytes (22.4).
  if (utf8ByteLength(input.documentText) > MAX_EXTRACTED_BYTES) {
    return tooLong();
  }

  // 8. Ask (22.7, 22.8). 9. Map errors (22.9, 22.12, 24.3).
  try {
    const reply = await askMadameClause(input);
    return json({ reply }, 200);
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
