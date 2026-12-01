// Session_Store: the one typed session object for the current tab.
//
// Holds the contract text, the Level, the player's choices and the comfort
// Preferences, and keeps them in sessionStorage under one key.
//
// Rules for this file:
// - Imports only from @/lib/types, @/lib/schemas and @/lib/constants.
//   Never from src/analysis/, src/game/, src/reckoning/ or src/lib/samples.ts.
// - No React. The hooks live in src/lib/useSession.ts.
// - No window or sessionStorage access at import time, so the module is safe
//   to import while Next.js prerenders pages on the server.
// - Warning messages never include contract text.
import { z } from "zod";
import { MAX_EXTRACTED_BYTES, utf8ByteLength } from "@/lib/constants";
import { LevelDescriptionSchema } from "@/lib/schemas";
import {
  SAMPLE_SLUGS,
  type LevelDescription,
  type SampleSlug,
} from "@/lib/types";

// ── Types ─────────────────────────────────────────────────────────

export const SESSION_KEY = "cursed-contracts:session";
export const SESSION_VERSION = 1;

export interface Preferences {
  reducedScares: boolean;
  muted: boolean;
  /** 0..1 */
  volume: number;
  highContrastReading: boolean;
}

export interface SessionState {
  contractText: string;
  level: LevelDescription | null;
  sampleSlug: SampleSlug | null;
  playedGame: boolean;
  /** Finding_Index → rewrite index. */
  banishedChoices: Record<number, number>;
  /** Finding_Indexes, no duplicates. */
  ignoredIndices: number[];
  preferences: Preferences;
}

/** Derived view used by pages. */
export type SessionStatus = "empty" | "pending" | "active";

/** What is written to sessionStorage. */
interface StoredSession {
  version: typeof SESSION_VERSION;
  state: SessionState;
}

const MSG_DAMAGED = "[session] stored session was invalid and has been cleared";
const MSG_WRITE_FAILED =
  "[session] could not save the session to sessionStorage; keeping it in memory for this page";
const MSG_READ_FAILED =
  "[session] could not read sessionStorage; starting with an empty session";

/**
 * active  : level !== null && contractText !== ""
 * pending : level === null && contractText.trim() !== ""
 * empty   : everything else ("no session"; Preferences may still be stored)
 */
export function sessionStatus(s: SessionState): SessionStatus {
  if (s.level !== null && s.contractText !== "") return "active";
  if (s.level === null && s.contractText.trim() !== "") return "pending";
  return "empty";
}

function emptyState(preferences: Preferences): SessionState {
  return {
    contractText: "",
    level: null,
    sampleSlug: null,
    playedGame: false,
    banishedChoices: {},
    ignoredIndices: [],
    preferences,
  };
}

function defaultPreferences(reducedScares: boolean): Preferences {
  return { reducedScares, muted: false, volume: 0.8, highContrastReading: false };
}

function clampVolume(v: number): number {
  return Math.min(1, Math.max(0, v));
}

// ── Reading and validating ────────────────────────────────────────

const PreferencesSchema = z.object({
  reducedScares: z.boolean(),
  muted: z.boolean(),
  // zod 4 rejects NaN and ±Infinity for z.number(), so a non-finite
  // volume fails validation (design §3 step 5).
  volume: z.number(),
  highContrastReading: z.boolean(),
});

// banishedChoices and ignoredIndices are loose here on purpose: bad entries
// are dropped one by one in the clean-up step (Requirements 2.3, 2.4) instead
// of failing the whole session.
const StoredSessionSchema = z.object({
  version: z.literal(SESSION_VERSION),
  state: z.object({
    contractText: z
      .string()
      .refine((s) => utf8ByteLength(s) <= MAX_EXTRACTED_BYTES),
    level: LevelDescriptionSchema.nullable(),
    sampleSlug: z.enum(SAMPLE_SLUGS).nullable(),
    playedGame: z.boolean(),
    banishedChoices: z.record(z.string(), z.unknown()),
    ignoredIndices: z.array(z.unknown()),
    preferences: PreferencesSchema,
  }),
});

