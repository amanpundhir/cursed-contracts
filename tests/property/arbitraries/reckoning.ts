// Shared fast-check generators for the reckoning-and-flow property tests.
// Span generator: arbSpanCase. Session generators: arbSessionState, arbActions.

import fc from "fast-check";
import type { Preferences, SessionState } from "@/lib/session";
import { SAMPLE_SLUGS, type Finding, type LevelDescription } from "@/lib/types";
import { arbFinding, arbLevelDescription } from "./level";

// ── Span cases (Properties 1 to 4) ────────────────────────────────

const MAX_SPAN_TEXT = 300;
const MAX_SPAN_FINDINGS = 25;

/**
 * One text unit: mostly ASCII, plus spaces, newlines, tabs, accented and CJK
 * letters, emoji (surrogate pairs) and any code point.
 */
const arbSpanTextUnit: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: fc.string({ unit: "grapheme-ascii", minLength: 1, maxLength: 1 }), weight: 6 },
  { arbitrary: fc.constantFrom(" ", "\u00a0", "\n", "\r\n", "\t"), weight: 3 },
  { arbitrary: fc.constantFrom("é", "ß", "契", "約", "👻", "🧛", "👁️"), weight: 1 },
  { arbitrary: fc.string({ unit: "binary", minLength: 1, maxLength: 1 }), weight: 1 },
);

/**
 * Text of 0 to 300 UTF-16 code units (`text.length`, the unit spans use).
 * The cut at 300 can split a surrogate pair; that is allowed on purpose,
 * because the splitter works on code units and must not care.
 */
const arbSpanText: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: fc.constant(""), weight: 1 },
  // Short texts (fast-check's default small sizes) make overlaps likely.
  {
    arbitrary: fc
      .array(arbSpanTextUnit, { minLength: 1, maxLength: MAX_SPAN_TEXT })
      .map((units) => units.join("").slice(0, MAX_SPAN_TEXT)),
    weight: 5,
  },
  // size "max" reaches the full 300-unit range.
  {
    arbitrary: fc
      .array(arbSpanTextUnit, { minLength: 1, maxLength: MAX_SPAN_TEXT, size: "max" })
      .map((units) => units.join("").slice(0, MAX_SPAN_TEXT)),
    weight: 4,
  },
);

/** How a Finding's span is built. Relative kinds use an earlier placed Finding. */
export type SpanKind =
  | "random"
  | "identical"
  | "adjacent"
  | "nested"
  | "overlap"
  | "negative"
  | "reversed"
  | "empty"
  | "beyondEnd"
  | "nonInteger"
  | "nan"
  | "infinity"
  | "missing";

/** Weighted so about two thirds of spans are in range (random or relative) and one third invalid. */
const arbSpanKind: fc.Arbitrary<SpanKind> = fc.oneof(
  { arbitrary: fc.constant<SpanKind>("random"), weight: 8 },
  { arbitrary: fc.constant<SpanKind>("identical"), weight: 2 },
  { arbitrary: fc.constant<SpanKind>("adjacent"), weight: 2 },
  { arbitrary: fc.constant<SpanKind>("nested"), weight: 2 },
  { arbitrary: fc.constant<SpanKind>("overlap"), weight: 2 },
  {
    arbitrary: fc.constantFrom<SpanKind>(
      "negative", "reversed", "empty", "beyondEnd", "nonInteger", "nan", "infinity", "missing",
    ),
    weight: 8,
  },
);

interface SpanSpec {
  kind: SpanKind;
  /** Free random numbers, reduced with `%` once the text length is known. */
  a: number;
  b: number;
  c: number;
}

const arbSpanSpec: fc.Arbitrary<SpanSpec> = fc.record({
  kind: arbSpanKind,
  a: fc.nat(),
  b: fc.nat(),
  c: fc.nat(),
});

type Span = { start: number; end: number } | "missing";

