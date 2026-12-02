// The Werewolf library's shifting words (Requirements 12.8, 12.9, 22.4).
// Pure: no React, no Three.js, no canvas, so the shuffle can be unit tested
// in node.
//
// The open books in the Werewolf room show a FIXED list of decorative words.
// Every WORD_SHUFFLE_PERIOD_SEC the words swap places on the pages: the order
// and the row each word sits on are a deterministic pseudo-random arrangement
// of (book seed, step number). Nothing here ever sees clause text: the wall
// clauses, the boss parchment and the HUD are drawn by the shell and the HUD
// exactly as quoted, and this list is the only text the books can show.
//
// Under reduced motion the words stay still in their original order.

/** The decorative words on the books' pages. Decoration only: never clause text. */
export const WEREWOLF_WORDS = [
  "moon",
  "howl",
  "change",
  "sole",
  "discretion",
  "amend",
  "notice",
  "any",
  "time",
  "terms",
] as const;

export type WerewolfWord = (typeof WEREWOLF_WORDS)[number];

/** Seconds between two rearrangements of the words. */
export const WORD_SHUFFLE_PERIOD_SEC = 2.5;

/** Pages in an open book and rows of words on each page. */
export const BOOK_PAGES = 2;
export const ROWS_PER_PAGE = 6;

/** Where one decorative word sits on an open book. */
export interface WordSpot {
  readonly word: WerewolfWord;
  /** 0 = left page, 1 = right page. */
  readonly page: number;
  /** Row on the page, 0 = top. */
  readonly row: number;
  /** Indent as a fraction (0 … 1) of the space left on the row after the word. */
  readonly indent: number;
}

/**
 * Small, fast seeded PRNG (mulberry32): the same seed always gives the same
 * sequence of numbers in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which rearrangement is showing at `timeSec` (0, 1, 2, …). */
export function shuffleStep(timeSec: number): number {
  if (!Number.isFinite(timeSec) || timeSec <= 0) return 0;
  return Math.floor(timeSec / WORD_SHUFFLE_PERIOD_SEC);
}

/** Fisher–Yates shuffle of a copy of `items`, driven by `rand`. */
function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Mixes a book seed and a step number into one 32-bit PRNG seed. */
function mixSeed(seed: number, step: number): number {
  return (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(step | 0, 0x85ebca6b)) >>> 0;
}

/**
 * The words' places on a book for one step. Every word of WEREWOLF_WORDS
 * appears exactly once, each on its own row. Deterministic in (step, seed).
 *
 * Under `reducedMotion` the result ignores step and seed: the words keep their
 * original order, top to bottom, left page then right page, with no indent.
 */
export function arrangeWords(step: number, seed: number, reducedMotion: boolean): WordSpot[] {
  const rowCount = BOOK_PAGES * ROWS_PER_PAGE;
  if (reducedMotion) {
    return WEREWOLF_WORDS.map((word, i) => ({
      word,
      page: Math.floor(i / ROWS_PER_PAGE),
      row: i % ROWS_PER_PAGE,
      indent: 0,
    }));
  }
  const rand = mulberry32(mixSeed(seed, step));
  const order = shuffled(WEREWOLF_WORDS, rand);
  const rows = shuffled(
    Array.from({ length: rowCount }, (_, i) => i),
    rand,
  )
    .slice(0, order.length)
    .sort((a, b) => a - b);
  return order.map((word, i) => ({
    word,
    page: Math.floor(rows[i] / ROWS_PER_PAGE),
    row: rows[i] % ROWS_PER_PAGE,
    indent: rand(),
  }));
}
