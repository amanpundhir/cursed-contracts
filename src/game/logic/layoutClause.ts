// Wall-clause text layout: word wrap plus the 240-character truncation
// (Requirements 15.1, 15.3, 15.5). Pure: no canvas, no DOM.
//
// Lengths are counted in Unicode code points, so an emoji such as the 😉
// wink marker counts as one character and a surrogate pair is never split.
// Whitespace runs (spaces, tabs, newlines) collapse to one space first.

/** Wall quotes longer than this are cut and end with "…" (Requirement 15.3). */
export const WALL_QUOTE_MAX_CHARS = 240;

export const ELLIPSIS = "…";

export interface ClauseLayout {
  lines: string[];
  truncated: boolean;
}

export interface ClauseLayoutOptions {
  /** Characters shown before the "…" (whitespace collapsed). */
  maxChars: number;
  maxCharsPerLine: number;
  maxLines: number;
}

/** The wall note shown when a place has more clauses than wall places. */
export function overflowNote(k: number): string {
  return `+${k} more in Read the walls`;
}

function codePoints(text: string): string[] {
  return Array.from(text);
}

/**
 * Greedy word wrap. A word that does not fit on the current line starts a new
 * line; a word longer than a whole line is hard-broken into full-width chunks.
 */
function wrap(words: string[][], width: number): string[][] {
  const lines: string[][] = [];
  let current: string[] = [];
  for (const word of words) {
    if (current.length > 0 && current.length + 1 + word.length <= width) {
      current.push(" ", ...word);
      continue;
    }
    if (current.length > 0) lines.push(current);
    let rest = word;
    while (rest.length > width) {
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    current = rest;
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

/**
 * Splits a quote into lines of at most `maxCharsPerLine` characters and at
 * most `maxLines` lines. If the collapsed quote is longer than `maxChars`,
 * the first `maxChars` characters are kept and "…" is added. If the text
 * still needs more than `maxLines` lines, the last line is cut to make room
 * for "…" and `truncated` is also true.
 */
export function layoutClauseLines(
  quote: string,
  opts: ClauseLayoutOptions,
): ClauseLayout {
  const width = Math.max(1, Math.floor(opts.maxCharsPerLine));
  const maxLines = Math.max(1, Math.floor(opts.maxLines));
  const maxChars = Math.max(0, Math.floor(opts.maxChars));

  const collapsed = codePoints(quote.replace(/\s+/g, " ").trim());
  if (collapsed.length === 0) return { lines: [], truncated: false };

  let truncated = false;
  let text = collapsed;
  if (text.length > maxChars) {
    truncated = true;
    text = codePoints(text.slice(0, maxChars).join("").trimEnd());
    text.push(ELLIPSIS);
  }

  const words = text.join("").split(" ").map(codePoints);
  let lines = wrap(words, width);

  if (lines.length > maxLines) {
    truncated = true;
    lines = lines.slice(0, maxLines);
    const last = lines[maxLines - 1];
    // Drop any "…" already in the kept text, then make room for one at the end.
    if (last[last.length - 1] === ELLIPSIS) last.pop();
    const kept = codePoints(last.slice(0, width - 1).join("").trimEnd());
    kept.push(ELLIPSIS);
    lines[maxLines - 1] = kept;
  }

  return { lines: lines.map((l) => l.join("")), truncated };
}