const DECIMAL_INDEX = /^(0|[1-9]\d*)$/;

function isValidFindingIndex(level: LevelDescription | null, i: unknown): i is number {
  return (
    level !== null &&
    typeof i === "number" &&
    Number.isInteger(i) &&
    i >= 0 &&
    i < level.allFindings.length
  );
}

function isValidRewriteIndex(level: LevelDescription, findingIndex: number, r: unknown): r is number {
  return (
    typeof r === "number" &&
    Number.isInteger(r) &&
    r >= 0 &&
    r < level.allFindings[findingIndex].rewrites.length
  );
}

/**
 * Turns the raw sessionStorage value into a SessionState.
 * Never throws. `damaged` is true when the value existed but was unusable.
 */
export function parseStoredSession(
  raw: string | null,
  defaults: Preferences,
): { state: SessionState; damaged: boolean } {
  // Step 1: nothing stored.
  if (raw === null) return { state: emptyState({ ...defaults }), damaged: false };

  // Step 2: not JSON.
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { state: emptyState({ ...defaults }), damaged: true };
  }

  // Step 3: version and shape.
  const parsed = StoredSessionSchema.safeParse(json);
  if (!parsed.success) return { state: emptyState({ ...defaults }), damaged: true };
  const s = parsed.data.state;
  const level = s.level;

  // Step 4: index clean-up.
  const banishedChoices: Record<number, number> = {};
  for (const [key, value] of Object.entries(s.banishedChoices)) {
    if (!DECIMAL_INDEX.test(key)) continue;
    const k = Number(key);
    if (!isValidFindingIndex(level, k)) continue;
    if (level === null || !isValidRewriteIndex(level, k, value)) continue;
    banishedChoices[k] = value;
  }

  const ignoredIndices: number[] = [];
  for (const value of s.ignoredIndices) {
    if (!isValidFindingIndex(level, value)) continue;
    if (ignoredIndices.includes(value)) continue; // first wins
    if (Object.hasOwn(banishedChoices, value)) continue; // banish wins
    ignoredIndices.push(value);
  }

  // Step 5: preferences.
  const preferences: Preferences = {
    reducedScares: s.preferences.reducedScares,
    muted: s.preferences.muted,
    volume: clampVolume(s.preferences.volume),
    highContrastReading: s.preferences.highContrastReading,
  };

  return {
    state: {
      contractText: s.contractText,
      level,
      sampleSlug: s.sampleSlug,
      playedGame: s.playedGame,
      banishedChoices,
      ignoredIndices,
      preferences,
    },
    damaged: false,
  };
}

// ── Pure reducers ─────────────────────────────────────────────────
// Each returns a new state, or `prev` itself when nothing changes.

function withoutKey(record: Record<number, number>, key: number): Record<number, number> {
  const next: Record<number, number> = {};
  for (const [k, v] of Object.entries(record)) {
    if (Number(k) !== key) next[Number(k)] = v;
  }
  return next;
}

export function startSampleState(
  prev: SessionState,
  slug: SampleSlug,
  text: string,
  level: LevelDescription,
): SessionState {
  return {
    contractText: text,
    level,
    sampleSlug: slug,
    playedGame: false,
    banishedChoices: {},
    ignoredIndices: [],
    preferences: prev.preferences,
  };
}

export function startPendingState(prev: SessionState, text: string): SessionState {
  return {
    contractText: text,
    level: null,
    sampleSlug: null,
    playedGame: false,
    banishedChoices: {},
    ignoredIndices: [],
    preferences: prev.preferences,
  };
}

/** Applies only to a pending state with the same text, so a late reply for an old upload is ignored. */
export function completeAnalysisState(
  prev: SessionState,
  text: string,
  level: LevelDescription,
): SessionState {
  if (sessionStatus(prev) !== "pending" || prev.contractText !== text) return prev;
  return { ...prev, level };
}