/** Independent of src/: integer, non-empty, inside the text. */
function inRange(span: Span, length: number): span is { start: number; end: number } {
  return (
    span !== "missing" &&
    Number.isInteger(span.start) &&
    Number.isInteger(span.end) &&
    0 <= span.start &&
    span.start < span.end &&
    span.end <= length
  );
}

/** A random in-range span; needs length >= 1. */
function randomSpan(L: number, a: number, b: number): { start: number; end: number } {
  const start = a % L;
  return { start, end: start + 1 + (b % (L - start)) };
}

function resolveSpan(spec: SpanSpec, L: number, earlier: readonly Span[]): Span {
  const { kind, a, b, c } = spec;
  const placed = earlier.filter((s) => inRange(s, L));
  const ref = placed.length > 0 ? placed[c % placed.length] : undefined;
  // Fallback for valid kinds that cannot be built: random in range, or an
  // empty span when the text is empty (still the "unplaced" case there).
  const fallback = (): Span => (L === 0 ? { start: 0, end: 0 } : randomSpan(L, a, b));

  switch (kind) {
    case "random":
      return fallback();
    case "identical":
      return ref === undefined ? fallback() : { ...ref };
    case "adjacent": {
      if (ref === undefined) return fallback();
      if (ref.end < L) return { start: ref.end, end: ref.end + 1 + (b % (L - ref.end)) };
      if (ref.start > 0) return { start: a % ref.start, end: ref.start };
      return fallback();
    }
    case "nested": {
      if (ref === undefined) return fallback();
      const start = ref.start + (a % (ref.end - ref.start));
      return { start, end: start + 1 + (b % (ref.end - start)) };
    }
    case "overlap": {
      // Starts strictly inside ref and ends strictly after it.
      if (ref === undefined || ref.end - ref.start < 2 || ref.end >= L) return fallback();
      const start = ref.start + 1 + (a % (ref.end - ref.start - 1));
      return { start, end: ref.end + 1 + (b % (L - ref.end)) };
    }
    case "negative":
      return { start: -1 - (a % 10), end: b % (L + 1) };
    case "reversed": {
      const end = a % (L + 1);
      return { start: end + 1 + (b % 10), end };
    }
    case "empty": {
      const at = a % (L + 1);
      return { start: at, end: at };
    }
    case "beyondEnd": {
      const start = a % (L + 1);
      return { start, end: L + 1 + (b % 10) };
    }
    case "nonInteger": {
      const base = L === 0 ? { start: 1, end: 2 } : randomSpan(L, a, b);
      return c % 3 === 0
        ? { start: 1.5, end: Math.max(base.end, 2) }
        : c % 3 === 1
          ? { start: base.start + 0.5, end: base.end }
          : { start: base.start, end: base.end - 0.5 };
    }
    case "nan":
      return c % 2 === 0 ? { start: Number.NaN, end: b % (L + 1) } : { start: a % (L + 1), end: Number.NaN };
    case "infinity":
      return c % 2 === 0
        ? { start: a % (L + 1), end: Number.POSITIVE_INFINITY }
        : { start: Number.NEGATIVE_INFINITY, end: b % (L + 1) };
    case "missing":
      return "missing";
  }
}

function withSpan(finding: Finding, span: Span, c: number): Finding {
  if (span !== "missing") return { ...finding, startIndex: span.start, endIndex: span.end };
  // Bad data on purpose: one or both span fields absent. Finding requires
  // them, so the result is cast; the splitter must cope with it.
  const copy: Record<string, unknown> = { ...finding };
  if (c % 3 !== 1) delete copy.startIndex;
  if (c % 3 !== 2) delete copy.endIndex;
  return copy as unknown as Finding;
}

export interface SpanCase {
  text: string;
  findings: Finding[];
}

/**
 * Text (0 to 300 code units, may be empty) plus 0 to 25 otherwise valid
 * Findings (any monster type including easter-egg, any severity) whose spans
 * mix random, identical, adjacent, nested, overlapping and invalid ones.
 */
