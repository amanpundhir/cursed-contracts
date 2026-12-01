// Feature: reckoning-and-flow, Property 16: Madame reply rules
// Property-based test for finaliseReply in src/analysis/madame.ts.
// **Validates: Requirements 24.4, 24.5, 24.6, 24.7, 31.10**
// Property 17 (buildChatPrompt in src/analysis/madamePrompt.ts) is further down.
// Properties 18 and 19 (POST /api/madame-clause) are at the end.

import { inspect } from "node:util";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import fc from "fast-check";

// Properties 18 and 19 mock the Chat_Function. vi.mock is hoisted to the top
// of the file, but Properties 16 and 17 never call chatLlm (finaliseReply and
// buildChatPrompt are pure), so the mock does not change what they test.
vi.mock("@/analysis/llm-adapter", () => ({ chatLlm: vi.fn() }));

import { chatLlm } from "@/analysis/llm-adapter";
import { LlmApiError, LlmConfigError, LlmTimeoutError } from "@/analysis/errors";
import { POST } from "@/app/api/madame-clause/route";
import { madameRateLimiter } from "@/lib/rateLimit";
import { finaliseReply } from "@/analysis/madame";
import {
  buildChatPrompt,
  DOCUMENT_BEGIN_MARKER,
  DOCUMENT_END_MARKER,
} from "@/analysis/madamePrompt";
import { normalise } from "@/analysis/validate";
import type { MadameRequestBody } from "@/lib/types";
import {
  DISCLAIMER_LINE,
  MADAME_MAX_ANSWER_CHARS,
  MADAME_MAX_HISTORY,
  MADAME_MAX_HISTORY_CHARS,
  MADAME_MAX_QUESTION_CHARS,
  MADAME_MAX_QUESTIONS,
  MADAME_MAX_QUOTES,
} from "@/lib/constants";
import { buildMadameRequest } from "@/reckoning/madameClient";
import {
  arbInvalidMadameCase,
  arbMadameClientCase,
  arbMadameRequest,
  arbMadameSecretCase,
  arbRawReply,
  type MadameChatOutcome,
} from "./arbitraries/reckoning";

const MIN_QUOTE_CHARS = 10;

