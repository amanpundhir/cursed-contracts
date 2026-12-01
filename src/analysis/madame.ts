// Madame Clause orchestrator: prompt -> chatLlm -> zod -> reply rules.
// Requirements 22.7, 24.3-24.7.
//
// SERVER-SIDE ONLY (chatLlm reads the API key). Never logs the document, the
// question, the prompt or the raw model output. LlmConfigError, LlmApiError,
// LlmTimeoutError and any unexpected error propagate unchanged; the route maps
// them to HTTP responses.

import { chatLlm } from "@/analysis/llm-adapter";
import { LlmApiError } from "@/analysis/errors";
import {
  buildChatPrompt,
  MADAME_REPLY_JSON_SCHEMA,
  MadameRawReplySchema,
  type MadameRawReply,
} from "@/analysis/madamePrompt";
import { normalise } from "@/analysis/validate";
import {
  DISCLAIMER_LINE,
  MADAME_MAX_ANSWER_CHARS,
  MADAME_MAX_QUESTION_CHARS,
  MADAME_MAX_QUESTIONS,
  MADAME_MAX_QUOTES,
  MADAME_TIMEOUT_MS,
} from "@/lib/constants";
import type { MadameReply, MadameRequestBody } from "@/lib/types";

/** Shortest quote (after normalise) worth showing; shorter ones match too easily. */
const MIN_QUOTE_CHARS = 10;

/**
 * Cut `s` to at most `max` UTF-16 code units without leaving half of a
 * surrogate pair (for example half an emoji) at the end.
 */
function cutTo(s: string, max: number): string {
  if (s.length <= max) return s;
  let cut = s.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut;
}

/**
 * Apply Madame Clause's reply rules to raw chat output (pure).
 *
 * 1. `answer` is trimmed and cut to 2,000 characters. If it lacks "not a
 *    lawyer" or "not legal advice" (case-insensitive), the Disclaimer_Line is
 *    appended after a blank line. An empty answer becomes the Disclaimer_Line.
 * 2. `quotes` keeps an entry only if its normalised form has at least 10
 *    characters and appears in the normalised document (the Validator's own
 *    `normalise`). Entries are kept exactly as given; exact duplicates are
 *    dropped; at most 5 are kept.
 * 3. `questionsForOtherParty` entries are trimmed, blanks dropped, each cut to
 *    500 characters, at most 3 kept.
 */
export function finaliseReply(raw: MadameRawReply, documentText: string): MadameReply {
  // 1. Answer and disclaimer (Requirements 24.5, 24.6, 24.7).
  let answer = cutTo(raw.answer.trim(), MADAME_MAX_ANSWER_CHARS);
  const lower = answer.toLowerCase();
  const hasDisclaimer = lower.includes("not a lawyer") && lower.includes("not legal advice");
  if (!hasDisclaimer) {
    answer = answer === "" ? DISCLAIMER_LINE : `${answer}\n\n${DISCLAIMER_LINE}`;
  }

  // 2. Quotes found in the document (Requirements 24.4, 24.6).
  const normDoc = normalise(documentText);
  const quotes: string[] = [];
  for (const entry of raw.quotes) {
    if (quotes.length >= MADAME_MAX_QUOTES) break;
    const normEntry = normalise(entry);
    if (normEntry.length < MIN_QUOTE_CHARS) continue;
    if (!normDoc.includes(normEntry)) continue;
    if (quotes.includes(entry)) continue;
    quotes.push(entry);
  }

  // 3. Questions for the other party (Requirement 24.6).
  const questionsForOtherParty: string[] = [];
  for (const q of raw.questionsForOtherParty) {
    if (questionsForOtherParty.length >= MADAME_MAX_QUESTIONS) break;
    const trimmed = q.trim();
    if (trimmed === "") continue;
    questionsForOtherParty.push(cutTo(trimmed, MADAME_MAX_QUESTION_CHARS));
  }

  return { answer, quotes, questionsForOtherParty };
}

/**
 * Ask Madame Clause one question about the document (Requirement 22.7).
 * The input must already have passed MadameRequestSchema (the route does that).
 * Logs nothing.
 */
export async function askMadameClause(input: MadameRequestBody): Promise<MadameReply> {
  const { systemInstruction, prompt } = buildChatPrompt(input);
  const rawOutput = await chatLlm(
    { systemInstruction, prompt, schema: MADAME_REPLY_JSON_SCHEMA },
    { timeoutMs: MADAME_TIMEOUT_MS },
  );
  const parsed = MadameRawReplySchema.safeParse(rawOutput);
  if (!parsed.success) {
    // Generic message on purpose: no raw model output, no document text (24.3).
    throw new LlmApiError("The AI service returned a reply in an unexpected shape.");
  }
  return finaliseReply(parsed.data, input.documentText);
}