export const arbSpanCase: fc.Arbitrary<SpanCase> = fc
  .tuple(arbSpanText, fc.integer({ min: 0, max: MAX_SPAN_FINDINGS }))
  .chain(([text, n]) =>
    (n === 0
      ? fc.constant<[Finding, SpanSpec][]>([])
      : fc.tuple(...Array.from({ length: n }, (_, i) => fc.tuple(arbFinding(i), arbSpanSpec)))
    ).map((pairs): SpanCase => {
      const spans: Span[] = [];
      const findings = pairs.map(([finding, spec]) => {
        const span = resolveSpan(spec, text.length, spans);
        spans.push(span);
        return withSpan(finding, span, spec.c);
      });
      return { text, findings };
    }),
  );

// ── Session state ─────────────────────────────────────────────────

/**
 * Volume in 0..1. -0 is mapped to 0 because JSON turns -0 into 0, and the
 * round-trip test compares with deep equality.
 */
const arbVolume: fc.Arbitrary<number> = fc
  .double({ min: 0, max: 1, noNaN: true })
  .map((v) => (v === 0 ? 0 : v));

export const arbPreferences: fc.Arbitrary<Preferences> = fc.record({
  reducedScares: fc.boolean(),
  muted: fc.boolean(),
  volume: arbVolume,
  highContrastReading: fc.boolean(),
});

/**
 * Contract text that is not empty and not only whitespace. Includes
 * non-ASCII graphemes and newlines. Far below MAX_EXTRACTED_BYTES (200
 * graphemes is at most a few KB of UTF-8).
 */
export const arbContractText: fc.Arbitrary<string> = fc
  .tuple(
    fc.string({ unit: "grapheme", minLength: 0, maxLength: 200 }),
    fc.constantFrom("A", "é", "契", "👻"),
  )
  .map(([body, anchor]) => `${anchor}${body}`);

type ChoiceSlot =
  | { kind: "none" }
  | { kind: "banished"; rewrite: number }
  | { kind: "ignored" };

function arbChoiceSlot(rewriteCount: number): fc.Arbitrary<ChoiceSlot> {
  return fc.oneof(
    fc.constant<ChoiceSlot>({ kind: "none" }),
    fc
      .integer({ min: 0, max: rewriteCount - 1 })
      .map((rewrite): ChoiceSlot => ({ kind: "banished", rewrite })),
    fc.constant<ChoiceSlot>({ kind: "ignored" }),
  );
}

/** Disjoint, valid banishedChoices and ignoredIndices for one Level. */
function arbChoices(
  level: LevelDescription,
): fc.Arbitrary<Pick<SessionState, "banishedChoices" | "ignoredIndices">> {
  const n = level.allFindings.length;
  if (n === 0) {
    return fc.constant({ banishedChoices: {}, ignoredIndices: [] });
  }
  return fc
    .tuple(...level.allFindings.map((f) => arbChoiceSlot(f.rewrites.length)))
    .chain((slots) => {
      const banishedChoices: Record<number, number> = {};
      const ignored: number[] = [];
      slots.forEach((slot, i) => {
        if (slot.kind === "banished") banishedChoices[i] = slot.rewrite;
        else if (slot.kind === "ignored") ignored.push(i);
      });
      // Any order is valid; stored order is kept on read.
      return fc
        .shuffledSubarray(ignored, {
          minLength: ignored.length,
          maxLength: ignored.length,
        })
        .map((ignoredIndices) => ({ banishedChoices, ignoredIndices }));
    });
}

/** "active": a Level with non-empty contract text, choices and a slug or null. */
const arbActiveState: fc.Arbitrary<Omit<SessionState, "preferences">> =
  arbLevelDescription.chain((level) =>
    fc
      .record({
        contractText: arbContractText,
        sampleSlug: fc.option(fc.constantFrom(...SAMPLE_SLUGS), {
          nil: null,
        }),
        playedGame: fc.boolean(),
        choices: arbChoices(level),
      })
      .map(({ choices, ...rest }) => ({ ...rest, level, ...choices })),
  );

