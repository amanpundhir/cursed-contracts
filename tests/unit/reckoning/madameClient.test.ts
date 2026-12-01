// Unit tests for the browser Madame Clause client in src/reckoning/madameClient.ts.
// Every test injects a fake fetch through deps.fetch; no real network call is made.
// Requirements: 21.4, 25.1, 25.4, 25.5
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import {
  askMadame,
  buildMadameRequest,
  MADAME_CLIENT_TIMEOUT_MS,
} from "@/reckoning/madameClient";
import { getSample } from "@/lib/samples";
import {
  MADAME_MAX_HISTORY,
  MADAME_MAX_HISTORY_CHARS,
  MADAME_MAX_QUESTION_CHARS,
} from "@/lib/constants";
import type { MadameMessage, MadameReply } from "@/lib/types";

const SAMPLE = getSample("hollow-pines");
const LEVEL = SAMPLE.level;
const CONTRACT = SAMPLE.contractText;
const QUESTION = "Whisper-secret question about the haunted deposit?";
const BODY = buildMadameRequest(LEVEL, CONTRACT, QUESTION, 0, []);

const REPLY: MadameReply = {
  answer: "Ah, dearie, the cards show a costly clause.",
  quotes: [],
  questionsForOtherParty: ["Can the fee be capped?"],
};

