// @vitest-environment jsdom
// GameRoot sound wiring (task 11.3, Requirements 23.3, 23.4, 24.1): one engine
// per shown GameRoot, prefs passed on at once, suspend / resume with the tab,
// close when <Activity> hides the page or GameRoot unmounts, and the encounter
// stinger / chime played once each from GameRoot (the same in 3D and text-only),
// and the sunrise alarm loop and sip from GameRoot too (Requirement 19.7).
//
// createSoundEngine is replaced by a recording fake: jsdom has no Web Audio,
// and the real engine's own behaviour is covered by tests/unit/game/sound.test.ts.
// jsdom has no WebGL either (getContext is stubbed to null), so this is the
// text-only house.
import { Activity, StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GameRoot from "@/game/GameRoot";
import type { LoopId, OneShotId, SoundEngineOptions, SoundPrefs } from "@/game/sound/SoundEngine";
import { OUTRO_SEC, RISE_SEC } from "@/game/state/encounter";
import { getSample } from "@/lib/samples";
import { getSessionStore, resetSessionStoreForTests } from "@/lib/session";
import type { LevelDescription } from "@/lib/types";

const fakes = vi.hoisted(() => {
  class FakeEngine {
    readonly calls: string[] = [];
    readonly prefs: SoundPrefs[] = [];
    closed = false;
    unlockTarget: EventTarget | undefined;
    constructor(readonly options: SoundEngineOptions | undefined) {}
    unlock(): void {
      this.calls.push("unlock");
    }
    attachUnlockListeners(target?: EventTarget): () => void {
      this.calls.push("attach");
      this.unlockTarget = target;
      return () => this.calls.push("detach");
    }
    setPrefs(prefs: SoundPrefs): void {
      this.calls.push("setPrefs");
      this.prefs.push({ ...prefs });
    }
    play(id: OneShotId): void {
      this.calls.push(`play:${id}`);
    }
    startLoop(id: LoopId): () => void {
      this.calls.push(`start:${id}`);
      return () => this.calls.push(`stop:${id}`);
    }
    suspend(): void {
      this.calls.push("suspend");
    }
    resume(): void {
      this.calls.push("resume");
    }
    close(): void {
      this.calls.push("close");
      this.closed = true;
    }
  }
  return { FakeEngine, engines: [] as InstanceType<typeof FakeEngine>[] };
});

vi.mock("@/game/sound/SoundEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/game/sound/SoundEngine")>();
  return {
    ...actual,
    createSoundEngine: (options?: SoundEngineOptions) => {
      const engine = new fakes.FakeEngine(options);
      fakes.engines.push(engine);
      return engine;
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hollowPinesSample = getSample("hollow-pines");

let container: HTMLDivElement;
let root: Root;
let visibility: DocumentVisibilityState = "visible";

function render(level: LevelDescription, mode: "visible" | "hidden" = "visible", strict = false) {
  const tree = (
    <Activity mode={mode}>
      <GameRoot level={level} onFinished={() => {}} />
    </Activity>
  );
  act(() => {
    root.render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  });
}

function click(match: (text: string) => boolean) {
  const button = [...container.querySelectorAll("button")].find((b) => match(b.textContent ?? ""));
  if (!button) throw new Error("no such button");
  act(() => button.click());
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function setTabVisibility(next: DocumentVisibilityState) {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function sessionLevel(): LevelDescription {
  const level = getSessionStore().getLevel();
  if (!level) throw new Error("no active session");
  return level;
}

/** The engines not closed yet. */
function liveEngines() {
  return fakes.engines.filter((e) => !e.closed);
}

function onlyLiveEngine() {
  const live = liveEngines();
  expect(live).toHaveLength(1);
  return live[0];
}

function enterFirstRoom(level: LevelDescription) {
  click((t) => t === "Skip intro");
  const label = `Enter the ${level.rooms[0].monsterType} room`;
  click((t) => t.endsWith(label));
}

function count(engine: { calls: string[] }, call: string): number {
  return engine.calls.filter((c) => c === call).length;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  sessionStorage.clear();
  resetSessionStoreForTests();
  getSessionStore().startSample("hollow-pines", hollowPinesSample.contractText, hollowPinesSample.level);
  fakes.engines.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("GameRoot sound", () => {
  it("makes one engine with the session prefs and listens for the first gesture on window", () => {
    render(sessionLevel());
    const engine = onlyLiveEngine();
    expect(fakes.engines).toHaveLength(1);
    const { muted, volume, reducedScares } = getSessionStore().getSnapshot().preferences;
    expect(engine.options?.prefs).toEqual({ muted, volume, reducedScares });
    expect(engine.calls).toContain("attach");
    expect(engine.unlockTarget).toBe(window);
  });

  it("passes Mute, Volume and Reduced scares to the engine in the same commit", () => {
    render(sessionLevel());
    const engine = onlyLiveEngine();

    act(() => getSessionStore().updatePreferences({ muted: true }));
    expect(engine.prefs.at(-1)).toMatchObject({ muted: true });

    act(() => getSessionStore().updatePreferences({ volume: 0.3 }));
    expect(engine.prefs.at(-1)).toMatchObject({ muted: true, volume: 0.3 });

    act(() => getSessionStore().updatePreferences({ reducedScares: true }));
    expect(engine.prefs.at(-1)).toMatchObject({ reducedScares: true });
  });

  it("suspends when the tab is hidden and resumes when it is shown", () => {
    render(sessionLevel());
    const engine = onlyLiveEngine();

    setTabVisibility("hidden");
    expect(engine.calls.at(-1)).toBe("suspend");
    setTabVisibility("visible");
    expect(engine.calls.at(-1)).toBe("resume");
    expect(count(engine, "suspend")).toBe(1);
    expect(count(engine, "resume")).toBe(1);
  });

  it("closes the engine when <Activity> hides the page, and starts a fresh one when shown", () => {
    const level = sessionLevel();
    render(level);
    const first = onlyLiveEngine();

    render(level, "hidden");
    expect(first.closed).toBe(true);
    expect(first.calls).toContain("detach");
    expect(liveEngines()).toHaveLength(0);

    render(level, "visible");
    const second = onlyLiveEngine();
    expect(second).not.toBe(first);
    expect(second.calls).toContain("attach");
  });

  it("closes the engine on unmount", () => {
    render(sessionLevel());
    const engine = onlyLiveEngine();
    act(() => root.unmount());
    expect(engine.closed).toBe(true);
    root = createRoot(container); // afterEach unmounts again
  });

  it("plays the stinger once as the ghost rises and the chime once as it dissolves", () => {
    const level = sessionLevel();
    render(level);
    const engine = onlyLiveEngine();

    enterFirstRoom(level);
    expect(count(engine, "play:stinger")).toBe(1);
    advance(RISE_SEC * 1000);
    setTabVisibility("hidden"); // a pause never replays a cue
    setTabVisibility("visible");
    expect(count(engine, "play:stinger")).toBe(1);
    expect(count(engine, "play:chime")).toBe(0);

    click((t) => t === "Banish it");
    click((t) => t.startsWith("Rewrite 1"));
    expect(count(engine, "play:chime")).toBe(1);
    advance(OUTRO_SEC * 1000);
    expect(count(engine, "play:chime")).toBe(1);

    // Let it be: a stinger for the next room, no chime.
    click((t) => t.endsWith(`Enter the ${level.rooms[1].monsterType} room`));
    expect(count(engine, "play:stinger")).toBe(2);
    advance(RISE_SEC * 1000);
    click((t) => t === "Let it be");
    advance(OUTRO_SEC * 1000);
    expect(count(engine, "play:chime")).toBe(1);
  });

  it("rings the alarm in the dim bedroom until the curtains open, and sips once (text-only house)", () => {
    const sunnySide = getSample("sunny-side");
    getSessionStore().startSample("sunny-side", sunnySide.contractText, sunnySide.level);
    render(sessionLevel());
    expect(container.querySelector('[data-testid="game-root"]')?.getAttribute("data-text-only")).toBe("true");
    const engine = onlyLiveEngine();

    // bedroomDim: one alarm loop, not stopped.
    expect(count(engine, "start:alarm")).toBe(1);
    expect(count(engine, "stop:alarm")).toBe(0);
    expect(count(engine, "play:sip")).toBe(0);

    click((t) => t === "Open the curtains");
    expect(count(engine, "stop:alarm")).toBe(1);
    expect(count(engine, "start:alarm")).toBe(1);

    click((t) => t === "Drink the coffee");
    expect(count(engine, "play:sip")).toBe(1);
    advance(5000); // ticks re-render; the sip never replays
    click((t) => t === "Go to the computer");
    expect(count(engine, "play:sip")).toBe(1);
    expect(count(engine, "start:alarm")).toBe(1);
  });

  it("leaves exactly one live engine in use under StrictMode", () => {
    const level = sessionLevel();
    render(level, "visible", true);
    const engine = onlyLiveEngine();
    expect(engine.calls).toContain("attach");

    enterFirstRoom(level);
    expect(count(engine, "play:stinger")).toBe(1);
    expect(fakes.engines.filter((e) => e !== engine).every((e) => !e.calls.includes("play:stinger"))).toBe(true);
  });
});