/**
 * No Level: either "empty" (contractText "") or "pending" (an upload still
 * being analysed). Choices are always empty.
 */
const arbNoLevelState: fc.Arbitrary<Omit<SessionState, "preferences">> = fc
  .oneof(fc.constant(""), arbContractText)
  .map((contractText) => ({
    contractText,
    level: null,
    sampleSlug: null,
    playedGame: false,
    banishedChoices: {},
    ignoredIndices: [],
  }));

/** Any valid SessionState: passes parseStoredSession unchanged. */
export const arbSessionState: fc.Arbitrary<SessionState> = fc
  .tuple(
    fc.oneof({ arbitrary: arbActiveState, weight: 4 }, { arbitrary: arbNoLevelState, weight: 1 }),
    arbPreferences,
  )
  .map(([state, preferences]) => ({ ...state, preferences }));

// ── Choice actions ────────────────────────────────────────────────

export type SessionAction =
  | { kind: "recordBanish"; findingIndex: number; rewriteIndex: number }
  | { kind: "recordLetItBe"; findingIndex: number }
  | { kind: "clearChoice"; findingIndex: number };

const MAX_ACTIONS = 40;

/** Finding_Indexes: valid ones (when the Level has findings) mixed with invalid ones. */
function arbFindingIndex(findingCount: number): fc.Arbitrary<number> {
  const invalid: fc.WeightedArbitrary<number>[] = [
    { arbitrary: fc.integer({ min: -5, max: -1 }), weight: 1 }, // negative
    { arbitrary: fc.integer({ min: findingCount, max: findingCount + 5 }), weight: 1 }, // too large
    { arbitrary: fc.integer({ min: 0, max: Math.max(findingCount, 1) }).map((i) => i + 0.5), weight: 1 }, // non-integer
    { arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY), weight: 1 },
  ];
  if (findingCount === 0) return fc.oneof(...invalid);
  return fc.oneof(
    { arbitrary: fc.integer({ min: 0, max: findingCount - 1 }), weight: 6 },
    ...invalid,
  );
}

/**
 * Rewrite indexes. 0..2 covers valid values and, for findings with only two
 * rewrites, the bad index 2. The rest are always bad.
 */
const arbRewriteIndex: fc.Arbitrary<number> = fc.oneof(
  { arbitrary: fc.integer({ min: 0, max: 2 }), weight: 6 },
  { arbitrary: fc.integer({ min: -3, max: -1 }), weight: 1 },
  { arbitrary: fc.integer({ min: 3, max: 6 }), weight: 1 },
  { arbitrary: fc.constantFrom(0.5, 1.5), weight: 1 },
  { arbitrary: fc.constant(Number.NaN), weight: 1 },
);

function arbAction(findingCount: number): fc.Arbitrary<SessionAction> {
  const idx = arbFindingIndex(findingCount);
  return fc.oneof(
    fc
      .tuple(idx, arbRewriteIndex)
      .map(([findingIndex, rewriteIndex]): SessionAction => ({
        kind: "recordBanish",
        findingIndex,
        rewriteIndex,
      })),
    idx.map((findingIndex): SessionAction => ({ kind: "recordLetItBe", findingIndex })),
    idx.map((findingIndex): SessionAction => ({ kind: "clearChoice", findingIndex })),
  );
}

/** 0 to 40 choice actions for the given Level (or no Level). */
export function arbActions(
  level: LevelDescription | null,
): fc.Arbitrary<SessionAction[]> {
  const n = level === null ? 0 : level.allFindings.length;
  // size "max" so long sequences (up to 40) show up, not just the default
  // small arrays of about 10.
  return fc.array(arbAction(n), {
    minLength: 0,
    maxLength: MAX_ACTIONS,
    size: "max",
  });
}

