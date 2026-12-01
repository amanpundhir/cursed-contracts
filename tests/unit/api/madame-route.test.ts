// Unit tests for POST /api/madame-clause (Requirements 22.2-22.13, 24.3-24.5, 30.5).
// chatLlm is mocked, so the real askMadameClause and finaliseReply run.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/analysis/llm-adapter", () => ({ chatLlm: vi.fn() }));

import { chatLlm } from "@/analysis/llm-adapter";
import { LlmApiError, LlmConfigError, LlmTimeoutError } from "@/analysis/errors";
import * as route from "@/app/api/madame-clause/route";
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from "@/app/api/madame-clause/route";
import {
  DISCLAIMER_LINE,
  MADAME_MAX_BODY_BYTES,
  MADAME_TIMEOUT_MS,
  MAX_EXTRACTED_BYTES,
  MSG_EMPTY_DOCUMENT,
  MSG_TOO_LONG,
} from "@/lib/constants";
import { analyzeRateLimiter, resetMadameRateLimiterForTests } from "@/lib/rateLimit";

const chatLlmMock = vi.mocked(chatLlm);

// Distinctive values that must never appear in a log line or a response.
const FAKE_ENV = {
  LLM_PROVIDER: "fakeprov-PROVIDER-SENTINEL-4d1",
  LLM_MODEL: "fake-MODEL-SENTINEL-8c2",
  LLM_API_KEY: "sk-fake-KEY-SENTINEL-77e",
} as const;
const DOC_MARKER = "DOC-SENTINEL-a91f";
const Q_MARKER = "QUESTION-SENTINEL-c03b";
const BAD = "BAD-VALUE-SENTINEL-e5d";
const NEVER_SHOWN = [DOC_MARKER, Q_MARKER, BAD, ...Object.values(FAKE_ENV)];

const RENT_QUOTE = "The Tenant shall pay rent of $900 on the first day of each month.";
const DOC_TEXT = `1. Rent. ${DOC_MARKER} ${RENT_QUOTE}`;
const QUESTION = `${Q_MARKER} Is the rent clause fair?`;
const FINDING = {
  quote: RENT_QUOTE,
  monsterType: "Vampire",
  severity: "Curse",
  explanation: "Rent is due on the first.",
};
const VALID_REPLY = {
  answer: "The stars say pay on time.",
  quotes: [],
  questionsForOtherParty: [],
};
const MSG_RATE_LIMITED =
  "Madame Clause needs a moment to rest her crystal ball. Please wait and try again.";

let ipCounter = 0;
function freshIp(): string {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    documentText: DOC_TEXT,
    documentTitle: "Test Lease",
    otherPartyName: "Landlord",
    findings: [FINDING],
    question: QUESTION,
    ...overrides,
  };
}

function without(key: string): Record<string, unknown> {
  const body = validBody();
  delete body[key];
  return body;
}