function hasBothPhrases(s: string): boolean {
  const lower = s.toLowerCase();
  return lower.includes("not a lawyer") && lower.includes("not legal advice");
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/**
 * `part` is `full` cut to at most `max` code units: the whole of `full` when
 * it fits, otherwise its first `max` units, or `max - 1` when unit `max - 1`
 * is the first half of a surrogate pair.
 */
function expectCutOf(part: string, full: string, max: number): void {
  expect(part.length).toBeLessThanOrEqual(max);
  expect(full.startsWith(part)).toBe(true);
  if (full.length <= max) {
    expect(part).toBe(full);
  } else if (isHighSurrogate(full.charCodeAt(max - 1))) {
    expect(part.length).toBe(max - 1);
  } else {
    expect(part.length).toBe(max);
  }
}

describe("finaliseReply", () => {
  // Feature: reckoning-and-flow, Property 16: Madame reply rules
  it("Property 16: disclaimer always present and never doubled, quotes found in the document, caps respected, deterministic", () => {
    fc.assert(
      fc.property(arbRawReply, ({ raw, documentText }) => {
        const input = structuredClone(raw);
        const reply = finaliseReply(raw, documentText);

        // ── Answer (24.5, 24.6, 24.7, 31.10) ──
        expect(hasBothPhrases(reply.answer)).toBe(true);
        const trimmed = raw.answer.trim();
        // The phrases are ASCII, so dropping half a surrogate pair at the
        // cut cannot change whether they are present.
        const head = trimmed.slice(0, MADAME_MAX_ANSWER_CHARS);
        if (hasBothPhrases(head)) {
          // Already disclaimed: kept as is (cut), no Disclaimer_Line added.
          expectCutOf(reply.answer, trimmed, MADAME_MAX_ANSWER_CHARS);
        } else if (head === "") {
          expect(reply.answer).toBe(DISCLAIMER_LINE);
        } else {
          const suffix = `\n\n${DISCLAIMER_LINE}`;
          expect(reply.answer.endsWith(suffix)).toBe(true);
          const before = reply.answer.slice(0, reply.answer.length - suffix.length);
          expectCutOf(before, trimmed, MADAME_MAX_ANSWER_CHARS);
        }

        // ── Quotes (24.4, 24.6, 31.10) ──
        const normDoc = normalise(documentText);
        const isValid = (q: string): boolean => {
          const n = normalise(q);
          return n.length >= MIN_QUOTE_CHARS && normDoc.includes(n);
        };
        expect(reply.quotes.length).toBeLessThanOrEqual(MADAME_MAX_QUOTES);
        for (const q of reply.quotes) {
          expect(raw.quotes).toContain(q);
          expect(isValid(q)).toBe(true);
        }
        // Every valid input quote is kept, in input order, until the cap.
        const expectedQuotes = [...new Set(raw.quotes.filter(isValid))].slice(0, MADAME_MAX_QUOTES);
        expect(reply.quotes).toEqual(expectedQuotes);

        // ── Questions (24.6) ──
        expect(reply.questionsForOtherParty.length).toBeLessThanOrEqual(MADAME_MAX_QUESTIONS);
        const nonBlank = raw.questionsForOtherParty.map((q) => q.trim()).filter((q) => q !== "");
        expect(reply.questionsForOtherParty.length).toBe(Math.min(nonBlank.length, MADAME_MAX_QUESTIONS));
        reply.questionsForOtherParty.forEach((q, i) => {
          expect(q.trim()).not.toBe("");
          expectCutOf(q, nonBlank[i], MADAME_MAX_QUESTION_CHARS);
        });

        // ── Deterministic, input untouched ──
        expect(finaliseReply(raw, documentText)).toEqual(reply);
        expect(raw).toEqual(input);
      }),
      { numRuns: 200 },
    );
  });
});

// Feature: reckoning-and-flow, Property 17: Prompt keeps data out of the instructions
// **Validates: Requirements 24.2**

/** A fixed, harmless request; its system instruction is the baseline. */
const BASELINE_INPUT: MadameRequestBody = {
  documentText: "Baseline-document-zq81",
  documentTitle: "Baseline-title-zq82",
  otherPartyName: "Baseline-party-zq83",
  findings: [],
  question: "Baseline-question-zq84",
};

/** Labels of the six header lines, in prompt order. */
const HEADER_LABELS = [
  "DOCUMENT TITLE: ",
  "OTHER PARTY: ",
  "FINDINGS (already validated, JSON): ",
  "FOCUS CLAUSE: ",
  "CONVERSATION SO FAR (JSON): ",
  "QUESTION (JSON string): ",
] as const;

/** Every user-supplied string in a request body. */
function userStrings(body: MadameRequestBody): string[] {
  return [
    body.documentText,
    body.documentTitle,
    body.otherPartyName,
    body.question,
    ...body.findings.flatMap((f) => [f.quote, f.explanation]),
    ...(body.history ?? []).map((m) => m.text),
  ];
}

describe("buildChatPrompt", () => {
  const BASELINE = buildChatPrompt(BASELINE_INPUT).systemInstruction;

  it("baseline system instruction holds none of the baseline input strings", () => {
    for (const s of userStrings(BASELINE_INPUT)) expect(BASELINE).not.toContain(s);
  });

  // Feature: reckoning-and-flow, Property 17: Prompt keeps data out of the instructions
  it("Property 17: fixed system instruction, short fields JSON-encoded on their own lines, document fenced verbatim, deterministic", () => {
    fc.assert(
      fc.property(arbMadameRequest, (body) => {
        const input = structuredClone(body);
        const { systemInstruction, prompt } = buildChatPrompt(body);

        // ── System instruction: fixed, no user data ──
        expect(systemInstruction).toBe(BASELINE);
        for (const s of userStrings(body)) {
          // Strings that are already part of the fixed text (a marker, "",
          // a lone quote character) cannot tell us anything.
          if (!BASELINE.includes(s)) expect(systemInstruction).not.toContain(s);
        }

        // ── Document: verbatim between the BEGIN line and the last END marker ──
        const fence = `\n${DOCUMENT_BEGIN_MARKER}\n${body.documentText}\n${DOCUMENT_END_MARKER}`;
        expect(prompt.endsWith(fence)).toBe(true);
        expect(prompt.lastIndexOf(DOCUMENT_END_MARKER)).toBe(prompt.length - DOCUMENT_END_MARKER.length);

        // ── Header: exactly six lines, each a label plus one JSON value ──
        const header = prompt.slice(0, prompt.length - fence.length);
        const lines = header.split("\n");
        expect(lines).toHaveLength(HEADER_LABELS.length);

        const findings = body.findings.map((f, index) => ({
          index,
          monsterType: f.monsterType,
          severity: f.severity,
          quote: f.quote,
          explanation: f.explanation,
        }));
        const fi = body.focusIndex;
        const focus =
          fi !== undefined && Number.isInteger(fi) && fi >= 0 && fi < findings.length
            ? findings[fi]
            : "none";
        const history = (body.history ?? []).map((m) => ({ role: m.role, text: m.text }));
        const expected: unknown[] = [
          body.documentTitle,
          body.otherPartyName,
          findings,
          focus,
          history,
          body.question,
        ];

        lines.forEach((line, i) => {
          expect(line.startsWith(HEADER_LABELS[i])).toBe(true);
          const json = line.slice(HEADER_LABELS[i].length);
          expect(json).toBe(JSON.stringify(expected[i]));
          expect(JSON.parse(json)).toEqual(expected[i]);
        });
        // Each history text appears JSON-encoded in the conversation line.
        for (const m of history) expect(lines[4]).toContain(JSON.stringify(m.text));

        // ── Deterministic, input untouched ──
        expect(buildChatPrompt(body)).toEqual({ systemInstruction, prompt });
        expect(body).toEqual(input);
      }),
      { numRuns: 200 },
    );
  });
});

// ── POST /api/madame-clause (Properties 18 and 19) ────────────────

const chatLlmMock = vi.mocked(chatLlm);
const ROUTE_URL = "http://localhost/api/madame-clause";
const TEST_IP = "203.0.113.18";
const SAFE_REPLY = { answer: "The cards are quiet.", quotes: [], questionsForOtherParty: [] };

function chatRequest(raw: string, headers: Record<string, string> = {}): Request {
  return new Request(ROUTE_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": TEST_IP, ...headers },
    body: raw,
  });
}

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;