/** A valid starting SessionState together with actions sized to its Level. */
export const arbSessionWithActions: fc.Arbitrary<{
  state: SessionState;
  actions: SessionAction[];
}> = arbSessionState.chain((state) =>
  arbActions(state.level).map((actions) => ({ state, actions })),
);

// ── Damaged stored data (Property 6) ──────────────────────────────

/** Marker put in front of contract text so tests can check warnings never echo it. */
export const CONTRACT_MARKER = "Tenant-shall-pay-the-ghost ";

/** A valid SessionState whose contract text always starts with CONTRACT_MARKER. */
export const arbMarkedSessionState: fc.Arbitrary<SessionState> = arbSessionState.map(
  (s) => ({ ...s, contractText: `${CONTRACT_MARKER}${s.contractText}` }),
);

type Json = Record<string, unknown>;

/** One way to break a valid stored record so that it must fail validation. */
type Breakage = (stored: { version: number; state: Json }) => unknown;

function setField(path: string[], value: unknown): Breakage {
  return (stored) => {
    const copy = structuredClone(stored) as Json;
    let obj = copy;
    for (const key of path.slice(0, -1)) obj = obj[key] as Json;
    obj[path[path.length - 1]] = value;
    return copy;
  };
}

function deleteField(path: string[]): Breakage {
  return (stored) => {
    const copy = structuredClone(stored) as Json;
    let obj = copy;
    for (const key of path.slice(0, -1)) obj = obj[key] as Json;
    delete obj[path[path.length - 1]];
    return copy;
  };
}

/** Each of these makes the whole record invalid (wrong version, missing field, wrong type). */
const BREAKAGES: Breakage[] = [
  setField(["version"], 0),
  setField(["version"], 2),
  setField(["version"], "1"),
  setField(["version"], null),
  deleteField(["version"]),
  deleteField(["state"]),
  setField(["state"], "state"),
  setField(["state"], null),
  ...["contractText", "level", "sampleSlug", "playedGame", "banishedChoices", "ignoredIndices", "preferences"].map(
    (f) => deleteField(["state", f]),
  ),
  setField(["state", "contractText"], 42),
  setField(["state", "contractText"], null),
  setField(["state", "level"], "level"),
  setField(["state", "level"], 5),
  setField(["state", "level"], {}),
  setField(["state", "sampleSlug"], "not-a-slug"),
  setField(["state", "sampleSlug"], 3),
  setField(["state", "playedGame"], "yes"),
  setField(["state", "playedGame"], 1),
  setField(["state", "banishedChoices"], "x"),
  setField(["state", "banishedChoices"], null),
  setField(["state", "banishedChoices"], 5),
  setField(["state", "ignoredIndices"], "x"),
  setField(["state", "ignoredIndices"], {}),
  setField(["state", "ignoredIndices"], null),
  setField(["state", "preferences"], null),
  setField(["state", "preferences"], "loud"),
  setField(["state", "preferences"], {}),
  setField(["state", "preferences", "volume"], "loud"),
  setField(["state", "preferences", "volume"], null),
  setField(["state", "preferences", "muted"], "no"),
  deleteField(["state", "preferences", "reducedScares"]),
];

export interface DamagedRecord {
  /** The raw string put in storage. */
  raw: string;
  /** The contract text that was inside the record before it was damaged. */
  contractText: string;
}

/**
 * Stored strings that are guaranteed not to be a valid stored session:
 * truncated JSON of a valid record, or a valid record with one field broken.
 */
export const arbDamagedRecord: fc.Arbitrary<DamagedRecord> = arbMarkedSessionState.chain(
  (state) => {
    const stored = { version: 1, state: state as unknown as Json };
    const full = JSON.stringify(stored);
    const truncated = fc
      .integer({ min: 0, max: full.length - 1 })
      .map((n) => full.slice(0, n));
    const broken = fc
      .constantFrom(...BREAKAGES)
      .map((brk) => JSON.stringify(brk(stored)));
    return fc
      .oneof(truncated, broken)
      .map((raw) => ({ raw, contractText: state.contractText }));
  },
);

