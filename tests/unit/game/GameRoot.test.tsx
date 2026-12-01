// @vitest-environment jsdom
// GameRoot in the text-only house: timers, pause on a hidden tab, the
// idempotent ending, and a fresh run after <Activity> hides and shows the page
// (Requirements 5.5, 5.6, 7.4, 17.3, 24.3, 25.1, 30.2).
//
// jsdom has no WebGL, and getContext is stubbed to return null (the same
// "no WebGL" browser the e2e shell test simulates), so the Scene chunk is
// never loaded here.
import { Activity, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import GameRoot from "@/game/GameRoot";
import { TEXT_ONLY_NOTICE, TIME_CAP_NUDGE } from "@/game/hud/Hud";
import { PART_BUDGET, TIME_CAP_SEC } from "@/game/logic/scriptedTime";
import { getSample } from "@/lib/samples";
import { getSessionStore, resetSessionStoreForTests } from "@/lib/session";
import type { LevelDescription } from "@/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hollowPines = getSample("hollow-pines").level;

let container: HTMLDivElement;
let root: Root;
let visibility: DocumentVisibilityState = "visible";
let markGamePlayed: MockInstance<() => void>;
let onFinished: ReturnType<typeof vi.fn<() => void>>;

function render(level: LevelDescription, mode: "visible" | "hidden" = "visible") {
  act(() => {
    root.render(
      <Activity mode={mode}>
        <GameRoot level={level} onFinished={onFinished} />
      </Activity>,
    );
  });
}

function heading(): string {
  return container.querySelector("h2")?.textContent ?? "";
}

function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!button) throw new Error(`no button "${label}"`);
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

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  sessionStorage.clear();
  resetSessionStoreForTests();
  markGamePlayed = vi.spyOn(getSessionStore(), "markGamePlayed");
  onFinished = vi.fn<() => void>();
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

describe("GameRoot", () => {
  it("runs the text-only house without WebGL, with the scene-ready signal on", () => {
    render(hollowPines);
    const game = container.querySelector('[data-testid="game-root"]');
    expect(game?.getAttribute("data-text-only")).toBe("true");
    expect(game?.getAttribute("data-scene-ready")).toBe("true");
    expect(container.textContent).toContain(TEXT_ONLY_NOTICE);
    expect(container.querySelector("canvas")).toBeNull();
    expect(heading()).toBe("Fine Print Manor");
  });

  it("auto-advances the Arrival and the Exit, then ends exactly once", () => {
    render(hollowPines);
    advance(PART_BUDGET.arrival * 1000 - 1);
    expect(heading()).toBe("Fine Print Manor");
    advance(1);
    expect(heading()).toBe("Hallway");

    click("Leave house early");
    expect(heading()).toBe("Exit");
    advance(PART_BUDGET.exit * 1000);
    expect(markGamePlayed).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(getSessionStore().getSnapshot().playedGame).toBe(true);

    advance(60_000);
    render(hollowPines); // a re-render after the end changes nothing
    expect(markGamePlayed).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("pauses the Arrival timer and the Play_Clock while the tab is hidden", () => {
    render(hollowPines);
    advance(10_000);
    setTabVisibility("hidden");
    advance(60_000);
    expect(heading()).toBe("Fine Print Manor");
    setTabVisibility("visible");
    advance(PART_BUDGET.arrival * 1000 - 10_000 - 1);
    expect(heading()).toBe("Fine Print Manor");
    advance(1);
    expect(heading()).toBe("Hallway");

    setTabVisibility("hidden");
    advance(TIME_CAP_SEC * 2 * 1000);
    expect(container.textContent).not.toContain(TIME_CAP_NUDGE);
    setTabVisibility("visible");
    advance(TIME_CAP_SEC * 1000);
    expect(container.textContent).toContain(TIME_CAP_NUDGE);
  });

  it("starts a fresh run after <Activity> hides and shows the page, and can end again", () => {
    render(hollowPines);
    click("Skip intro");
    expect(heading()).toBe("Hallway");
    click("Leave house early");
    click("Skip to The Reckoning");
    expect(onFinished).toHaveBeenCalledTimes(1);

    render(hollowPines, "hidden");
    advance(60_000); // timers are cleared while hidden
    render(hollowPines, "visible");
    expect(heading()).toBe("Fine Print Manor");

    // The fresh run's Arrival timer starts from zero.
    advance(PART_BUDGET.arrival * 1000 - 1);
    expect(heading()).toBe("Fine Print Manor");
    click("Skip intro");
    click("Leave house early");
    click("Skip to The Reckoning");
    expect(onFinished).toHaveBeenCalledTimes(2);
    expect(markGamePlayed).toHaveBeenCalledTimes(2);
  });
});