function post(body: unknown, ip = freshIp(), headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/madame-clause", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

// Every response is checked in afterEach for no-store, no CORS and no leaks.
let responses: Response[] = [];
function record(res: Response): Response {
  responses.push(res.clone());
  return res;
}
async function send(req: Request): Promise<Response> {
  return record(await POST(req));
}

type ConsoleSpy = ReturnType<typeof vi.spyOn>;
let consoleSpies: Record<"log" | "info" | "warn" | "error" | "debug", ConsoleSpy>;

function consoleOutput(): string {
  return JSON.stringify(Object.values(consoleSpies).flatMap((s) => s.mock.calls));
}

beforeEach(() => {
  resetMadameRateLimiterForTests();
  chatLlmMock.mockReset();
  responses = [];
  for (const [name, value] of Object.entries(FAKE_ENV)) vi.stubEnv(name, value);
  consoleSpies = {
    log: vi.spyOn(console, "log").mockImplementation(() => {}),
    info: vi.spyOn(console, "info").mockImplementation(() => {}),
    warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
    error: vi.spyOn(console, "error").mockImplementation(() => {}),
    debug: vi.spyOn(console, "debug").mockImplementation(() => {}),
  };
});

afterEach(async () => {
  try {
    for (const res of responses) {
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const cors = [...res.headers.keys()].filter((k) => k.toLowerCase().startsWith("access-control-"));
      expect(cors).toEqual([]);
      const raw = await res.text();
      for (const secret of NEVER_SHOWN) expect(raw).not.toContain(secret);
      expect(raw).not.toMatch(/LLM_/);
    }
    // Only console.error is used, and only as "[api/madame-clause] <ErrorName>".
    for (const name of ["log", "info", "warn", "debug"] as const) {
      expect(consoleSpies[name]).not.toHaveBeenCalled();
    }
    for (const args of consoleSpies.error.mock.calls) {
      expect(args).toHaveLength(1);
      expect(String(args[0])).toMatch(/^\[api\/madame-clause\] [A-Za-z]+$/);
    }
    const logged = consoleOutput();
    for (const secret of NEVER_SHOWN) expect(logged).not.toContain(secret);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
});

describe("module shape", () => {
  it("exports only method handlers and maxDuration = 60 (no runtime)", () => {
    expect(Object.keys(route).sort()).toEqual(
      ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT", "maxDuration"].sort(),
    );
    expect(route.maxDuration).toBe(60);
    expect("runtime" in route).toBe(false);
  });
});

describe("non-POST methods", () => {
  it.each([
    ["GET", GET],
    ["PUT", PUT],
    ["PATCH", PATCH],
    ["DELETE", DELETE],
    ["HEAD", HEAD],
  ])("%s returns 405 with Allow", async (_name, handler) => {
    const res = record(handler());
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(await res.json()).toEqual({ error: "method-not-allowed" });
  });

  it("OPTIONS returns 204 with Allow", () => {
    const res = record(OPTIONS());
    expect(res.status).toBe(204);
    expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
  });
});

describe("POST success", () => {
  it("returns 200 { reply }, appends the Disclaimer_Line and drops an invented quote (Hollow Pines)", async () => {
    const contract = readFileSync("src/samples/hollow-pines/contract.txt", "utf8");
    const fixture = JSON.parse(readFileSync("tests/e2e/fixtures/madame-mock.json", "utf8")) as {
      answer: string;
      quotes: string[];
      questionsForOtherParty: string[];
    };
    expect(fixture.quotes).toHaveLength(2);
    chatLlmMock.mockResolvedValue(fixture);

    const res = await send(
      post(
        validBody({
          documentText: contract,
          documentTitle: "Hollow Pines lease",
          otherPartyName: "Hollow Pines Property Management",
          findings: [
            { quote: fixture.quotes[0], monsterType: "Vampire", severity: "Killer", explanation: "Late fees compound." },
          ],
          focusIndex: 0,
        }),
      ),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reply: {
        answer: `${fixture.answer}\n\n${DISCLAIMER_LINE}`,
        quotes: [fixture.quotes[0]],
        questionsForOtherParty: fixture.questionsForOtherParty,
      },
    });
    expect(chatLlmMock).toHaveBeenCalledTimes(1);
    expect(MADAME_TIMEOUT_MS).toBe(30_000);
    expect(chatLlmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        systemInstruction: expect.any(String),
        prompt: expect.stringContaining(QUESTION),
        schema: expect.any(Object),
      }),
      { timeoutMs: 30_000 },
    );
  });

  it("does not append the Disclaimer_Line when the answer already has both phrases", async () => {
    const answer = "I am NOT A LAWYER, dearie, and this is Not Legal Advice.";
    chatLlmMock.mockResolvedValue({ ...VALID_REPLY, answer });
    const res = await send(post(validBody()));
    expect(res.status).toBe(200);
    expect((await res.json()).reply.answer).toBe(answer);
  });

  it("accepts values exactly at the limits", async () => {
    chatLlmMock.mockResolvedValue(VALID_REPLY);
    const res = await send(
      post(
        validBody({
          question: "q".repeat(500),
          history: Array.from({ length: 10 }, (_, i) => ({
            role: i % 2 === 0 ? "user" : "madame",
            text: "h".repeat(2000),
          })),
          findings: Array.from({ length: 25 }, () => FINDING),
          focusIndex: 24,
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(chatLlmMock).toHaveBeenCalledTimes(1);
  });
});

describe("invalid requests (422)", () => {
  const MSG_INVALID_JSON = "Request body must be valid JSON.";
  const MSG_INVALID_BODY = "Request body must be a JSON object with the chat fields.";
  const MSG_QUESTION = "question must be between 1 and 500 characters.";

  const cases: Array<[string, unknown, string?]> = [
    ["invalid JSON", `{not json ${BAD}`, MSG_INVALID_JSON],
    ["null body", "null", MSG_INVALID_BODY],
    ["array body", JSON.stringify([BAD]), MSG_INVALID_BODY],
    ["string body", JSON.stringify(BAD), MSG_INVALID_BODY],
    ["number body", "42", MSG_INVALID_BODY],
    ["missing documentText", without("documentText")],
    ["documentText not a string", validBody({ documentText: 42 })],
    ["missing documentTitle", without("documentTitle")],
    ["documentTitle not a string", validBody({ documentTitle: 7 })],
    ["otherPartyName not a string", validBody({ otherPartyName: [BAD] })],
    ["findings not a list", validBody({ findings: BAD })],
    ["too many findings", validBody({ findings: Array.from({ length: 26 }, () => FINDING) })],
    ["bad monsterType", validBody({ findings: [{ ...FINDING, monsterType: BAD }] })],
    ["bad severity", validBody({ findings: [{ ...FINDING, severity: BAD }] })],
    ["finding missing explanation", validBody({ findings: [{ ...FINDING, explanation: undefined }] })],
    ["missing question", without("question")],
    ["question not a string", validBody({ question: 42 })],
    ["empty question", validBody({ question: "" }), MSG_QUESTION],
    ["whitespace-only question", validBody({ question: "  \n\t " }), MSG_QUESTION],
    ["question over 500 characters", validBody({ question: BAD.padEnd(501, "x") }), MSG_QUESTION],
    ["history not a list", validBody({ history: BAD })],
    [
      "too many history entries",
      validBody({ history: Array.from({ length: 11 }, () => ({ role: "user", text: "hi" })) }),
    ],
    ["bad history role", validBody({ history: [{ role: BAD, text: "hi" }] })],
    ["history text too long", validBody({ history: [{ role: "user", text: BAD.padEnd(2001, "x") }] })],
    ["history entry missing text", validBody({ history: [{ role: "user" }] })],
    ["negative focusIndex", validBody({ focusIndex: -1 })],
    ["focusIndex past the end", validBody({ focusIndex: 1 })],
    ["fractional focusIndex", validBody({ focusIndex: 0.5 })],
    ["string focusIndex", validBody({ focusIndex: "0" })],
  ];

  it.each(cases)("422 invalid-request for %s, with no AI call", async (_name, body, message) => {
    const res = await send(post(body));
    expect(res.status).toBe(422);
    const json = (await res.json()) as { error: string; message: unknown };
    expect(json.error).toBe("invalid-request");
    expect(typeof json.message).toBe("string");
    expect(json.message).not.toBe("");
    if (message) expect(json.message).toBe(message);
    expect(chatLlmMock).not.toHaveBeenCalled();
  });

  it.each([[""], ["   \n\t  "]])("422 empty-document for documentText %j", async (documentText) => {
    const res = await send(post(validBody({ documentText })));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "empty-document", message: MSG_EMPTY_DOCUMENT });
    expect(chatLlmMock).not.toHaveBeenCalled();
  });
});

describe("size caps (413)", () => {
  it("rejects a declared Content-Length over the cap without reading the body", async () => {
    const req = post(validBody(), freshIp(), { "content-length": String(MADAME_MAX_BODY_BYTES + 1) });
    const textSpy = vi.spyOn(req, "text");
    const res = await send(req);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too-long", message: MSG_TOO_LONG });
    expect(textSpy).not.toHaveBeenCalled();
    expect(chatLlmMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no Content-Length", {}],
    ["a lying Content-Length", { "content-length": "100" }],
  ])("rejects an actual body over the cap with %s", async (_name, headers) => {
    const raw = "x".repeat(MADAME_MAX_BODY_BYTES + 1);
    const res = await send(post(raw, freshIp(), headers));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe("too-long");
    expect(chatLlmMock).not.toHaveBeenCalled();
  });

  it.each([
    ["ASCII", "a".repeat(MAX_EXTRACTED_BYTES + 1)],
    // 3 bytes per character: under the cap in characters, over it in bytes.
    ["multi-byte", "€".repeat(Math.ceil(MAX_EXTRACTED_BYTES / 3) + 1)],
  ])("rejects a %s documentText over MAX_EXTRACTED_BYTES inside a body under the cap", async (_name, documentText) => {
    const body = JSON.stringify(validBody({ documentText }));
    expect(Buffer.byteLength(body, "utf8")).toBeLessThan(MADAME_MAX_BODY_BYTES);
    const res = await send(post(body));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too-long", message: MSG_TOO_LONG });
    expect(chatLlmMock).not.toHaveBeenCalled();
  });

  it("accepts a documentText exactly at MAX_EXTRACTED_BYTES", async () => {
    chatLlmMock.mockResolvedValue(VALID_REPLY);
    const res = await send(post(validBody({ documentText: "a".repeat(MAX_EXTRACTED_BYTES) })));
    expect(res.status).toBe(200);
  });
});

describe("rate limiting (429)", () => {
  /** A POST whose body stream throws if anything reads it. */
  function unreadableRequest(ip: string): { req: Request; wasPulled: () => boolean } {
    let pulled = false;
    // highWaterMark 0: pull() runs only when someone actually reads the body.
    const stream = new ReadableStream<Uint8Array>(
      {
        pull() {
          pulled = true;
          throw new Error("body must not be read");
        },
      },
      { highWaterMark: 0 },
    );
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: stream,
      duplex: "half",
    };
    return { req: new Request("http://localhost/api/madame-clause", init), wasPulled: () => pulled };
  }

  it("returns 429 with Retry-After on the 11th request without reading the body", async () => {
    chatLlmMock.mockResolvedValue(VALID_REPLY);
    const ip = freshIp();
    for (let i = 0; i < 10; i++) {
      expect((await send(post(validBody(), ip))).status).toBe(200);
    }

    const { req, wasPulled } = unreadableRequest(ip);
    const textSpy = vi.spyOn(req, "text");
    const jsonSpy = vi.spyOn(req, "json");
    const res = await send(req);

    expect(res.status).toBe(429);
    const retry = Number(res.headers.get("Retry-After"));
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(60);
    expect(await res.json()).toEqual({ error: "rate-limited", message: MSG_RATE_LIMITED });
    expect(textSpy).not.toHaveBeenCalled();
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(wasPulled()).toBe(false);
    expect(req.bodyUsed).toBe(false);
    expect(chatLlmMock).toHaveBeenCalledTimes(10);

    // Another IP is unaffected.
    expect((await send(post(validBody()))).status).toBe(200);
  });

  it("uses a limiter separate from /api/analyze", async () => {
    chatLlmMock.mockResolvedValue(VALID_REPLY);
    const ip = freshIp();
    for (let i = 0; i < 11; i++) analyzeRateLimiter.check(ip);
    expect(analyzeRateLimiter.check(ip).allowed).toBe(false);
    expect((await send(post(validBody(), ip))).status).toBe(200);
    analyzeRateLimiter.reset();
  });
});

describe("error mapping", () => {
  it.each([
    ["LlmApiError", () => new LlmApiError(`api failed ${DOC_MARKER} ${FAKE_ENV.LLM_API_KEY}`), 502, "madame-failed"],
    ["LlmTimeoutError", () => new LlmTimeoutError(), 504, "timeout"],
    [
      "LlmConfigError",
      () =>
        new LlmConfigError(
          `LLM_API_KEY=${FAKE_ENV.LLM_API_KEY} LLM_PROVIDER=${FAKE_ENV.LLM_PROVIDER} LLM_MODEL=${FAKE_ENV.LLM_MODEL}`,
        ),
      500,
      "config-error",
    ],
    ["UnknownError", () => new Error(`boom ${DOC_MARKER} ${Q_MARKER} ${FAKE_ENV.LLM_API_KEY}`), 500, "internal-error"],
    // Another Error subclass: its own name is not logged.
    ["UnknownError", () => new TypeError(`type ${DOC_MARKER}`), 500, "internal-error"],
    // A name that is not on the allow-list could be anything, so it is not logged either.
    [
      "UnknownError",
      () => Object.assign(new Error("x"), { name: `Leaky${DOC_MARKER.replace(/[^A-Za-z]/g, "")}` }),
      500,
      "internal-error",
    ],
  ])("logs %s and maps to its status and code", async (name, make, status, code) => {
    chatLlmMock.mockRejectedValue(make());
    const res = await send(post(validBody()));
    expect(res.status).toBe(status);
    const json = (await res.json()) as { error: string; message: string };
    expect(json.error).toBe(code);
    expect(json.message.length).toBeGreaterThan(0);
    expect(consoleSpies.error).toHaveBeenCalledWith(`[api/madame-clause] ${name}`);
  });

  it("maps a non-Error throwable to 500 internal-error", async () => {
    chatLlmMock.mockRejectedValue(`thrown string ${DOC_MARKER}`);
    const res = await send(post(validBody()));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("internal-error");
    expect(consoleSpies.error).toHaveBeenCalledWith("[api/madame-clause] UnknownError");
  });

  it.each([
    ["answer not a string", { ...VALID_REPLY, answer: 42 }],
    ["missing quotes", { answer: "hi", questionsForOtherParty: [] }],
    ["quotes not a list", { ...VALID_REPLY, quotes: DOC_MARKER }],
    ["null", null],
    ["plain string", `just text ${DOC_MARKER}`],
  ])("malformed chatLlm output (%s) maps to 502", async (_name, output) => {
    chatLlmMock.mockResolvedValue(output);
    const res = await send(post(validBody()));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("madame-failed");
    expect(consoleSpies.error).toHaveBeenCalledWith("[api/madame-clause] LlmApiError");
  });
});