/** Any stored string at all: random text, random JSON values, or damaged records. */
export const arbAnyStoredString: fc.Arbitrary<string> = fc.oneof(
  fc.string(),
  fc.string({ unit: "grapheme" }),
  fc.jsonValue().map((v) => JSON.stringify(v)),
  fc.constantFrom("null", "[]", "{}", "42", '"text"', "true", "{\"version\":1}"),
  arbDamagedRecord.map((d) => d.raw),
);

/**
 * A valid SessionState plus a stored JSON object that is the same session
 * with extra invalid `banishedChoices` entries and `ignoredIndices` values.
 * Reading `stored` must give back exactly `state`.
 */
export const arbSessionWithInvalidExtras: fc.Arbitrary<{ state: SessionState; stored: unknown }> =
  arbSessionState.chain((state) => {
    const level = state.level;
    const n = level === null ? 0 : level.allFindings.length;
    const banishedKeys = Object.keys(state.banishedChoices).map(Number);
    const unbanished = Array.from({ length: n }, (_, i) => i).filter(
      (i) => !banishedKeys.includes(i),
    );

    // Keys that are never a valid Finding_Index.
    const badKey = fc.constantFrom(
      "-1", "1.5", "01", "abc", "NaN", "Infinity", "", " 1", "1e0",
      String(n), String(n + 3),
    );
    // Values that are never a valid rewrite index.
    const badRewrite = fc.constantFrom<unknown>(-1, 0.5, 99, "0", null, true, {});
    const badKeyEntries = fc.array(fc.tuple(badKey, fc.integer({ min: 0, max: 2 })), {
      maxLength: 4,
    });
    // A valid Finding_Index that is not banished, with a bad rewrite value.
    const badValueEntries =
      unbanished.length === 0
        ? fc.constant<[string, unknown][]>([])
        : fc.array(
            fc
              .constantFrom(...unbanished)
              .chain((i) =>
                fc
                  .oneof(
                    badRewrite,
                    // One past the last rewrite of this finding.
                    fc.constant<unknown>(level === null ? 0 : level.allFindings[i].rewrites.length),
                  )
                  .map((v): [string, unknown] => [String(i), v]),
              ),
            { maxLength: 3 },
          );

    // Ignored values that are never a valid Finding_Index (may go anywhere).
    const badIgnored = fc.array(
      fc.constantFrom<unknown>(-1, n, n + 2, 0.5, "0", null, true, {}, []),
      { maxLength: 4 },
    );
    // Duplicates and banished indexes: dropped ("first wins", "banish wins").
    // Duplicates are appended after the originals so the first copy stays first.
    const lateExtras =
      state.ignoredIndices.length + banishedKeys.length === 0
        ? fc.constant<number[]>([])
        : fc.array(fc.constantFrom(...state.ignoredIndices, ...banishedKeys), {
            maxLength: 3,
          });

    return fc
      .record({
        keyEntries: badKeyEntries,
        valueEntries: badValueEntries,
        ignored: badIgnored,
        positions: fc.array(fc.nat(), { maxLength: 4 }),
        late: lateExtras,
      })
      .map(({ keyEntries, valueEntries, ignored, positions, late }) => {
        const banishedChoices: Record<string, unknown> = { ...state.banishedChoices };
        for (const [k, v] of [...keyEntries, ...valueEntries]) banishedChoices[k] = v;

        const ignoredIndices: unknown[] = [...state.ignoredIndices];
        ignored.forEach((v, j) => {
          const at = (positions[j] ?? 0) % (ignoredIndices.length + 1);
          ignoredIndices.splice(at, 0, v);
        });
        ignoredIndices.push(...late);

        return {
          state,
          stored: { version: 1, state: { ...state, banishedChoices, ignoredIndices } },
        };
      });
  });