function jsonResponse(body: unknown, status: number, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

type FetchFn = typeof fetch;

/** A fake fetch that always returns a fresh copy of the given response. */
function fakeFetch(make: () => Response) {
  return vi.fn<FetchFn>(async () => make());
}

/** A distinctive slice of the contract that must never be logged. */
const CONTRACT_PROBE = CONTRACT.trim().slice(0, 60);

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;
let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  consoleSpies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  // The client must never log the document text or the question.
  for (const spy of consoleSpies) {
    for (const args of spy.mock.calls) {
      for (const arg of args) {
        const asText = typeof arg === "string" ? arg : JSON.stringify(arg) ?? "";
        expect(asText).not.toContain(CONTRACT_PROBE);
        expect(asText).not.toContain(QUESTION);
      }
    }
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("askMadame request", () => {
  it("POSTs the body as JSON to /api/madame-clause with an abort signal", async () => {
    const fetch = fakeFetch(() => jsonResponse({ reply: REPLY }, 200));
    await askMadame(BODY, { fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/madame-clause");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual(BODY);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("askMadame response handling", () => {
  it("200 with a valid reply returns ok with the reply", async () => {
    const fetch = fakeFetch(() => jsonResponse({ reply: REPLY }, 200));
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({ ok: true, reply: REPLY });
  });

  it.each([
    ["no reply", {}],
    ["answer not a string", { reply: { ...REPLY, answer: 5 } }],
    ["quotes not strings", { reply: { ...REPLY, quotes: [1] } }],
    ["questions missing", { reply: { answer: "x", quotes: [] } }],
    ["reply is an array", { reply: [] }],
  ])("200 with a bad shape (%s) returns offline", async (_label, payload) => {
    const fetch = fakeFetch(() => jsonResponse(payload, 200));
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({ ok: false, kind: "offline" });
  });

  it("200 with a non-JSON body returns offline", async () => {
    const fetch = fakeFetch(() => new Response("not json", { status: 200 }));
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({ ok: false, kind: "offline" });
  });

  it("429 with Retry-After uses the header value", async () => {
    const fetch = fakeFetch(() => jsonResponse({}, 429, { "Retry-After": "17" }));
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({
      ok: false,
      kind: "rate-limited",
      retryAfterSec: 17,
    });
  });

  it.each([
    ["missing", undefined],
    ["non-numeric", "soon"],
    ["zero", "0"],
    ["fractional", "1.5"],
  ])("429 with a %s Retry-After defaults to 60 seconds", async (_label, header) => {
    const fetch = fakeFetch(() =>
      jsonResponse({}, 429, header === undefined ? undefined : { "Retry-After": header }),
    );
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({
      ok: false,
      kind: "rate-limited",
      retryAfterSec: 60,
    });
  });

  it.each([413, 422])("%i returns rejected with the route's message", async (status) => {
    const fetch = fakeFetch(() => jsonResponse({ message: "Too long, dearie." }, status));
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({
      ok: false,
      kind: "rejected",
      message: "Too long, dearie.",
    });
  });

  it.each([413, 422])("%i without a usable message returns rejected with a default message", async (status) => {
    const fetch = fakeFetch(() => new Response("oops", { status }));
    const outcome = await askMadame(BODY, { fetch });
    expect(outcome.ok).toBe(false);
    if (outcome.ok || outcome.kind !== "rejected") throw new Error("expected rejected");
    expect(outcome.message.length).toBeGreaterThan(0);
  });

  it.each([500, 502, 504, 400, 404, 503])("%i returns offline", async (status) => {
    const fetch = fakeFetch(() => jsonResponse({ message: "The spirits are restless." }, status));
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({ ok: false, kind: "offline" });
  });

  it("a network error returns offline", async () => {
    const fetch = vi.fn<FetchFn>(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(askMadame(BODY, { fetch })).resolves.toEqual({ ok: false, kind: "offline" });
  });

  it("a timeout aborts the request and returns offline", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    // Never answers; rejects only when the client aborts it, like a real fetch.
    const fetch = vi.fn<FetchFn>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init?.signal ?? undefined;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
    let settled = false;
    const promise = askMadame(BODY, { fetch }).finally(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(MADAME_CLIENT_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await expect(promise).resolves.toEqual({ ok: false, kind: "offline" });
  });

  it("a tiny timeoutMs is honoured", async () => {
    const fetch = vi.fn<FetchFn>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
    await expect(askMadame(BODY, { fetch, timeoutMs: 5 })).resolves.toEqual({
      ok: false,
      kind: "offline",
    });
  });
});

describe("buildMadameRequest", () => {
  it("maps level fields and findings field for field, in allFindings order", () => {
    const body = buildMadameRequest(LEVEL, CONTRACT, QUESTION, null, []);
    expect(body.documentText).toBe(CONTRACT);
    expect(body.documentTitle).toBe(LEVEL.documentTitle);
    expect(body.otherPartyName).toBe(LEVEL.otherPartyName);
    expect(body.question).toBe(QUESTION);
    expect(body.findings).toEqual(
      LEVEL.allFindings.map((f) => ({
        quote: f.quote,
        monsterType: f.monsterType,
        severity: f.severity,
        explanation: f.explanation,
      })),
    );
    for (const summary of body.findings) {
      expect(Object.keys(summary).sort()).toEqual(["explanation", "monsterType", "quote", "severity"]);
    }
  });

  it("includes the easter egg finding with its own type", () => {
    const { level, contractText } = getSample("spectresocial");
    const body = buildMadameRequest(level, contractText, QUESTION, null, []);
    expect(body.findings.map((f) => f.monsterType)).toEqual(
      level.allFindings.map((f) => f.monsterType),
    );
    expect(body.findings.some((f) => f.monsterType === "easter-egg")).toBe(true);
  });

  it("caps the question at 500 characters", () => {
    const long = "q".repeat(MADAME_MAX_QUESTION_CHARS + 50);
    const body = buildMadameRequest(LEVEL, CONTRACT, long, null, []);
    expect(body.question).toBe("q".repeat(MADAME_MAX_QUESTION_CHARS));
    expect(MADAME_MAX_QUESTION_CHARS).toBe(500);
  });

  it("keeps the last 10 history messages and cuts each text to 2,000 characters", () => {
    const history: MadameMessage[] = Array.from({ length: 14 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "madame",
      text: `${i}:` + "x".repeat(MADAME_MAX_HISTORY_CHARS + 10),
    }));
    const body = buildMadameRequest(LEVEL, CONTRACT, QUESTION, null, history);
    expect(MADAME_MAX_HISTORY).toBe(10);
    expect(MADAME_MAX_HISTORY_CHARS).toBe(2_000);
    expect(body.history).toHaveLength(MADAME_MAX_HISTORY);
    expect(body.history?.map((m) => m.role)).toEqual(history.slice(-10).map((m) => m.role));
    body.history?.forEach((m, k) => {
      expect(m.text).toBe(history[4 + k].text.slice(0, MADAME_MAX_HISTORY_CHARS));
      expect(m.text.length).toBe(MADAME_MAX_HISTORY_CHARS);
    });
  });

  it("does not mutate the history it was given", () => {
    const history: MadameMessage[] = [{ role: "user", text: "y".repeat(3_000) }];
    buildMadameRequest(LEVEL, CONTRACT, QUESTION, null, history);
    expect(history[0].text.length).toBe(3_000);
  });

  it("includes a valid focusIndex", () => {
    const last = LEVEL.allFindings.length - 1;
    expect(buildMadameRequest(LEVEL, CONTRACT, QUESTION, 0, []).focusIndex).toBe(0);
    expect(buildMadameRequest(LEVEL, CONTRACT, QUESTION, last, []).focusIndex).toBe(last);
  });

  it.each([
    ["null", null],
    ["negative", -1],
    ["past the end", LEVEL.allFindings.length],
    ["fractional", 0.5],
    ["NaN", Number.NaN],
  ])("omits a %s focusIndex", (_label, focusIndex) => {
    const body = buildMadameRequest(LEVEL, CONTRACT, QUESTION, focusIndex, []);
    expect("focusIndex" in body).toBe(false);
  });
});
