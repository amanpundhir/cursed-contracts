// Unit tests for the browser analysis client in src/lib/analysisClient.ts.
// Every test injects a fake fetch through deps.fetch; no real network call is made.
// Requirements: 8.4, 8.5, 8.6, 8.7, 8.8
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import {
  ANALYSIS_CLIENT_TIMEOUT_MS,
  requestAnalysis,
  resetAnalysisRequests,
} from "@/lib/analysisClient";
import { generateLevel } from "@/level/generate";
import type { AnalysisResult, Finding } from "@/lib/types";

const TEXT =
  "Hollow Test Lease. The Tenant shall pay a late fee of $500 for every day rent is late. " +
  "This lease renews automatically every year unless cancelled 180 days in advance.";

function finding(quote: string, overrides: Partial<Finding>): Finding {
  const startIndex = TEXT.indexOf(quote);
  if (startIndex < 0) throw new Error(`quote not in TEXT: ${quote}`);
  return {
    quote,
    startIndex,
    endIndex: startIndex + quote.length,
    monsterType: "Vampire",
    severity: "Curse",
    explanation: "This costs you money.",
    whoItHurts: "You, the tenant.",
    rewrites: ["Remove this clause.", "Cap the fee at $25."],
    curseLine: "Your coins are mine!",
    ...overrides,
  };
}

const RESULT: AnalysisResult = {
  documentTitle: "Hollow Test Lease",
  documentType: "lease",
  otherPartyName: "Hollow Test Landlord",
  findings: [
    finding("The Tenant shall pay a late fee of $500 for every day rent is late.", {
      severity: "Killer",
    }),
    finding("This lease renews automatically every year unless cancelled 180 days in advance.", {
      monsterType: "Zombie",
      curseLine: "You can never leave!",
    }),
  ],
  rejectionLog: [],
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

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;
let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  resetAnalysisRequests();
  consoleSpies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  // The client must never log the contract text (or anything containing it).
  for (const spy of consoleSpies) {
    for (const args of spy.mock.calls) {
      for (const arg of args) {
        const asText = typeof arg === "string" ? arg : JSON.stringify(arg) ?? "";
        expect(asText).not.toContain("late fee of $500");
      }
    }
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("request de-duplication", () => {
  it("sends one request for repeated calls with the same text and attempt", async () => {
    const fetch = fakeFetch(() => jsonResponse({ result: RESULT }, 200));
    const a = requestAnalysis(TEXT, 0, { fetch });
    const b = requestAnalysis(TEXT, 0, { fetch });
    expect(b).toBe(a);
    await a;
    await requestAnalysis(TEXT, 0, { fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends a new request for a new attempt", async () => {
    const fetch = fakeFetch(() => jsonResponse({ result: RESULT }, 200));
    await requestAnalysis(TEXT, 0, { fetch });
    await requestAnalysis(TEXT, 1, { fetch });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("resetAnalysisRequests clears the cache", async () => {
    const fetch = fakeFetch(() => jsonResponse({ result: RESULT }, 200));
    await requestAnalysis(TEXT, 0, { fetch });
    resetAnalysisRequests();
    await requestAnalysis(TEXT, 0, { fetch });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("POSTs the text as JSON to /api/analyze with an abort signal", async () => {
    const fetch = fakeFetch(() => jsonResponse({ result: RESULT }, 200));
    await requestAnalysis(TEXT, 0, { fetch });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/analyze");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ text: TEXT });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("response handling", () => {
  it("200 with a valid body returns the Level from generateLevel(result)", async () => {
    const fetch = fakeFetch(() => jsonResponse({ result: RESULT, meta: { rejectedCount: 0 } }, 200));
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({ ok: true, level: generateLevel(RESULT) });
  });

  it("200 with a bad shape returns failed with status 200 and no message", async () => {
    const fetch = fakeFetch(() =>
      jsonResponse({ result: { ...RESULT, findings: [{ quote: "x" }] } }, 200),
    );
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({ ok: false, kind: "failed", status: 200, message: null });
  });

  it("200 with a non-JSON body returns failed with status 200", async () => {
    const fetch = fakeFetch(() => new Response("not json", { status: 200 }));
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({ ok: false, kind: "failed", status: 200, message: null });
  });

  it("429 with Retry-After uses the header value", async () => {
    const fetch = fakeFetch(() =>
      jsonResponse({ message: "Too many summonings." }, 429, { "Retry-After": "17" }),
    );
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({
      ok: false,
      kind: "rate-limited",
      retryAfterSec: 17,
      message: "Too many summonings.",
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
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({ ok: false, kind: "rate-limited", retryAfterSec: 60, message: null });
  });

  it("500 with a message returns failed with the status and message", async () => {
    const fetch = fakeFetch(() => jsonResponse({ message: "The spirits are restless." }, 500));
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({
      ok: false,
      kind: "failed",
      status: 500,
      message: "The spirits are restless.",
    });
  });

  it("500 without a string message returns failed with message null", async () => {
    const fetch = fakeFetch(() => jsonResponse({ message: 42 }, 500));
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({ ok: false, kind: "failed", status: 500, message: null });
  });

  it("a network error returns failed with status null", async () => {
    const fetch = vi.fn<FetchFn>(async () => {
      throw new TypeError("Failed to fetch");
    });
    const outcome = await requestAnalysis(TEXT, 0, { fetch });
    expect(outcome).toEqual({ ok: false, kind: "failed", status: null, message: null });
  });

  it("a timeout aborts the request and returns failed with status null", async () => {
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
    const promise = requestAnalysis(TEXT, 0, { fetch }).finally(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(ANALYSIS_CLIENT_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await expect(promise).resolves.toEqual({
      ok: false,
      kind: "failed",
      status: null,
      message: null,
    });
  });
});