// ── Preferences patches (Property 8) ─────────────────────────────

/**
 * A patch as an untyped caller might send it: valid keys with valid values,
 * keys with wrong types, out-of-range or non-finite volumes, unknown keys.
 */
export const arbPreferencesPatch: fc.Arbitrary<Record<string, unknown>> = fc.record(
  {
    reducedScares: fc.oneof(fc.boolean(), fc.constantFrom<unknown>("true", 1, null)),
    muted: fc.oneof(fc.boolean(), fc.constantFrom<unknown>("false", 0, null)),
    highContrastReading: fc.oneof(fc.boolean(), fc.constantFrom<unknown>("yes", {}, null)),
    volume: fc.oneof(
      arbVolume,
      fc.double({ min: -5, max: 5, noNaN: true }).map((v) => (v === 0 ? 0 : v)),
      fc.constantFrom<unknown>(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "0.5", null),
    ),
    theme: fc.constantFrom<unknown>("dark", 3),
  },
  { requiredKeys: [] },
);

// ── Playthrough summary (Property 10) ────────────────────────────

export interface SummaryCase {
  level: LevelDescription;
  playedGame: boolean;
  /** Valid, disjoint choices (may include Easter_Egg_Findings). */
  validBanished: Record<number, number>;
  validIgnored: number[];
  /** Valid choices plus junk: out-of-range or non-integer keys and indexes, duplicates. */
  banishedChoices: Record<number, number>;
  ignoredIndices: number[];
}

/**
 * A Level (path sometimes forced to "sunrise", whatever its findings),
 * a playedGame flag, valid choices, and the same choices with invalid
 * Finding_Indexes and duplicate ignored entries mixed in.
 */
export const arbSummaryCase: fc.Arbitrary<SummaryCase> = fc
  .tuple(
    arbLevelDescription,
    fc.oneof(
      { arbitrary: fc.constant<"keep" | "sunrise">("keep"), weight: 4 },
      { arbitrary: fc.constant<"keep" | "sunrise">("sunrise"), weight: 1 },
    ),
  )
  .map(([level, mode]): LevelDescription =>
    mode === "sunrise" ? { ...level, path: "sunrise" } : level,
  )
  .chain((level) => {
    const n = level.allFindings.length;
    const badIndex = fc.constantFrom(-1, -7, n, n + 3, 0.5, 1.5, Number.NaN, Number.POSITIVE_INFINITY);
    return fc
      .record({
        playedGame: fc.boolean(),
        choices: arbChoices(level),
        badKeys: fc.array(fc.tuple(fc.constantFrom(-1, n, n + 2, 0.5), fc.nat({ max: 2 })), { maxLength: 3 }),
        badIgnored: fc.array(badIndex, { maxLength: 4 }),
        dupCount: fc.nat({ max: 3 }),
      })
      .map(({ playedGame, choices, badKeys, badIgnored, dupCount }): SummaryCase => {
        const banishedChoices: Record<number, number> = { ...choices.banishedChoices };
        for (const [k, v] of badKeys) banishedChoices[k] = v;
        const dups = choices.ignoredIndices.slice(0, dupCount);
        return {
          level,
          playedGame,
          validBanished: choices.banishedChoices,
          validIgnored: choices.ignoredIndices,
          banishedChoices,
          ignoredIndices: [...choices.ignoredIndices, ...badIgnored, ...dups],
        };
      });
  });

// ── Negotiation email (Property 13) ──────────────────────────────

/** Whitespace runs the email must collapse to one space. */
const arbWhitespaceRun: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(" ", "\n", "\r\n", "\t", "\u00a0"), { minLength: 1, maxLength: 4 })
  .map((parts) => parts.join(""));

/**
 * A title or party name: empty, whitespace only, or words joined by messy
 * whitespace with optional padding at both ends.
 */
