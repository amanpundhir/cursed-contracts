// Pure wording helpers for the Madame_Clause_Panel and the Clause_Card
// "Ask Madame Clause" button (design §10, Requirements 18.12, 21.3, 21.6,
// 25.4, 28.5). Kept out of the components so they can be unit tested in the
// node environment.
//
// Imports only from src/lib/ (the one-connection rule).

import { DISCLAIMER_LINE } from "@/lib/constants";
import { MONSTERS } from "@/lib/monsters";
import type { Finding } from "@/lib/types";

/** Longest quote put into a Clause_Card question, ellipsis included (design §10). */
export const CARD_QUESTION_QUOTE_CHARS = 300;

/** `otherPartyName`, or "the other party" when it is blank. */
export function otherPartyLabel(otherPartyName: string): string {
  const name = otherPartyName.trim();
  return name.length > 0 ? name : "the other party";
}

/** The three starter questions, in design §10 order and wording. */
export function starterQuestions(otherPartyName: string): string[] {
  return [
    "Rank the Killer clauses for me, worst first.",
    `What should I ask ${otherPartyLabel(otherPartyName)} before I sign?`,
    "Which clause could cost me the most money?",
  ];
}

/**
 * Cuts `text` to at most `max` UTF-16 code units, ending with "…" when it was
 * cut. Never splits a surrogate pair, so an emoji is never broken in half.
 */
export function cutWithEllipsis(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = Math.max(0, max - 1);
  const last = text.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end)}…`;
}

/**
 * The question a Clause_Card puts in Madame's box (design §10):
 * `Tell me about this {Monster name} clause: "{quote, cut to 300 characters with …}". What should I do about it?`
 * At most 368 characters, so it always fits the 500-character box.
 */
export function cardQuestion(finding: Pick<Finding, "monsterType" | "quote">): string {
  const name = MONSTERS[finding.monsterType].name;
  const quote = cutWithEllipsis(finding.quote, CARD_QUESTION_QUOTE_CHARS);
  return `Tell me about this ${name} clause: "${quote}". What should I do about it?`;
}

/**
 * The answer with the Disclaimer_Line appended when it lacks "not a lawyer"
 * or "not legal advice" (case-insensitive). The route already guarantees
 * both (Requirement 24.5); this is a second line of defence for 28.5.
 */
export function withDisclaimer(answer: string): string {
  const lower = answer.toLowerCase();
  if (lower.includes("not a lawyer") && lower.includes("not legal advice")) return answer;
  const trimmed = answer.trimEnd();
  return trimmed.length === 0 ? DISCLAIMER_LINE : `${trimmed}\n\n${DISCLAIMER_LINE}`;
}

/** The answer split into non-empty paragraphs (one per line). */
export function answerParagraphs(answer: string): string[] {
  return answer
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** "Patience, dearie…" message for a 429 (design §10), with singular wording for 1. */
export function rateLimitedMessage(seconds: number): string {
  const unit = seconds === 1 ? "second" : "seconds";
  return `Patience, dearie. The crystal ball needs ${seconds} ${unit} to cool. Please try again then.`;
}
