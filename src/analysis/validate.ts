/**
 * Trust-rule validation: helpers plus the `validate` function.
 * Pure TypeScript. No Node-only or LLM-SDK imports.
 */

import {
  MONSTER_TYPES,
  SEVERITIES,
  type Finding,
  type MonsterType,
  type RejectionEntry,
  type RejectionReason,
  type Severity,
} from "@/lib/types";

/**
 * Collapse every run of whitespace into a single space and trim both ends.
 * Uses JS `\s` semantics (includes tabs, newlines, NBSP and other Unicode spaces).
 */
export function normalise(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Build a map from each index of `normalise(original)` to the index of the
 * matching character in `original`.
 *
 * Deliberate fix over design.md Step 4: leading whitespace is skipped and
 * trailing whitespace is ignored, because `normalise` trims them. Without this,
 * the map could be longer than the normalised string and every position
 * would be off. This guarantees
 * `buildNormToOrig(s).length === normalise(s).length` for every string.
 *
 * For an internal whitespace run, the entry points at the first whitespace
 * character of the run (which is the single space in the normalised text).
 * Indices are UTF-16 code unit indices, the same unit `string.length` counts.
 */
export function buildNormToOrig(original: string): number[] {
  const isSpace = (ch: string): boolean => /\s/.test(ch);
  const map: number[] = [];

  let end = original.length;
  while (end > 0 && isSpace(original[end - 1])) end--;

  let j = 0;
  while (j < end && isSpace(original[j])) j++;

  while (j < end) {
    if (isSpace(original[j])) {
      map.push(j);
      while (j < end && isSpace(original[j])) j++;
    } else {
      map.push(j);
      j++;
    }
  }
  return map;
}

// ── Per-finding rules ─────────────────────────────────────────────

const MIN_QUOTE_CHARS = 20;
const MIN_QUOTE_WORDS = 4;

function isNonBlankString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Rule 1: all required fields present, non-blank; rewrites has 2 or 3 non-blank strings. */
function hasRequiredFields(obj: Record<string, unknown>): boolean {
  const stringFields = [
    "quote",
    "monsterType",
    "severity",
    "explanation",
    "whoItHurts",
    "curseLine",
  ];
  for (const f of stringFields) {
    if (!isNonBlankString(obj[f])) return false;
  }
  const rw = obj.rewrites;
  if (!Array.isArray(rw) || (rw.length !== 2 && rw.length !== 3)) return false;
  return rw.every(isNonBlankString);
}

type RuleOutcome =
  | { ok: true; finding: Finding }
  | { ok: false; reason: RejectionReason };

function checkFinding(raw: unknown, normText: string, normToOrig: number[]): RuleOutcome {
  // Rule 1: missing-fields (also covers null / non-objects / arrays)
  if (!isPlainObject(raw) || !hasRequiredFields(raw)) {
    return { ok: false, reason: "missing-fields" };
  }
  // After Rule 1 these casts are safe: the fields are verified strings/arrays.
  const quote = raw.quote as string;
  const monsterType = raw.monsterType as string;
  const severity = raw.severity as string;

  // Rule 2: quote-too-short
  const normQuote = normalise(quote);
  if (
    normQuote.length < MIN_QUOTE_CHARS ||
    normQuote.split(" ").length < MIN_QUOTE_WORDS
  ) {
    return { ok: false, reason: "quote-too-short" };
  }

  // Rule 3: quote-not-found (whitespace-insensitive, word for word)
  // TODO(Task 10): handle duplicate occurrences (pick the one nearest the
  // LLM-supplied startIndex) and add the round-trip position check.
  // For now: first occurrence only.
  const pos = normText.indexOf(normQuote);
  if (pos === -1) {
    return { ok: false, reason: "quote-not-found" };
  }
  const startIndex = normToOrig[pos];
  const endIndex = normToOrig[pos + normQuote.length - 1] + 1;

  // Rule 4: unknown-type
  if (!(MONSTER_TYPES as readonly string[]).includes(monsterType)) {
    return { ok: false, reason: "unknown-type" };
  }

  // Rule 5: unknown-severity
  if (!(SEVERITIES as readonly string[]).includes(severity)) {
    return { ok: false, reason: "unknown-severity" };
  }

  const finding: Finding = {
    quote,
    startIndex,
    endIndex,
    monsterType: monsterType as MonsterType,
    severity: severity as Severity,
    explanation: raw.explanation as string,
    whoItHurts: raw.whoItHurts as string,
    rewrites: raw.rewrites as Finding["rewrites"],
    curseLine: raw.curseLine as string,
  };
  return { ok: true, finding };
}

/**
 * Check every raw LLM finding against the trust rules (1-5, in order,
 * stopping at the first failure). Never throws; one bad finding never
 * affects the others.
 */
export function validate(
  rawFindings: unknown[],
  extractedText: string,
): { accepted: Finding[]; rejected: RejectionEntry[] } {
  const accepted: Finding[] = [];
  const rejected: RejectionEntry[] = [];
  if (!Array.isArray(rawFindings)) return { accepted, rejected };

  const text = typeof extractedText === "string" ? extractedText : "";
  const normText = normalise(text);
  const normToOrig = buildNormToOrig(text);

  for (const raw of rawFindings) {
    let quoteForLog = "";
    try {
      if (isPlainObject(raw) && typeof raw.quote === "string") quoteForLog = raw.quote;
      const outcome = checkFinding(raw, normText, normToOrig);
      if (outcome.ok) {
        accepted.push(outcome.finding);
      } else {
        rejected.push({ quote: quoteForLog, reason: outcome.reason, rawFinding: raw });
      }
    } catch {
      // Last-resort guard (e.g. a getter that throws). Reject, never crash.
      rejected.push({ quote: quoteForLog, reason: "missing-fields", rawFinding: raw });
    }
  }
  return { accepted, rejected };
}