export function banishState(
  prev: SessionState,
  findingIndex: number,
  rewriteIndex: number,
): SessionState {
  const level = prev.level;
  if (!isValidFindingIndex(level, findingIndex)) return prev;
  if (level === null || !isValidRewriteIndex(level, findingIndex, rewriteIndex)) return prev;
  if (
    prev.banishedChoices[findingIndex] === rewriteIndex &&
    !prev.ignoredIndices.includes(findingIndex)
  ) {
    return prev;
  }
  return {
    ...prev,
    banishedChoices: { ...prev.banishedChoices, [findingIndex]: rewriteIndex },
    ignoredIndices: prev.ignoredIndices.filter((i) => i !== findingIndex),
  };
}

export function letItBeState(prev: SessionState, findingIndex: number): SessionState {
  if (!isValidFindingIndex(prev.level, findingIndex)) return prev;
  const isBanished = Object.hasOwn(prev.banishedChoices, findingIndex);
  const isIgnored = prev.ignoredIndices.includes(findingIndex);
  if (isIgnored && !isBanished) return prev;
  return {
    ...prev,
    banishedChoices: isBanished ? withoutKey(prev.banishedChoices, findingIndex) : prev.banishedChoices,
    ignoredIndices: isIgnored ? prev.ignoredIndices : [...prev.ignoredIndices, findingIndex],
  };
}

export function clearChoiceState(prev: SessionState, findingIndex: number): SessionState {
  if (!isValidFindingIndex(prev.level, findingIndex)) return prev;
  const isBanished = Object.hasOwn(prev.banishedChoices, findingIndex);
  const isIgnored = prev.ignoredIndices.includes(findingIndex);
  if (!isBanished && !isIgnored) return prev;
  return {
    ...prev,
    banishedChoices: isBanished ? withoutKey(prev.banishedChoices, findingIndex) : prev.banishedChoices,
    ignoredIndices: isIgnored
      ? prev.ignoredIndices.filter((i) => i !== findingIndex)
      : prev.ignoredIndices,
  };
}

export function markPlayedState(prev: SessionState): SessionState {
  return prev.playedGame ? prev : { ...prev, playedGame: true };
}

/** Copies only known keys with the right type; clamps volume; ignores everything else. */
export function updatePreferencesState(
  prev: SessionState,
  patch: Partial<Preferences>,
): SessionState {
  const next: Preferences = { ...prev.preferences };
  // `patch` may come from untyped callers, so check each value at runtime.
  const p = patch as Record<string, unknown>;
  if (typeof p.reducedScares === "boolean") next.reducedScares = p.reducedScares;
  if (typeof p.muted === "boolean") next.muted = p.muted;
  if (typeof p.highContrastReading === "boolean") next.highContrastReading = p.highContrastReading;
  if (typeof p.volume === "number" && Number.isFinite(p.volume)) next.volume = clampVolume(p.volume);

  const cur = prev.preferences;
  if (
    next.reducedScares === cur.reducedScares &&
    next.muted === cur.muted &&
    next.volume === cur.volume &&
    next.highContrastReading === cur.highContrastReading
  ) {
    return prev;
  }
  return { ...prev, preferences: next };
}

/** Clears the contract, Level and choices; keeps Preferences (Requirement 2.7). */
export function clearSessionState(prev: SessionState): SessionState {
  if (
    prev.contractText === "" &&
    prev.level === null &&
    prev.sampleSlug === null &&
    !prev.playedGame &&
    Object.keys(prev.banishedChoices).length === 0 &&
    prev.ignoredIndices.length === 0
  ) {
    return prev;
  }
  return emptyState(prev.preferences);
}

// ── The store ─────────────────────────────────────────────────────

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SessionStoreDeps {
  /** null → memory only. */
  storage: StorageLike | null;
  prefersReducedMotion: () => boolean;
  warn: (message: string) => void;
}