const arbEmailName: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: fc.constant(""), weight: 1 },
  { arbitrary: arbWhitespaceRun, weight: 2 },
  {
    arbitrary: fc
      .tuple(
        fc.option(arbWhitespaceRun, { nil: "" }),
        fc.array(
          fc.tuple(
            fc.string({ unit: "grapheme-ascii", minLength: 1, maxLength: 8 }),
            arbWhitespaceRun,
          ),
          { minLength: 1, maxLength: 4 },
        ),
        fc.option(arbWhitespaceRun, { nil: "" }),
      )
      .map(([pre, words, post]) => pre + words.map(([w, ws]) => w + ws).join("") + post),
    weight: 5,
  },
);

/** Replaces each space in `s` with a whitespace run picked by `seed`. */
function messUp(s: string, seed: number): string {
  const runs = [" ", "  ", "\n", " \t ", "\r\n  "];
  let k = seed;
  return s.replace(/ /g, () => runs[k++ % runs.length]);
}

export interface EmailCase {
  level: LevelDescription;
  /** Valid choices; may banish Easter_Egg_Findings. */
  banishedChoices: Record<number, number>;
}

/**
 * A Level with blank, whitespace-only or messy `documentTitle` and
 * `otherPartyName`, findings whose quotes and rewrites have messy
 * whitespace (easter eggs included), and valid banished choices that may
 * include easter eggs.
 */
export const arbEmailCase: fc.Arbitrary<EmailCase> = fc
  .tuple(arbLevelDescription, arbEmailName, arbEmailName, fc.nat())
  .map(([level, documentTitle, otherPartyName, seed]): LevelDescription => ({
    ...level,
    documentTitle,
    otherPartyName,
    allFindings: level.allFindings.map((f, i) => ({
      ...f,
      quote: messUp(` ${f.quote} `, seed + i),
      rewrites: f.rewrites.map((r, j) => messUp(r, seed + i + j)) as Finding["rewrites"],
    })),
  }))
  .chain((level) =>
    arbChoices(level).map(({ banishedChoices }) => ({ level, banishedChoices })),
  );

// ── Kit items (Property 12) ──────────────────────────────────────

export interface KitCase {
  level: LevelDescription;
  /** Valid choices only; may banish Easter_Egg_Findings. */
  validBanished: Record<number, number>;
  /** validBanished plus invalid entries (bad keys, bad rewrite indexes on unbanished findings). */
  banishedChoices: Record<number, number>;
}

/**
 * An email case (messy whitespace, easter eggs) whose banished choices also
 * carry junk: out-of-range or non-integer Finding_Indexes, and unbanished
 * findings given a rewrite index that is negative, fractional, NaN or too large.
 */
export const arbKitCase: fc.Arbitrary<KitCase> = arbEmailCase.chain(
  ({ level, banishedChoices }) => {
    const n = level.allFindings.length;
    const unbanished = Array.from({ length: n }, (_, i) => i).filter(
      (i) => !(i in banishedChoices),
    );
    const badKeys = fc.array(
      fc.tuple(fc.constantFrom(-1, -4, n, n + 2, 0.5, 2.5), fc.nat({ max: 2 })),
      { maxLength: 3 },
    );
    const badValues =
      unbanished.length === 0
        ? fc.constant<[number, number][]>([])
        : fc.array(
            fc.constantFrom(...unbanished).chain((i) =>
              fc
                .constantFrom(
                  -1,
                  0.5,
                  Number.NaN,
                  Number.POSITIVE_INFINITY,
                  level.allFindings[i].rewrites.length,
                  level.allFindings[i].rewrites.length + 3,
                )
                .map((v): [number, number] => [i, v]),
            ),
            { maxLength: 3 },
          );
    return fc.tuple(badKeys, badValues).map(([keys, values]): KitCase => {
      const all: Record<number, number> = { ...banishedChoices };
      for (const [k, v] of [...keys, ...values]) all[k] = v;
      return { level, validBanished: banishedChoices, banishedChoices: all };
    });
  },
);
