// Property tests for the Session_Store (reckoning-and-flow spec).
// Uses an in-memory StorageLike double; never touches real sessionStorage.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  createSessionStore,
  parseStoredSession,
  SESSION_KEY,
  SESSION_VERSION,
  type Preferences,
  type SessionState,
  type SessionStore,
  type StorageLike,
} from "@/lib/session";
import { SAMPLE_SLUGS, type LevelDescription } from "@/lib/types";
import {
  arbAnyStoredString,
  arbContractText,
  arbDamagedRecord,
  arbPreferencesPatch,
  arbSessionState,
  arbSessionWithActions,
  arbSessionWithInvalidExtras,
  CONTRACT_MARKER,
  type SessionAction,
} from "./arbitraries/reckoning";
import { arbLevelDescription } from "./arbitraries/level";

const NUM_RUNS = 100;

// ── Test doubles ──────────────────────────────────────────────────

class MemoryStorage implements StorageLike {
  private readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function makeStore(storage: StorageLike, warnings: string[] = []): SessionStore {
  return createSessionStore({
    storage,
    prefersReducedMotion: () => false,
    warn: (m) => warnings.push(m),
  });
}

// ── Property 5 ────────────────────────────────────────────────────

/** Drives a fresh store through its public API until it holds `target`. */
function writeThroughStore(store: SessionStore, target: SessionState): void {
  store.updatePreferences(target.preferences);
  if (target.level !== null) {
    if (target.sampleSlug !== null) {
      store.startSample(target.sampleSlug, target.contractText, target.level);
    } else {
      store.startPendingUpload(target.contractText);
      store.completeAnalysis(target.contractText, target.level);
    }
  } else if (target.contractText !== "") {
    store.startPendingUpload(target.contractText);
  }
  for (const [k, r] of Object.entries(target.banishedChoices)) {
    store.recordBanish(Number(k), r);
  }
  for (const i of target.ignoredIndices) store.recordLetItBe(i);
  if (target.playedGame) store.markGamePlayed();
}

describe("Session_Store round trip", () => {
  // Feature: reckoning-and-flow, Property 5: Session round trip
  /** **Validates: Requirements 2.6, 31.8** */
  it("reads back, through a fresh store, exactly the state written by another store", () => {
    fc.assert(
      fc.property(arbSessionState, (target) => {
        const storage = new MemoryStorage();
        const warnings: string[] = [];
        const writer = makeStore(storage, warnings);
        writeThroughStore(writer, target);
        expect(writer.getSnapshot()).toEqual(target);

        const reader = makeStore(storage, warnings);
        expect(reader.getSnapshot()).toEqual(target);
        expect(warnings).toEqual([]);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ── Property 7 ────────────────────────────────────────────────────

// Independent reference model: a plain map of index → choice.
type ModelChoice = { kind: "banished"; rewrite: number } | { kind: "ignored" };
type Model = Map<number, ModelChoice>;

function modelValidIndex(level: LevelDescription | null, i: number): boolean {
  if (level === null) return false;
  return Number.isInteger(i) && i >= 0 && i < level.allFindings.length;
}

function modelValidRewrite(level: LevelDescription, i: number, r: number): boolean {
  return Number.isInteger(r) && r >= 0 && r < level.allFindings[i].rewrites.length;
}

/** Returns whether the action was valid (and so may have changed the model). */
function modelStep(model: Model, level: LevelDescription | null, a: SessionAction): boolean {
  if (!modelValidIndex(level, a.findingIndex)) return false;
  switch (a.kind) {
    case "recordBanish":
      if (level === null || !modelValidRewrite(level, a.findingIndex, a.rewriteIndex)) return false;
      model.set(a.findingIndex, { kind: "banished", rewrite: a.rewriteIndex });
      return true;
    case "recordLetItBe":
      model.set(a.findingIndex, { kind: "ignored" });
      return true;
    case "clearChoice":
      model.delete(a.findingIndex);
      return true;
  }
}

function modelFromState(s: SessionState): Model {
  const m: Model = new Map();
  for (const [k, r] of Object.entries(s.banishedChoices)) {
    m.set(Number(k), { kind: "banished", rewrite: r });
  }
  for (const i of s.ignoredIndices) m.set(i, { kind: "ignored" });
  return m;
}

function sortedEntries(m: Model): [number, ModelChoice][] {
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

function applyToStore(store: SessionStore, a: SessionAction): void {
  switch (a.kind) {
    case "recordBanish":
      store.recordBanish(a.findingIndex, a.rewriteIndex);
      return;
    case "recordLetItBe":
      store.recordLetItBe(a.findingIndex);
      return;
    case "clearChoice":
      store.clearChoice(a.findingIndex);
      return;
  }
}

describe("Session_Store choice actions", () => {
  // Feature: reckoning-and-flow, Property 7: Choice actions match a simple model
  /** **Validates: Requirements 3.2, 3.3, 3.4, 3.6, 3.7, 31.7** */
  it("matches a plain index → choice map after every call, and ignores invalid calls", () => {
    fc.assert(
      fc.property(arbSessionWithActions, ({ state, actions }) => {
        // Seed the store from storage so it starts at `state`.
        const storage = new MemoryStorage();
        storage.setItem(SESSION_KEY, JSON.stringify({ version: SESSION_VERSION, state }));
        const store = makeStore(storage);
        expect(store.getSnapshot()).toEqual(state);

        const level = state.level;
        const n = level === null ? 0 : level.allFindings.length;
        const model = modelFromState(state);

        for (const action of actions) {
          const before = store.getSnapshot();
          const valid = modelStep(model, level, action);
          applyToStore(store, action);
          const after = store.getSnapshot();

          if (!valid) expect(after).toBe(before);

          // State matches the model.
          expect(sortedEntries(modelFromState(after))).toEqual(sortedEntries(model));

          // Invariants.
          const banishedKeys = Object.keys(after.banishedChoices).map(Number);
          expect(new Set(after.ignoredIndices).size).toBe(after.ignoredIndices.length);
          for (const i of after.ignoredIndices) {
            expect(banishedKeys).not.toContain(i);
            expect(Number.isInteger(i) && i >= 0 && i < n).toBe(true);
          }
          for (const k of banishedKeys) {
            expect(Number.isInteger(k) && k >= 0 && k < n).toBe(true);
            const r = after.banishedChoices[k];
            expect(level !== null && modelValidRewrite(level, k, r)).toBe(true);
          }

          // Choice calls never touch the other fields.
          expect(after.contractText).toBe(state.contractText);
          expect(after.level).toBe(before.level);
          expect(after.sampleSlug).toBe(state.sampleSlug);
          expect(after.playedGame).toBe(state.playedGame);
          expect(after.preferences).toEqual(state.preferences);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ── Shared helpers for Properties 6 and 8 ─────────────────────────

function defaultPrefs(reducedScares: boolean): Preferences {
  return { reducedScares, muted: false, volume: 0.8, highContrastReading: false };
}

function emptyStateWith(preferences: Preferences): SessionState {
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

function serialize(state: SessionState): string {
  return JSON.stringify({ version: SESSION_VERSION, state });
}

/** A state is valid when it survives a write and read unchanged and undamaged. */
function expectValidState(state: SessionState): void {
  const again = parseStoredSession(serialize(state), defaultPrefs(false));
  expect(again.damaged).toBe(false);
  expect(again.state).toEqual(state);
}

function seededStore(
  raw: string,
  warnings: string[] = [],
  reducedMotion = false,
): { store: SessionStore; storage: MemoryStorage } {
  const storage = new MemoryStorage();
  storage.setItem(SESSION_KEY, raw);
  const store = createSessionStore({
    storage,
    prefersReducedMotion: () => reducedMotion,
    warn: (m) => warnings.push(m),
  });
  return { store, storage };
}

// ── Property 6 ────────────────────────────────────────────────────

describe("Session_Store damaged data", () => {
  // Feature: reckoning-and-flow, Property 6: Damaged stored data never breaks the session
  /** **Validates: Requirements 2.1, 2.2, 2.3, 2.4** */
  it("never throws on any stored string and always yields a valid state", () => {
    fc.assert(
      fc.property(arbAnyStoredString, fc.boolean(), (raw, reducedMotion) => {
        const defaults = defaultPrefs(reducedMotion);
        const result = parseStoredSession(raw, defaults);
        expectValidState(result.state);
        if (result.damaged) expect(result.state).toEqual(emptyStateWith(defaults));

        const warnings: string[] = [];
        const { store, storage } = seededStore(raw, warnings, reducedMotion);
        const snap = store.getSnapshot();
        expect(snap).toEqual(result.state);
        if (result.damaged) {
          expect(storage.getItem(SESSION_KEY)).toBeNull();
          expect(warnings).toHaveLength(1);
        } else {
          expect(warnings).toEqual([]);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: reckoning-and-flow, Property 6: Damaged stored data never breaks the session
  /** **Validates: Requirements 2.1, 2.2** */
  it("clears a damaged whole record, returns no session, and never logs contract text", () => {
    fc.assert(
      fc.property(arbDamagedRecord, fc.boolean(), ({ raw, contractText }, reducedMotion) => {
        const defaults = defaultPrefs(reducedMotion);
        const result = parseStoredSession(raw, defaults);
        expect(result.damaged).toBe(true);
        expect(result.state).toEqual(emptyStateWith(defaults));

        const warnings: string[] = [];
        const { store, storage } = seededStore(raw, warnings, reducedMotion);
        expect(store.getSnapshot()).toEqual(emptyStateWith(defaults));
        expect(store.getLevel()).toBeNull();
        expect(storage.getItem(SESSION_KEY)).toBeNull();
        expect(warnings).toHaveLength(1);
        for (const w of warnings) {
          expect(w).not.toContain(CONTRACT_MARKER.trim());
          expect(w).not.toContain(contractText);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: reckoning-and-flow, Property 6: Damaged stored data never breaks the session
  /** **Validates: Requirements 2.3, 2.4** */
  it("drops invalid banishedChoices entries and ignoredIndices values and keeps the rest", () => {
    fc.assert(
      fc.property(arbSessionWithInvalidExtras, ({ state, stored }) => {
        const raw = JSON.stringify(stored);
        const result = parseStoredSession(raw, defaultPrefs(false));
        expect(result.damaged).toBe(false);
        expect(result.state).toEqual(state);

        const warnings: string[] = [];
        const { store, storage } = seededStore(raw, warnings);
        expect(store.getSnapshot()).toEqual(state);
        expect(storage.getItem(SESSION_KEY)).toBe(raw);
        expect(warnings).toEqual([]);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ── Property 8 ────────────────────────────────────────────────────

/** Reference model for updatePreferences. */
function modelPatch(prev: Preferences, patch: Record<string, unknown>): Preferences {
  const next = { ...prev };
  if (typeof patch.reducedScares === "boolean") next.reducedScares = patch.reducedScares;
  if (typeof patch.muted === "boolean") next.muted = patch.muted;
  if (typeof patch.highContrastReading === "boolean") {
    next.highContrastReading = patch.highContrastReading;
  }
  if (typeof patch.volume === "number" && Number.isFinite(patch.volume)) {
    next.volume = Math.min(1, Math.max(0, patch.volume));
  }
  return next;
}

describe("Session_Store starting, clearing and preferences", () => {
  // Feature: reckoning-and-flow, Property 8: Starting, clearing and preferences
  /** **Validates: Requirements 1.5, 2.7** */
  it("starting a sample or upload resets choices and keeps preferences; clearing keeps preferences", () => {
    fc.assert(
      fc.property(
        arbSessionState,
        fc.constantFrom(...SAMPLE_SLUGS),
        arbContractText,
        arbLevelDescription,
        arbContractText,
        (state, slug, sampleText, sampleLevel, uploadText) => {
          // Start a sample.
          const a = seededStore(serialize(state)).store;
          a.startSample(slug, sampleText, sampleLevel);
          expect(a.getSnapshot()).toEqual({
            contractText: sampleText,
            level: sampleLevel,
            sampleSlug: slug,
            playedGame: false,
            banishedChoices: {},
            ignoredIndices: [],
            preferences: state.preferences,
          });

          // Start a Pending_Upload.
          const b = seededStore(serialize(state)).store;
          b.startPendingUpload(uploadText);
          expect(b.getSnapshot()).toEqual({
            contractText: uploadText,
            level: null,
            sampleSlug: null,
            playedGame: false,
            banishedChoices: {},
            ignoredIndices: [],
            preferences: state.preferences,
          });
          expect(b.getLevel()).toBeNull();

          // Clear the session, then read it back through a fresh store.
          const { store: c, storage } = seededStore(serialize(state));
          c.clearSession();
          expect(c.getSnapshot()).toEqual(emptyStateWith(state.preferences));
          expect(c.getLevel()).toBeNull();
          const fresh = makeStore(storage);
          expect(fresh.getSnapshot()).toEqual(emptyStateWith(state.preferences));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: reckoning-and-flow, Property 8: Starting, clearing and preferences
  /** **Validates: Requirements 3.8** */
  it("updatePreferences applies valid keys, clamps volume and leaves every other field alone", () => {
    fc.assert(
      fc.property(arbSessionState, arbPreferencesPatch, (state, patch) => {
        const { store, storage } = seededStore(serialize(state));
        const before = store.getSnapshot();
        // The patch is deliberately untyped: it carries wrong-type values and
        // unknown keys that an untyped caller could send.
        store.updatePreferences(patch as Partial<Preferences>);
        const after = store.getSnapshot();

        const expected = modelPatch(state.preferences, patch);
        expect(after.preferences).toEqual(expected);
        expect(after.preferences.volume).toBeGreaterThanOrEqual(0);
        expect(after.preferences.volume).toBeLessThanOrEqual(1);
        expect(Object.keys(after.preferences).sort()).toEqual(
          ["highContrastReading", "muted", "reducedScares", "volume"],
        );

        // Every other field is unchanged.
        expect({ ...after, preferences: null }).toEqual({ ...before, preferences: null });
        expect(after.level).toBe(before.level);

        // A patch that changes nothing keeps the same state object.
        const changed =
          expected.reducedScares !== state.preferences.reducedScares ||
          expected.muted !== state.preferences.muted ||
          expected.volume !== state.preferences.volume ||
          expected.highContrastReading !== state.preferences.highContrastReading;
        if (!changed) expect(after).toBe(before);

        // The update is persisted.
        expect(makeStore(storage).getSnapshot()).toEqual(after);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
