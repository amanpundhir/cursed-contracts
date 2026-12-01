import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/analysis/analyze", () => ({ analyze: vi.fn() }));

import { analyze } from "@/analysis/analyze";
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from "@/app/api/analyze/route";
import {
  ExtractionError,
  LlmApiError,
  LlmConfigError,
  LlmTimeoutError,
} from "@/analysis/errors";
import {
  MAX_EXTRACTED_BYTES,
  MSG_EMPTY_DOCUMENT,
  MSG_TOO_LONG,
} from "@/lib/constants";
import { resetAnalyzeRateLimiterForTests } from "@/lib/rateLimit";
import type { AnalysisResult } from "@/lib/types";

const analyzeMock = vi.mocked(analyze);
const FAKE_KEY = "sk-test-SECRET-KEY-12345";

let ipCounter = 0;
function freshIp(): string {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

function post(body: unknown, ip: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function fakeResult(rejected = 0): AnalysisResult {
  return {
    findings: [],
    rejectionLog: Array.from({ length: rejected }, () => ({ reason: "quote-not-found", rawFinding: {} })),
  } as unknown as AnalysisResult;
}

let errorSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetAnalyzeRateLimiterForTests();
  analyzeMock.mockReset();
  vi.stubEnv("LLM_API_KEY", FAKE_KEY);
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("non-POST methods", () => {
  it.each([
    ["GET", GET],
    ["PUT", PUT],
    ["PATCH", PATCH],
    ["DELETE", DELETE],
  ])("%s returns 405 with Allow header", async (_name, handler) => {
    const res = handler();
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "method-not-allowed" });
  });

  it("HEAD returns 405", () => {
    expect(HEAD().status).toBe(405);
  });

  it("OPTIONS returns 204 with Allow and no CORS headers", () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("POST success", () => {
  it("returns result and meta.rejectedCount, calling analyze once with the exact text", async () => {
    const result = fakeResult(3);
    analyzeMock.mockResolvedValue(result);
    const text = "  The tenant shall pay.  ";
    const res = await POST(post({ text }, freshIp()));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(body.result).toEqual(result);
    expect(body.meta.rejectedCount).toBe(3);
    expect(analyzeMock).toHaveBeenCalledTimes(1);
    expect(analyzeMock).toHaveBeenCalledWith(text);
  });
});

describe("size cap", () => {
  it("accepts text exactly at the cap", async () => {
    analyzeMock.mockResolvedValue(fakeResult());
    const res = await POST(post({ text: "a".repeat(MAX_EXTRACTED_BYTES) }, freshIp()));
    expect(res.status).toBe(200);
  });

  it("returns 413 one byte over the cap", async () => {
    const res = await POST(post({ text: "a".repeat(MAX_EXTRACTED_BYTES + 1) }, freshIp()));
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body).toEqual({ error: "too-long", message: MSG_TOO_LONG });
    expect(analyzeMock).not.toHaveBeenCalled();
  });

  it("counts UTF-8 bytes, not characters", async () => {
    // 3 bytes per char: well under the char limit, over the byte limit.
    const text = "€".repeat(Math.ceil(MAX_EXTRACTED_BYTES / 3) + 1);
    expect(text.length).toBeLessThan(MAX_EXTRACTED_BYTES);
    const res = await POST(post({ text }, freshIp()));
    expect(res.status).toBe(413);
  });

  it("rejects a huge Content-Length without reading the body", async () => {
    const req = post({ text: "hi" }, freshIp(), {
      "content-length": String(MAX_EXTRACTED_BYTES * 3),
    });
    const textSpy = vi.spyOn(req, "text");
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(textSpy).not.toHaveBeenCalled();
  });
});

describe("invalid requests", () => {
  it.each([
    ["invalid JSON", "{not json"],
    ["null body", "null"],
    ["array body", "[1,2]"],
    ["string body", '"hello"'],
    ["missing text", "{}"],
    ["non-string text", '{"text": 42}'],
  ])("422 for %s", async (_name, raw) => {
    const res = await POST(post(raw, freshIp()));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("invalid-request");
    expect(analyzeMock).not.toHaveBeenCalled();
  });

  it.each([[""], ["   \n\t "]])("422 empty-document for %j", async (text) => {
    const res = await POST(post({ text }, freshIp()));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "empty-document", message: MSG_EMPTY_DOCUMENT });
  });
});

describe("rate limiting", () => {
  it("returns 429 on the 11th request from the same IP; other IPs unaffected", async () => {
    analyzeMock.mockResolvedValue(fakeResult());
    const ip = freshIp();
    for (let i = 0; i < 10; i++) {
      expect((await POST(post({ text: "x" }, ip))).status).toBe(200);
    }
    const limited = await POST(post({ text: "x" }, ip));
    expect(limited.status).toBe(429);
    const retry = Number(limited.headers.get("Retry-After"));
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(60);
    expect(await limited.json()).toEqual({
      error: "rate-limited",
      message: "Too many requests. Please wait a moment before trying again.",
    });
    expect((await POST(post({ text: "x" }, freshIp()))).status).toBe(200);
  });

  it("uses the first x-forwarded-for entry", async () => {
    analyzeMock.mockResolvedValue(fakeResult());
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await POST(post({ text: "x" }, `${ip}, 1.1.1.${i}`));
    expect((await POST(post({ text: "x" }, `${ip}, 9.9.9.9`))).status).toBe(429);
  });

  it("resets after the window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    analyzeMock.mockResolvedValue(fakeResult());
    const ip = freshIp();
    for (let i = 0; i < 11; i++) await POST(post({ text: "x" }, ip));
    expect((await POST(post({ text: "x" }, ip))).status).toBe(429);
    vi.setSystemTime(new Date("2026-01-01T00:01:01Z"));
    expect((await POST(post({ text: "x" }, ip))).status).toBe(200);
  });

  it("applies before body parsing", async () => {
    analyzeMock.mockResolvedValue(fakeResult());
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await POST(post({ text: "x" }, ip));
    const res = await POST(post("{not json", ip));
    expect(res.status).toBe(429);
  });
});

