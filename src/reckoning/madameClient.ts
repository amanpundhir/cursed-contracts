// Browser call to POST /api/madame-clause (design §10 and §13,
// Requirements 21.4, 25.1, 25.4, 25.5, 26.4).
//
// Imports only from src/lib/ (the one-connection rule).
// Never log the document text or the question.

import {
  MADAME_MAX_HISTORY,
  MADAME_MAX_HISTORY_CHARS,
  MADAME_MAX_QUESTION_CHARS,
} from "@/lib/constants";
import type {
  LevelDescription,
  MadameMessage,
  MadameReply,
  MadameRequestBody,
} from "@/lib/types";

export type MadameOutcome =
  | { ok: true; reply: MadameReply }
  /** 500, 502, 504, any other unexpected status, network error, timeout or bad body. */
  | { ok: false; kind: "offline" }
  | { ok: false; kind: "rate-limited"; retryAfterSec: number }
  /** 413 or 422: the route's message, so the panel can show it and keep the question. */
  | { ok: false; kind: "rejected"; message: string };

/** Client-side limit. The server's AI timeout is 30 s and its maxDuration is 60 s. */
export const MADAME_CLIENT_TIMEOUT_MS = 45_000;

/** Wait used when a 429 has no valid Retry-After header. */
const DEFAULT_RETRY_AFTER_SEC = 60;

/** Used when a 413 or 422 body carries no message. */
const DEFAULT_REJECTED_MESSAGE =
  "Madame Clause cannot read that question. Please shorten or change it and try again.";

const MADAME_URL = "/api/madame-clause";

interface AskDeps {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Builds the request body for one question.
 * - `findings` maps `level.allFindings` field for field, in order.
 * - `question` is cut to MADAME_MAX_QUESTION_CHARS.
 * - `focusIndex` is sent only when it is a valid index into `findings`.
 * - `history` keeps the last MADAME_MAX_HISTORY messages, each cut to
 *   MADAME_MAX_HISTORY_CHARS, so the client never trips the route's limits.
 */
export function buildMadameRequest(
  level: LevelDescription,
  contractText: string,
  question: string,
  focusIndex: number | null,
  history: readonly MadameMessage[],
): MadameRequestBody {
  const findings = level.allFindings.map((finding) => ({
    quote: finding.quote,
    monsterType: finding.monsterType,
    severity: finding.severity,
    explanation: finding.explanation,
  }));

  const body: MadameRequestBody = {
    documentText: contractText,
    documentTitle: level.documentTitle,
    otherPartyName: level.otherPartyName,
    findings,
    question: question.slice(0, MADAME_MAX_QUESTION_CHARS),
    history: history.slice(-MADAME_MAX_HISTORY).map((message) => ({
      role: message.role,
      text: message.text.slice(0, MADAME_MAX_HISTORY_CHARS),
    })),
  };

  if (
    focusIndex !== null &&
    Number.isInteger(focusIndex) &&
    focusIndex >= 0 &&
    focusIndex < findings.length
  ) {
    body.focusIndex = focusIndex;
  }
  return body;
}

/** Sends one question. Never throws; every failure becomes a MadameOutcome. */
export async function askMadame(body: MadameRequestBody, deps?: AskDeps): Promise<MadameOutcome> {
  // Wrap the global fetch so it is never called with a foreign `this` ("Illegal invocation").
  const fetchFn: typeof fetch = deps?.fetch ?? ((input, init) => fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps?.timeoutMs ?? MADAME_CLIENT_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetchFn(MADAME_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      return { ok: false, kind: "offline" };
    }

    if (response.status === 429) {
      return {
        ok: false,
        kind: "rate-limited",
        retryAfterSec: parseRetryAfter(response.headers.get("Retry-After")),
      };
    }

    if (response.status !== 200 && response.status !== 413 && response.status !== 422) {
      return { ok: false, kind: "offline" };
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      // Unreadable body, or the timeout fired while reading it.
      if (response.status === 200 || controller.signal.aborted) {
        return { ok: false, kind: "offline" };
      }
      json = null;
    }

    if (response.status === 200) {
      const reply = readReply(json);
      return reply ? { ok: true, reply } : { ok: false, kind: "offline" };
    }
    return { ok: false, kind: "rejected", message: serverMessage(json) ?? DEFAULT_REJECTED_MESSAGE };
  } finally {
    clearTimeout(timer);
  }
}

/** `{ reply: { answer: string, quotes: string[], questionsForOtherParty: string[] } }`, or null. */
function readReply(json: unknown): MadameReply | null {
  if (!isRecord(json) || !isRecord(json.reply)) return null;
  const { answer, quotes, questionsForOtherParty } = json.reply;
  if (typeof answer !== "string" || !isStringArray(quotes) || !isStringArray(questionsForOtherParty)) {
    return null;
  }
  return { answer, quotes: [...quotes], questionsForOtherParty: [...questionsForOtherParty] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Retry-After in whole seconds (integer ≥ 1); 60 when missing or invalid. */
function parseRetryAfter(header: string | null): number {
  const value = header?.trim() ?? "";
  if (!/^\d+$/.test(value)) return DEFAULT_RETRY_AFTER_SEC;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) && seconds >= 1 ? seconds : DEFAULT_RETRY_AFTER_SEC;
}

/** The body's non-empty string `message`, or null. */
function serverMessage(json: unknown): string | null {
  if (!isRecord(json)) return null;
  const message = json.message;
  return typeof message === "string" && message.trim().length > 0 ? message : null;
}