export interface SessionStore {
  /** Same object until the next change. */
  getSnapshot(): SessionState;
  subscribe(listener: () => void): () => void;
  /** null unless the status is "active" (Requirement 3.1). */
  getLevel(): LevelDescription | null;
  startSample(slug: SampleSlug, contractText: string, level: LevelDescription): void;
  startPendingUpload(text: string): void;
  completeAnalysis(text: string, level: LevelDescription): void;
  recordBanish(findingIndex: number, rewriteIndex: number): void;
  recordLetItBe(findingIndex: number): void;
  clearChoice(findingIndex: number): void;
  markGamePlayed(): void;
  updatePreferences(patch: Partial<Preferences>): void;
  clearSession(): void;
}

export function createSessionStore(deps: SessionStoreDeps): SessionStore {
  const { storage, prefersReducedMotion, warn } = deps;
  const listeners = new Set<() => void>();
  let state: SessionState | null = null;
  let warnedWrite = false;

  /** Lazy read: sessionStorage is read once, on first use. */
  function load(): SessionState {
    if (state !== null) return state;
    const defaults = defaultPreferences(prefersReducedMotion());
    let raw: string | null = null;
    if (storage !== null) {
      try {
        raw = storage.getItem(SESSION_KEY);
      } catch {
        warn(MSG_READ_FAILED);
      }
    }
    const result = parseStoredSession(raw, defaults);
    if (result.damaged) {
      try {
        storage?.removeItem(SESSION_KEY);
      } catch {
        // Storage is unusable; the in-memory state is still correct.
      }
      warn(MSG_DAMAGED);
    }
    state = result.state;
    return state;
  }

  function persist(next: SessionState): void {
    if (storage === null) return;
    const stored: StoredSession = { version: SESSION_VERSION, state: next };
    try {
      storage.setItem(SESSION_KEY, JSON.stringify(stored));
    } catch {
      if (!warnedWrite) {
        warnedWrite = true;
        warn(MSG_WRITE_FAILED);
      }
    }
  }

  function apply(reducer: (prev: SessionState) => SessionState): void {
    const prev = load();
    const next = reducer(prev);
    if (next === prev) return;
    state = next;
    persist(next);
    for (const listener of [...listeners]) listener();
  }

  return {
    getSnapshot: load,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getLevel() {
      const s = load();
      return sessionStatus(s) === "active" ? s.level : null;
    },
    startSample: (slug, contractText, level) =>
      apply((s) => startSampleState(s, slug, contractText, level)),
    startPendingUpload: (text) => apply((s) => startPendingState(s, text)),
    completeAnalysis: (text, level) => apply((s) => completeAnalysisState(s, text, level)),
    recordBanish: (findingIndex, rewriteIndex) =>
      apply((s) => banishState(s, findingIndex, rewriteIndex)),
    recordLetItBe: (findingIndex) => apply((s) => letItBeState(s, findingIndex)),
    clearChoice: (findingIndex) => apply((s) => clearChoiceState(s, findingIndex)),
    markGamePlayed: () => apply(markPlayedState),
    updatePreferences: (patch) => apply((s) => updatePreferencesState(s, patch)),
    clearSession: () => apply(clearSessionState),
  };
}

// ── Browser singleton ─────────────────────────────────────────────

let singleton: SessionStore | null = null;

function browserStorage(): StorageLike | null {
  try {
    // Reading the property itself can throw when storage is disabled.
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function browserPrefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

function consoleWarn(message: string): void {
  console.warn(message);
}

/**
 * The browser's Session_Store, created on first call.
 * On the server (no `window`) it returns a fresh memory-only store each
 * time, so no state can be shared between server requests.
 */
export function getSessionStore(): SessionStore {
  if (typeof window === "undefined") {
    return createSessionStore({
      storage: null,
      prefersReducedMotion: () => false,
      warn: consoleWarn,
    });
  }
  if (singleton === null) {
    singleton = createSessionStore({
      storage: browserStorage(),
      prefersReducedMotion: browserPrefersReducedMotion,
      warn: consoleWarn,
    });
  }
  return singleton;
}

/** Tests only: drops the browser singleton. */
export function resetSessionStoreForTests(): void {
  singleton = null;
}