describe("POST /api/madame-clause", () => {
  let consoleSpies: Array<ReturnType<typeof vi.spyOn>> = [];

  beforeEach(() => {
    madameRateLimiter.reset();
    chatLlmMock.mockReset();
    consoleSpies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  });

  afterEach(() => {
    for (const spy of consoleSpies) spy.mockRestore();
    vi.unstubAllEnvs();
    madameRateLimiter.reset();
  });

  /** Everything written to the console so far, with errors shown in full (message and stack). */
  function consoleText(): string {
    return consoleSpies
      .flatMap((spy) => spy.mock.calls)
      .map((args: unknown[]) => args.map((a: unknown) => (typeof a === "string" ? a : inspect(a, { depth: null }))).join(" "))
      .join("\n");
  }

  // Feature: reckoning-and-flow, Property 18: Invalid chat requests never reach the AI
  // **Validates: Requirements 22.1, 22.5, 22.6**
  it(
    "Property 18: a request broken in one way gets 413 or 422 and never calls the Chat_Function; the valid original calls it once",
    async () => {
      await fc.assert(
        fc.asyncProperty(arbInvalidMadameCase, async ({ valid, invalid }) => {
          // Reset per run so 429 never masks a validation result.
          madameRateLimiter.reset();
          chatLlmMock.mockReset();
          chatLlmMock.mockResolvedValue(SAFE_REPLY);

          const ok = await POST(chatRequest(JSON.stringify(valid)));
          expect(ok.status).toBe(200);
          expect(chatLlmMock).toHaveBeenCalledTimes(1);

          chatLlmMock.mockClear();
          const res = await POST(chatRequest(invalid.raw, invalid.headers));
          expect(res.status).toBe(invalid.status);
          const json = (await res.json()) as { error: unknown; message: unknown };
          expect(json.error).toBe(invalid.error);
          expect(typeof json.message).toBe("string");
          expect(json.message).not.toBe("");
          expect(chatLlmMock).not.toHaveBeenCalled();
        }),
        { numRuns: 100 },
      );
    },
    120_000,
  );

  function applyOutcome(outcome: MadameChatOutcome): void {
    if (outcome.kind === "reply" || outcome.kind === "malformed") {
      chatLlmMock.mockResolvedValue(outcome.value);
      return;
    }
    const m = outcome.message;
    const thrown: unknown =
      outcome.throwKind === "LlmApiError"
        ? new LlmApiError(m)
        : outcome.throwKind === "LlmTimeoutError"
          ? new LlmTimeoutError(m)
          : outcome.throwKind === "LlmConfigError"
            ? new LlmConfigError(m)
            : outcome.throwKind === "Error"
              ? new Error(m)
              : outcome.throwKind === "TypeError"
                ? new TypeError(m)
                : outcome.throwKind === "string"
                  ? m
                  : { message: m, detail: m };
    chatLlmMock.mockRejectedValue(thrown);
  }

  // Feature: reckoning-and-flow, Property 19: Nothing secret is logged or returned
  // **Validates: Requirements 22.12, 26.3**
  it(
    "Property 19: no console output holds a marker; responses hold no LLM_* value and no document or question marker outside reply.quotes",
    async () => {
      await fc.assert(
        fc.asyncProperty(arbMadameSecretCase, async (c) => {
          madameRateLimiter.reset();
          chatLlmMock.mockReset();
          for (const spy of consoleSpies) spy.mockClear();
          vi.stubEnv("LLM_PROVIDER", c.secrets.provider);
          vi.stubEnv("LLM_MODEL", c.secrets.model);
          vi.stubEnv("LLM_API_KEY", c.secrets.apiKey);
          applyOutcome(c.outcome);

          try {
            const res = await POST(chatRequest(c.request.raw, c.request.headers));
            const text = await res.text();
            expect(chatLlmMock).toHaveBeenCalledTimes(c.valid ? 1 : 0);

            // Every LLM_* value in the environment, not just the three stubbed here.
            const envValues = Object.entries(process.env)
              .filter(([k, v]) => k.startsWith("LLM_") && typeof v === "string" && v.length >= 8)
              .map(([, v]) => v as string);
            const userMarkers = [c.secrets.doc, c.secrets.question];
            const headerText = [...res.headers.entries()].flat().join("\n");

            for (const secret of [...envValues, ...userMarkers]) {
              expect(headerText).not.toContain(secret);
            }
            for (const secret of envValues) expect(text).not.toContain(secret);

            // Document and question markers may only come back inside
            // reply.quotes, and only in quotes copied from the document.
            let outsideQuotes = text;
            if (res.status === 200) {
              const body = JSON.parse(text) as { reply: { quotes: string[] } };
              const normDoc = normalise(c.documentText);
              for (const q of body.reply.quotes) {
                expect(c.outcome.kind === "reply" && c.outcome.value.quotes.includes(q)).toBe(true);
                expect(normDoc.includes(normalise(q))).toBe(true);
              }
              outsideQuotes = JSON.stringify({ ...body, reply: { ...body.reply, quotes: [] } });
            }
            for (const secret of userMarkers) expect(outsideQuotes).not.toContain(secret);

            const logged = consoleText();
            for (const secret of [...envValues, ...userMarkers]) expect(logged).not.toContain(secret);
          } finally {
            vi.unstubAllEnvs();
          }
        }),
        { numRuns: 150 },
      );
    },
    120_000,
  );
});

