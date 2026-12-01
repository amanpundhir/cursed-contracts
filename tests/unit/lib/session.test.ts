// Unit tests for the Session_Store in src/lib/session.ts.
// Uses an in-memory StorageLike double; never touches a real sessionStorage.
// Requirements: 1.2, 1.4, 1.5, 1.6, 2.2, 2.3, 2.4, 2.5, 2.7,
//               3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 30.4
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MAX_EXTRACTED_BYTES } from "@/lib/constants";
import {
  SESSION_KEY,
  createSessionStore,
  type SessionState,
  type SessionStore,
  type StorageLike,
} from "@/lib/session";
import type { LevelDescription } from "@/lib/types";

const ROOT = resolve(__dirname, "../../..");
const LEVEL = JSON.parse(
  readFileSync(resolve(ROOT, "src/samples/hollow-pines/level.json"), "utf8"),
) as LevelDescription;
const TEXT = readFileSync(resolve(ROOT, "src/samples/hollow-pines/contract.txt"), "utf8");
const N = LEVEL.allFindings.length;

/** In-memory StorageLike double that records every write. */
class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  setCalls: string[] = [];
  removeCalls: string[] = [];
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.setCalls.push(key);
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.removeCalls.push(key);
    this.data.delete(key);
  }
}

function makeStore(opts: { storage?: StorageLike | null; reduced?: boolean } = {}) {
  const storage = opts.storage === undefined ? new MemoryStorage() : opts.storage;
  const warn = vi.fn<(message: string) => void>();
  const store = createSessionStore({
    storage,
    prefersReducedMotion: () => opts.reduced ?? false,
    warn,
  });
  return { store, storage, warn };
}

function stored(state: SessionState, version: unknown = 1): string {
  return JSON.stringify({ version, state });
}

function activeState(overrides: Partial<SessionState> = {}): SessionState {
  return {
    contractText: TEXT,
    level: LEVEL,
    sampleSlug: "hollow-pines",
    playedGame: false,
    banishedChoices: {},
    ignoredIndices: [],
    preferences: { reducedScares: false, muted: false, volume: 0.8, highContrastReading: false },
    ...overrides,
  };
}

function storeWithRaw(raw: string, reduced = false) {
  const storage = new MemoryStorage();
  storage.data.set(SESSION_KEY, raw);
  return makeStore({ storage, reduced });
}

function startActive(store: SessionStore): void {
  store.startSample("hollow-pines", TEXT, LEVEL);
}

function expectEmpty(state: SessionState): void {
  expect(state.contractText).toBe("");
  expect(state.level).toBeNull();
  expect(state.sampleSlug).toBeNull();
  expect(state.playedGame).toBe(false);
  expect(state.banishedChoices).toEqual({});
  expect(state.ignoredIndices).toEqual([]);
}

describe("default Preferences", () => {
  it("uses reducedScares true when prefers-reduced-motion is on", () => {
    const { store } = makeStore({ reduced: true });
    expect(store.getSnapshot().preferences).toEqual({
      reducedScares: true,
      muted: false,
      volume: 0.8,
      highContrastReading: false,
    });
  });

  it("uses reducedScares false when prefers-reduced-motion is off", () => {
    const { store } = makeStore({ reduced: false });
    expect(store.getSnapshot().preferences.reducedScares).toBe(false);
    expectEmpty(store.getSnapshot());
  });
});

describe("storage format", () => {
  it("writes only SESSION_KEY, with version 1, and round-trips", () => {
    const storage = new MemoryStorage();
    const { store } = makeStore({ storage });
    startActive(store);
    store.recordBanish(0, 1);
    store.updatePreferences({ muted: true });

    expect(new Set(storage.setCalls)).toEqual(new Set([SESSION_KEY]));
    expect([...storage.data.keys()]).toEqual([SESSION_KEY]);
    const json = JSON.parse(storage.getItem(SESSION_KEY) as string) as {
      version: number;
      state: SessionState;
    };
    expect(json.version).toBe(1);

    const reloaded = makeStore({ storage }).store.getSnapshot();
    expect(reloaded).toEqual(store.getSnapshot());
  });
});

