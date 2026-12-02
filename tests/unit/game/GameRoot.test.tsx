// @vitest-environment jsdom
// GameRoot in the text-only house: timers, pause on a hidden tab, the
// idempotent ending, and a fresh run after <Activity> hides and shows the page
// (Requirements 5.5, 5.6, 7.4, 17.3, 24.3, 25.1, 30.2).
//
// jsdom has no WebGL, and getContext is stubbed to return null (the same
// "no WebGL" browser the e2e shell test simulates), so the Scene chunk is
// never loaded here.
//
// The real Hud is wrapped to capture the shared dispatcher it receives (the
// same GameRoot-wrapped `act` the Scene gets), so some tests can send actions
// exactly as the Scene would, including ones the HUD would not offer right now.
//
// Encounter (Requirements 14.1–14.7, 22.2): a room starts "rising"; the choice
// appears after riseDurationSec; a choice plays its outro for outroDurationSec
// before the reducer (and so the session) sees it. jsdom has no matchMedia,
// so Reduced_Motion is off here.
import { Activity, StrictMode, act, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import GameRoot from "@/game/GameRoot";
import {
  APPROVE_LABEL,
  APPROVE_QUESTION,
  ATTACHING_LINE,
  DISSOLVING_LINE,
  RISING_LINE,
  SUNRISE_ALARM_LINE,
  SUNRISE_SIP_LINE,
  TEXT_ONLY_NOTICE,
  TIME_CAP_NUDGE,
  type HudProps,
} from "@/game/hud/Hud";
import { findFindingIndex } from "@/game/logic/findFinding";
import { PART_BUDGET, TIME_CAP_SEC } from "@/game/logic/scriptedTime";
import type { GameAction } from "@/game/state/actions";
import { GENTLE_FADE_SEC, OUTRO_SEC, RISE_SEC } from "@/game/state/encounter";
import { getSample } from "@/lib/samples";
import { getSessionStore, resetSessionStoreForTests } from "@/lib/session";
import type { LevelDescription } from "@/lib/types";

const hud = vi.hoisted(() => ({ dispatch: null as Dispatch<GameAction> | null }));

vi.mock("@/game/hud/Hud", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/game/hud/Hud")>();
  const { useLayoutEffect } = await import("react");
  const RealHud = actual.default;
  function CapturingHud(props: HudProps) {
    useLayoutEffect(() => {
      hud.dispatch = props.dispatch;
    });
    return <RealHud {...props} />;
  }
  return { ...actual, default: CapturingHud };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hollowPinesSample = getSample("hollow-pines");
const hollowPines = hollowPinesSample.level;

let container: HTMLDivElement;
let root: Root;
let visibility: DocumentVisibilityState = "visible";
let markGamePlayed: MockInstance<() => void>;
let recordBanish: MockInstance<(findingIndex: number, rewriteIndex: number) => void>;
let recordLetItBe: MockInstance<(findingIndex: number) => void>;
let onFinished: ReturnType<typeof vi.fn<() => void>>;

function render(
  level: LevelDescription,
  mode: "visible" | "hidden" = "visible",
  strict = false,
) {
  const tree = (
    <Activity mode={mode}>
      <GameRoot level={level} onFinished={onFinished} />
    </Activity>
  );
  act(() => {
    root.render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  });
}

function send(action: GameAction) {
  const dispatch = hud.dispatch;
  if (!dispatch) throw new Error("the Hud has not rendered");
  act(() => dispatch(action));
}

function heading(): string {
  return container.querySelector("h2")?.textContent ?? "";
}

function buttonLabels(): string[] {
  return [...container.querySelectorAll("button")].map((b) => b.textContent ?? "");
}

function findButton(label: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((b) => b.textContent === label);
}

function click(label: string) {
  const button = findButton(label);
  if (!button) throw new Error(`no button "${label}"`);
  act(() => button.click());
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Lets the ghost finish rising (default comfort settings). */
function rise() {
  advance(RISE_SEC * 1000);
}

/** Lets the banish / let-it-be outro finish (default comfort settings). */
function outro() {
  advance(OUTRO_SEC * 1000);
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
  hud.dispatch = null;
  markGamePlayed = vi.spyOn(getSessionStore(), "markGamePlayed");
  recordBanish = vi.spyOn(getSessionStore(), "recordBanish");
  recordLetItBe = vi.spyOn(getSessionStore(), "recordLetItBe");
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
    // No 3D to render, so no quality toggle.
    expect(findButton("High")).toBeUndefined();
    expect(findButton("Low")).toBeUndefined();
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

describe("GameRoot session writes", () => {
  beforeEach(() => {
    getSessionStore().startSample("hollow-pines", hollowPinesSample.contractText, hollowPines);
  });

  /** The Level as the game gets it: a JSON copy, read back from the session. */
  function sessionLevel(): LevelDescription {
    const level = getSessionStore().getLevel();
    if (!level) throw new Error("no active session");
    return level;
  }

  it("saves each accepted choice exactly once under StrictMode, and never on a rejected action or a remount", () => {
    const level = sessionLevel();
    const bossIndex = findFindingIndex(level.allFindings, level.rooms[0].bossFinding);
    expect(bossIndex).toBeGreaterThanOrEqual(0);

    render(level, "visible", true);
    click("Skip intro");
    send({ type: "enter-room", roomIndex: 0 });
    rise();
    send({ type: "banish", rewriteNumber: 1 });
    expect(recordBanish).not.toHaveBeenCalled(); // the outro plays first
    outro();

    expect(recordBanish).toHaveBeenCalledTimes(1);
    expect(recordBanish).toHaveBeenCalledWith(bossIndex, 0);
    expect(getSessionStore().getSnapshot().banishedChoices).toEqual({ [bossIndex]: 0 });

    // Rejected by the reducer (no room open now): nothing more is written.
    send({ type: "banish", rewriteNumber: 2 });
    send({ type: "let-it-be" });

    // A later room's choice writes only that room; room 0 is not written again.
    send({ type: "enter-room", roomIndex: 1 });
    rise();
    send({ type: "let-it-be" });
    outro();
    expect(recordLetItBe).toHaveBeenCalledTimes(1);

    // D7: hiding and showing the page starts a fresh run; it writes nothing.
    render(level, "hidden", true);
    render(level, "visible", true);
    expect(heading()).toBe("Fine Print Manor");

    expect(recordBanish).toHaveBeenCalledTimes(1);
    expect(recordLetItBe).toHaveBeenCalledTimes(1);
  });

  it("saves let-it-be on the boss's finding index", () => {
    const level = sessionLevel();
    const bossIndex = findFindingIndex(level.allFindings, level.rooms[1].bossFinding);

    render(level);
    click("Skip intro");
    send({ type: "enter-room", roomIndex: 1 });
    rise();
    send({ type: "let-it-be" });
    outro();

    expect(recordLetItBe).toHaveBeenCalledTimes(1);
    expect(recordLetItBe).toHaveBeenCalledWith(bossIndex);
    expect(recordBanish).not.toHaveBeenCalled();
  });

  it("writes nothing for a skipped room or for leaving early", () => {
    render(sessionLevel());
    click("Skip intro");
    send({ type: "enter-room", roomIndex: 0 });
    click("Skip room");
    expect(heading()).toBe("Hallway");
    send({ type: "enter-room", roomIndex: 1 });
    click("Leave house early");
    click("Skip to The Reckoning");

    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(recordBanish).not.toHaveBeenCalled();
    expect(recordLetItBe).not.toHaveBeenCalled();
  });

  it("finishes the encounter with one contract-free warning when the boss is missing from allFindings", () => {
    const level = sessionLevel();
    const boss = level.rooms[0].bossFinding;
    const broken: LevelDescription = {
      ...level,
      allFindings: level.allFindings.filter((f) => f.quote !== boss.quote),
    };
    expect(findFindingIndex(broken.allFindings, boss)).toBe(-1);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    render(broken);
    click("Skip intro");
    send({ type: "enter-room", roomIndex: 0 });
    rise();
    send({ type: "let-it-be" });
    outro();

    expect(heading()).toBe("Hallway"); // the encounter still finished
    expect(recordLetItBe).not.toHaveBeenCalled();
    expect(recordBanish).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const message = warn.mock.calls[0].map(String).join(" ");
    expect(message).not.toContain(boss.quote);
    expect(message).not.toContain(boss.explanation);
  });
});

describe("GameRoot encounter", () => {
  beforeEach(() => {
    getSessionStore().startSample("hollow-pines", hollowPinesSample.contractText, hollowPines);
  });

  function sessionLevel(): LevelDescription {
    const level = getSessionStore().getLevel();
    if (!level) throw new Error("no active session");
    return level;
  }

  function bossQuote(): string | null {
    return container.querySelector('[data-testid="boss-quote"]')?.textContent ?? null;
  }

  function enterFirstRoom(level: LevelDescription) {
    render(level);
    click("Skip intro");
    // The door button's text is the monster icon (aria-hidden) + its name.
    const label = `Enter the ${level.rooms[0].monsterType} room`;
    const door = [...container.querySelectorAll("button")].find((b) => b.textContent?.endsWith(label));
    if (!door) throw new Error(`no button "${label}"`);
    act(() => door.click());
  }

  it("rises first, then shows the curse line, the exact quote and the choice", () => {
    const level = sessionLevel();
    const boss = level.rooms[0].bossFinding;
    enterFirstRoom(level);

    expect(container.textContent).toContain(RISING_LINE);
    expect(bossQuote()).toBeNull();
    expect(findButton("Banish it")).toBeUndefined();
    expect(buttonLabels()).toContain("Skip room");

    advance(RISE_SEC * 1000 - 1);
    expect(findButton("Banish it")).toBeUndefined();
    advance(1);

    expect(container.textContent).toContain(boss.curseLine);
    expect(container.textContent).not.toContain(RISING_LINE);
    expect(bossQuote()).toBe(boss.quote);
    expect(buttonLabels().slice(0, 2)).toEqual(["Banish it", "Let it be"]);
    expect(document.activeElement).toBe(findButton("Banish it")); // Requirement 20.3
  });

  it("banishes through the HUD buttons: the outro plays, then exactly one recordBanish(i, 0)", () => {
    const level = sessionLevel();
    const boss = level.rooms[0].bossFinding;
    const bossIndex = findFindingIndex(level.allFindings, boss);
    enterFirstRoom(level);
    rise();

    // "Banish it" opens one button per rewrite, each with its full text, plus "Back".
    click("Banish it");
    const rewriteButtons = [...container.querySelectorAll("button")].filter((b) =>
      (b.textContent ?? "").startsWith("Rewrite "),
    );
    expect(rewriteButtons.map((b) => b.textContent)).toEqual(
      boss.rewrites.map((text, i) => `Rewrite ${i + 1}: ${text}`),
    );
    expect(document.activeElement).toBe(rewriteButtons[0]);
    expect(findButton("Back")).toBeDefined();

    click("Back");
    expect(findButton("Rewrite 1")).toBeUndefined();
    expect(document.activeElement).toBe(findButton("Banish it"));

    click("Banish it");
    click(`Rewrite 1: ${boss.rewrites[0]}`);

    // Dissolving: a short line, no choice buttons, no "Skip room", nothing saved yet.
    expect(container.textContent).toContain(DISSOLVING_LINE);
    expect(buttonLabels().filter((l) => l !== "Read the walls")).toEqual(["Leave house early"]);
    expect(recordBanish).not.toHaveBeenCalled();
    send({ type: "banish", rewriteNumber: 2 }); // a second pick during the outro is ignored

    advance(OUTRO_SEC * 1000 - 1);
    expect(recordBanish).not.toHaveBeenCalled();
    advance(1);

    expect(heading()).toBe("Hallway");
    expect(recordBanish).toHaveBeenCalledTimes(1);
    expect(recordBanish).toHaveBeenCalledWith(bossIndex, 0);
    expect(recordLetItBe).not.toHaveBeenCalled();
  });

  it("ignores banish and let-it-be while the ghost is still rising", () => {
    const level = sessionLevel();
    enterFirstRoom(level);
    send({ type: "banish", rewriteNumber: 1 });
    send({ type: "let-it-be" });
    expect(container.textContent).toContain(RISING_LINE);

    rise();
    outro();
    expect(heading()).toBe(`The ${level.rooms[0].monsterType} room`);
    expect(findButton("Banish it")).toBeDefined();
    expect(recordBanish).not.toHaveBeenCalled();
    expect(recordLetItBe).not.toHaveBeenCalled();
  });

  it("leaving early during the outro goes to the Exit at once and writes nothing", () => {
    const level = sessionLevel();
    enterFirstRoom(level);
    rise();
    click("Let it be");
    expect(container.textContent).toContain(ATTACHING_LINE);

    send({ type: "skip-room" }); // ignored during the outro
    expect(container.textContent).toContain(ATTACHING_LINE);

    click("Leave house early");
    expect(heading()).toBe("Exit");
    advance(OUTRO_SEC * 1000 * 2);
    expect(recordLetItBe).not.toHaveBeenCalled();
    expect(recordBanish).not.toHaveBeenCalled();
  });

  it("uses the gentle fade under reduced scares, applied without a restart", () => {
    const level = sessionLevel();
    act(() => getSessionStore().updatePreferences({ reducedScares: true }));
    enterFirstRoom(level);

    advance(GENTLE_FADE_SEC * 1000 - 1);
    expect(findButton("Banish it")).toBeUndefined();
    advance(1);
    expect(findButton("Banish it")).toBeDefined();
    expect(GENTLE_FADE_SEC).toBeGreaterThanOrEqual(1); // Requirement 22.2
    expect(GENTLE_FADE_SEC).toBeLessThan(RISE_SEC);
  });
});

describe("GameRoot sunrise", () => {
  const sunnySide = getSample("sunny-side").level;

  it("plays the whole sunrise through the HUD and ends once on [YES]", () => {
    expect(sunnySide.path).toBe("sunrise");
    render(sunnySide);
    expect(heading()).toBe("Bedroom");
    expect(container.textContent).toContain(SUNRISE_ALARM_LINE);

    click("Open the curtains");
    expect(heading()).toBe("Bedroom at sunrise");
    click("Drink the coffee");
    expect(container.textContent).toContain(SUNRISE_SIP_LINE);
    click("Go to the computer");
    expect(heading()).toBe("The computer");
    expect(container.textContent).toContain(APPROVE_QUESTION);
    expect(buttonLabels().filter((l) => l === APPROVE_LABEL)).toHaveLength(2);
    expect(markGamePlayed).not.toHaveBeenCalled();

    // The second "[YES]" works just as well as the first.
    const yes = [...container.querySelectorAll("button")].filter((b) => b.textContent === APPROVE_LABEL);
    act(() => yes[1].click());
    expect(markGamePlayed).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(getSessionStore().getSnapshot().playedGame).toBe(true);

    send({ type: "approve" }); // already over: a no-op
    advance(60_000);
    expect(markGamePlayed).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});