// ── buildMadameRequest (Property 15) ──────────────────────────────

describe("buildMadameRequest", () => {
  // Feature: reckoning-and-flow, Property 15: Madame request bounds
  // **Validates: Requirements 21.4**
  it("Property 15: findings mapped field for field in order, last min(10, n) history messages each cut to 2,000, question cut to 500, focusIndex only when valid", () => {
    fc.assert(
      fc.property(arbMadameClientCase, ({ level, contractText, question, focusIndex, history }) => {
        const input = structuredClone({ level, history });
        const body = buildMadameRequest(level, contractText, question, focusIndex, history);

        expect(body.documentText).toBe(contractText);
        expect(body.documentTitle).toBe(level.documentTitle);
        expect(body.otherPartyName).toBe(level.otherPartyName);

        // Findings: exactly these four fields, in allFindings order.
        expect(body.findings).toEqual(
          level.allFindings.map((f) => ({
            quote: f.quote,
            monsterType: f.monsterType,
            severity: f.severity,
            explanation: f.explanation,
          })),
        );
        for (const f of body.findings) {
          expect(Object.keys(f).sort()).toEqual(["explanation", "monsterType", "quote", "severity"]);
        }

        // Question: a prefix of the original, at most 500 code units.
        expect(body.question.length).toBeLessThanOrEqual(MADAME_MAX_QUESTION_CHARS);
        expect(question.startsWith(body.question)).toBe(true);
        if (question.length <= MADAME_MAX_QUESTION_CHARS) expect(body.question).toBe(question);

        // History: the last min(10, n) messages, in order, each a prefix of at most 2,000.
        const sent = body.history ?? [];
        const kept = Math.min(MADAME_MAX_HISTORY, history.length);
        expect(sent.length).toBe(kept);
        const tail = history.slice(history.length - kept);
        sent.forEach((m, i) => {
          expect(m.role).toBe(tail[i].role);
          expect(m.text.length).toBeLessThanOrEqual(MADAME_MAX_HISTORY_CHARS);
          expect(tail[i].text.startsWith(m.text)).toBe(true);
          if (tail[i].text.length <= MADAME_MAX_HISTORY_CHARS) expect(m.text).toBe(tail[i].text);
        });

        // focusIndex: only when a valid integer index into findings.
        const validFocus =
          focusIndex !== null &&
          Number.isInteger(focusIndex) &&
          focusIndex >= 0 &&
          focusIndex < level.allFindings.length;
        if (validFocus) expect(body.focusIndex).toBe(focusIndex);
        else expect("focusIndex" in body).toBe(false);

        // Deterministic, inputs untouched.
        expect(buildMadameRequest(level, contractText, question, focusIndex, history)).toEqual(body);
        expect({ level, history }).toEqual(input);
      }),
      { numRuns: 200 },
    );
  });
});