describe("damaged stored data", () => {
  const cases: Array<[string, string]> = [
    ["invalid JSON", "{not json"],
    ["wrong version", stored(activeState(), 2)],
    [
      "bad Level shape",
      stored(
        activeState({
          level: { ...LEVEL, allFindings: [{ ...LEVEL.allFindings[0], severity: "Doom" }] },
        } as unknown as Partial<SessionState>),
      ),
    ],
    [
      "contractText over the byte cap",
      stored(activeState({ contractText: "a".repeat(MAX_EXTRACTED_BYTES + 1) })),
    ],
  ];

  it.each(cases)("%s: removes the key, returns empty state, warns without contract text", (_n, raw) => {
    const { store, storage, warn } = storeWithRaw(raw, true);
    const s = store.getSnapshot();
    expectEmpty(s);
    expect(s.preferences.reducedScares).toBe(true);
    expect(store.getLevel()).toBeNull();
    expect((storage as MemoryStorage).getItem(SESSION_KEY)).toBeNull();
    expect((storage as MemoryStorage).removeCalls).toEqual([SESSION_KEY]);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = warn.mock.calls[0][0];
    expect(message).not.toContain(TEXT.slice(0, 40));
    expect(message).not.toContain("Hollow Pines");
  });

  it("accepts a contractText exactly at the byte cap", () => {
    const text = "a".repeat(MAX_EXTRACTED_BYTES);
    const { store, warn } = storeWithRaw(stored(activeState({ contractText: text })));
    expect(store.getSnapshot().contractText).toBe(text);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("index clean-up on load", () => {
  it("drops bad banishedChoices keys and values, keeps the rest", () => {
    const raw = JSON.stringify({
      version: 1,
      state: {
        ...activeState(),
        banishedChoices: {
          "0": 1, // valid
          "2": 0, // valid
          "01": 0, // not a decimal index
          "-1": 0,
          "1.5": 0,
          [String(N)]: 0, // out of range
          abc: 0,
          "3": 5, // rewrite out of range
          "4": -1,
          "5": 0.5,
          "6": "1",
        },
      },
    });
    const { store, warn } = storeWithRaw(raw);
    const s = store.getSnapshot();
    expect(s.banishedChoices).toEqual({ 0: 1, 2: 0 });
    expect(s.contractText).toBe(TEXT);
    expect(s.level).toEqual(LEVEL);
    expect(warn).not.toHaveBeenCalled();
  });

  it("drops bad ignoredIndices, duplicates and banished indices (banish wins)", () => {
    const raw = JSON.stringify({
      version: 1,
      state: {
        ...activeState(),
        banishedChoices: { "1": 0 },
        ignoredIndices: [3, -1, N, 2.5, "4", 3, 1, null, 5],
      },
    });
    const s = storeWithRaw(raw).store.getSnapshot();
    expect(s.ignoredIndices).toEqual([3, 5]);
    expect(s.banishedChoices).toEqual({ 1: 0 });
  });

  it("drops all choices when there is no Level", () => {
    const raw = stored(
      activeState({ level: null, banishedChoices: { 0: 0 }, ignoredIndices: [1] }),
    );
    const s = storeWithRaw(raw).store.getSnapshot();
    expect(s.banishedChoices).toEqual({});
    expect(s.ignoredIndices).toEqual([]);
  });

  it("clamps a stored volume to 0..1", () => {
    const prefs = { reducedScares: false, muted: false, volume: 7, highContrastReading: true };
    const s = storeWithRaw(stored(activeState({ preferences: prefs }))).store.getSnapshot();
    expect(s.preferences).toEqual({ ...prefs, volume: 1 });
  });
});

describe("storage failures", () => {
  it("keeps working from memory when setItem throws, and warns once", () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    const { store, warn } = makeStore({ storage });
    expect(() => {
      startActive(store);
      store.recordBanish(0, 0);
      store.markGamePlayed();
    }).not.toThrow();
    expect(store.getLevel()).toBe(LEVEL);
    expect(store.getSnapshot().banishedChoices).toEqual({ 0: 0 });
    expect(store.getSnapshot().playedGame).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("works memory-only when storage is null", () => {
    const { store, warn } = makeStore({ storage: null });
    startActive(store);
    expect(store.getLevel()).toBe(LEVEL);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("choice actions", () => {
  it("recordBanish stores the rewrite and removes an ignore", () => {
    const { store } = makeStore();
    startActive(store);
    store.recordLetItBe(2);
    store.recordBanish(2, 1);
    expect(store.getSnapshot().banishedChoices).toEqual({ 2: 1 });
    expect(store.getSnapshot().ignoredIndices).toEqual([]);
  });

  it("recordBanish ignores out-of-range indices", () => {
    const { store } = makeStore();
    startActive(store);
    const before = store.getSnapshot();
    store.recordBanish(N, 0);
    store.recordBanish(0, LEVEL.allFindings[0].rewrites.length);
    store.recordBanish(-1, 0);
    expect(store.getSnapshot()).toBe(before);
  });

  it("recordLetItBe moves a banished finding to ignored", () => {
    const { store } = makeStore();
    startActive(store);
    store.recordBanish(0, 0);
    store.recordLetItBe(0);
    expect(store.getSnapshot().banishedChoices).toEqual({});
    expect(store.getSnapshot().ignoredIndices).toEqual([0]);
  });

  it("clearChoice removes either kind of choice", () => {
    const { store } = makeStore();
    startActive(store);
    store.recordBanish(0, 0);
    store.recordLetItBe(1);
    store.clearChoice(0);
    store.clearChoice(1);
    expect(store.getSnapshot().banishedChoices).toEqual({});
    expect(store.getSnapshot().ignoredIndices).toEqual([]);
  });

  it("markGamePlayed sets playedGame", () => {
    const { store } = makeStore();
    startActive(store);
    store.markGamePlayed();
    expect(store.getSnapshot().playedGame).toBe(true);
  });
});

describe("preferences and clearing", () => {
  it("updatePreferences clamps volume and ignores bad values", () => {
    const { store } = makeStore();
    store.updatePreferences({ volume: 1.5 });
    expect(store.getSnapshot().preferences.volume).toBe(1);
    store.updatePreferences({ volume: -3 });
    expect(store.getSnapshot().preferences.volume).toBe(0);
    store.updatePreferences({ volume: Number.NaN });
    expect(store.getSnapshot().preferences.volume).toBe(0);
    store.updatePreferences({ muted: "yes" } as unknown as { muted: boolean });
    expect(store.getSnapshot().preferences.muted).toBe(false);
    store.updatePreferences({ highContrastReading: true });
    expect(store.getSnapshot().preferences.highContrastReading).toBe(true);
  });

  it("clearSession empties the session but keeps Preferences", () => {
    const { store } = makeStore();
    startActive(store);
    store.recordBanish(0, 0);
    store.markGamePlayed();
    store.updatePreferences({ muted: true, volume: 0.3 });
    const prefs = store.getSnapshot().preferences;
    store.clearSession();
    expectEmpty(store.getSnapshot());
    expect(store.getSnapshot().preferences).toEqual(prefs);
    expect(store.getLevel()).toBeNull();
  });
});

describe("status, getLevel and completeAnalysis", () => {
  it("getLevel is null when empty or pending, and the Level when active", () => {
    const { store } = makeStore();
    expect(store.getLevel()).toBeNull();
    store.startPendingUpload(TEXT);
    expect(store.getLevel()).toBeNull();
    store.completeAnalysis(TEXT, LEVEL);
    expect(store.getLevel()).toBe(LEVEL);
    expect(store.getSnapshot().sampleSlug).toBeNull();
  });

  it("completeAnalysis is ignored when the text differs", () => {
    const { store } = makeStore();
    store.startPendingUpload(TEXT);
    const before = store.getSnapshot();
    store.completeAnalysis(TEXT + " changed", LEVEL);
    expect(store.getSnapshot()).toBe(before);
    expect(store.getLevel()).toBeNull();
  });

  it("completeAnalysis is ignored when the session is not pending", () => {
    const { store } = makeStore();
    store.completeAnalysis(TEXT, LEVEL);
    expect(store.getLevel()).toBeNull();
  });

  it("startSample resets earlier choices", () => {
    const { store } = makeStore();
    startActive(store);
    store.recordBanish(0, 0);
    store.markGamePlayed();
    startActive(store);
    expect(store.getSnapshot().banishedChoices).toEqual({});
    expect(store.getSnapshot().playedGame).toBe(false);
  });
});

describe("listeners", () => {
  it("are called once per change and not when nothing changes", () => {
    const { store } = makeStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    startActive(store);
    expect(listener).toHaveBeenCalledTimes(1);
    store.recordBanish(0, 0);
    expect(listener).toHaveBeenCalledTimes(2);

    // No-ops.
    store.recordBanish(0, 0);
    store.clearChoice(1);
    store.recordBanish(N, 0);
    store.updatePreferences({ volume: 0.8 });
    store.completeAnalysis(TEXT, LEVEL);
    expect(listener).toHaveBeenCalledTimes(2);

    store.markGamePlayed();
    store.markGamePlayed();
    expect(listener).toHaveBeenCalledTimes(3);

    store.clearSession();
    store.clearSession();
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    startActive(store);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("getSnapshot returns the same object until a change", () => {
    const { store } = makeStore();
    const a = store.getSnapshot();
    expect(store.getSnapshot()).toBe(a);
    store.updatePreferences({ muted: true });
    expect(store.getSnapshot()).not.toBe(a);
  });
});

describe("import boundary", () => {
  it("session.ts imports only from types, schemas, constants and zod", () => {
    const source = readFileSync(resolve(ROOT, "src/lib/session.ts"), "utf8");
    const specifiers = [...source.matchAll(/(?:import|export)[^;]*?from\s+["']([^"']+)["']/g)].map(
      (m) => m[1],
    );
    const dynamic = [...source.matchAll(/(?:import|require)\s*\(\s*["']([^"']+)["']/g)].map(
      (m) => m[1],
    );
    const all = [...specifiers, ...dynamic];
    expect(all.length).toBeGreaterThan(0);
    const allowed = new Set(["zod", "@/lib/types", "@/lib/schemas", "@/lib/constants"]);
    for (const s of all) expect(allowed.has(s), `unexpected import "${s}"`).toBe(true);
    expect(source).not.toMatch(/from\s+["'][^"']*(analysis|game|reckoning|lib\/samples|react)[^"']*["']/);
  });
});