describe("error mapping", () => {
  const SECRET_TEXT = "SUPER-SECRET-CONTRACT-TEXT";

  async function run(error: unknown): Promise<{ res: Response; raw: string }> {
    analyzeMock.mockRejectedValue(error);
    const res = await POST(post({ text: SECRET_TEXT }, freshIp()));
    const raw = await res.text();
    return { res, raw };
  }

  function consoleOutput(): string {
    return JSON.stringify([...errorSpy.mock.calls, ...logSpy.mock.calls]);
  }

  it("502 for LlmApiError with its message", async () => {
    const { res, raw } = await run(new LlmApiError("The model returned garbage."));
    expect(res.status).toBe(502);
    expect(JSON.parse(raw)).toEqual({ error: "analysis-failed", message: "The model returned garbage." });
  });

  it("504 for LlmTimeoutError with the spooky message", async () => {
    const { res, raw } = await run(new LlmTimeoutError());
    expect(res.status).toBe(504);
    expect(JSON.parse(raw)).toEqual({
      error: "timeout",
      message: "The spirits are taking too long to answer. Please try again.",
    });
  });

  it("500 for LlmConfigError without leaking env names or secrets", async () => {
    const { res, raw } = await run(
      new LlmConfigError(`LLM_API_KEY=${FAKE_KEY} LLM_PROVIDER missing LLM_MODEL`)
    );
    expect(res.status).toBe(500);
    expect(JSON.parse(raw)).toEqual({
      error: "config-error",
      message: "Server configuration error. Contact the site administrator.",
    });
    for (const secret of [FAKE_KEY, "LLM_API_KEY", "LLM_PROVIDER", "LLM_MODEL"]) {
      expect(raw).not.toContain(secret);
      expect(consoleOutput()).not.toContain(secret);
    }
  });

  it("500 for unknown errors, logging only the name", async () => {
    const { res, raw } = await run(new Error(`boom ${SECRET_TEXT} ${FAKE_KEY}`));
    expect(res.status).toBe(500);
    expect(JSON.parse(raw).error).toBe("internal-error");
    expect(consoleOutput()).not.toContain(SECRET_TEXT);
    expect(consoleOutput()).not.toContain(FAKE_KEY);
  });

  it("500 for non-Error throwables", async () => {
    const { res } = await run("a string");
    expect(res.status).toBe(500);
  });

  it.each([
    ["LlmApiError", () => new LlmApiError("a")],
    ["LlmTimeoutError", () => new LlmTimeoutError()],
    ["LlmConfigError", () => new LlmConfigError("c")],
    ["ExtractionError", () => new ExtractionError("scanned-pdf", "s")],
    ["UnknownError", () => new Error("e")],
    ["UnknownError", () => new TypeError("t")],
    ["UnknownError", () => Object.assign(new Error("x"), { name: SECRET_TEXT })],
    ["UnknownError", () => "a string"],
    ["UnknownError", () => ({ name: "LlmApiError", message: "not an Error" })],
  ])("logs exactly [api/analyze] %s", async (name, make) => {
    await run(make());
    expect(errorSpy.mock.calls).toEqual([[`[api/analyze] ${name}`]]);
  });

  it("422 for ExtractionError empty-document", async () => {
    const { res, raw } = await run(new ExtractionError("empty-document", MSG_EMPTY_DOCUMENT));
    expect(res.status).toBe(422);
    expect(JSON.parse(raw)).toEqual({ error: "empty-document", message: MSG_EMPTY_DOCUMENT });
  });

  it("413 for ExtractionError too-long", async () => {
    const { res, raw } = await run(new ExtractionError("too-long", MSG_TOO_LONG));
    expect(res.status).toBe(413);
    expect(JSON.parse(raw).error).toBe("too-long");
  });

  it("falls back to error.name when instanceof would fail", async () => {
    const impostor = Object.assign(new Error("x"), { name: "LlmTimeoutError" });
    const { res } = await run(impostor);
    expect(res.status).toBe(504);
  });

  it("never echoes the submitted text and always sets no-store", async () => {
    for (const err of [new LlmApiError("a"), new LlmTimeoutError(), new LlmConfigError("c"), new Error("e")]) {
      const { res, raw } = await run(err);
      expect(raw).not.toContain(SECRET_TEXT);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
  });
});

describe("route source", () => {
  it("does not import the PDF extractor", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/api/analyze/route.ts", "utf8");
    expect(src).not.toMatch(/analysis\/extract/);
    expect(src).not.toMatch(/pdfjs-dist/);
  });
});
