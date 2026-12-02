// @vitest-environment jsdom
// The full-screen HUD overlay (fine-print-manor Requirement 31.1, 31.2, 31.6,
// 31.8): the crosshair, the aim prompt and the controls hint; the top bar
// with "Read the walls", the escape hatch, Quality and the Comfort_Controls
// slot (rendered once); the choices before the top bar in Tab order; and the
// same accessible button names as the page layout.
import { act, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hud, {
  CONTROLS_HINT,
  LEAVE_EARLY_LABEL,
  LOCKED_HINT,
  SKIP_TO_RECKONING_LABEL,
  UNLOCKED_HINT,
  controlsHint,
  type HudProps,
} from "@/game/hud/Hud";
import type { GameAction } from "@/game/state/actions";
import { initialState, type PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { getSample } from "@/lib/samples";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const level = getSample("hollow-pines").level;
let container: HTMLDivElement;
let root: Root;
let sent: GameAction[];

const dispatch: Dispatch<GameAction> = (action) => {
  sent.push(action);
};

function render(state: PlaythroughState, extra: Partial<HudProps> = {}) {
  act(() =>
    root.render(
      <Hud
        state={state}
        level={level}
        dispatch={dispatch}
        encounter={null}
        textOnly={false}
        quality="High"
        onQualityChange={() => {}}
        immersive
        comfortControls={<div role="group" aria-label="Comfort controls" data-testid="comfort-slot" />}
        {...extra}
      />,
    ),
  );
}

function hallway(): PlaythroughState {
  return playthroughReducer(initialState(level), { type: "skip-intro" });
}

function labels(): string[] {
  return [...container.querySelectorAll("button")].map((b) => b.textContent ?? "");
}

beforeEach(() => {
  sent = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("full-screen HUD overlay", () => {
  it("lets the mouse through to the canvas except on its panels", () => {
    render(hallway());
    const section = container.querySelector('section[aria-label="Game controls"]');
    expect(section?.className).toContain("pointer-events-none");
    expect(section?.className).toContain("absolute");
    expect(container.querySelectorAll(".pointer-events-auto").length).toBeGreaterThanOrEqual(2);
  });

  it("puts the door buttons before the top bar in Tab order, and the comfort controls in the top bar once", () => {
    render(hallway());
    const doors = level.rooms.map((r) => `Enter the ${r.monsterType} room`);
    const order = labels().map((l) => l.replace(/^\p{Extended_Pictographic}\uFE0F?/u, ""));
    expect(order.slice(0, doors.length)).toEqual(doors);
    expect(order.slice(doors.length, doors.length + 2)).toEqual(["Read the walls", LEAVE_EARLY_LABEL]);
    expect(order).toContain("High");
    expect(container.querySelectorAll('[data-testid="comfort-slot"]')).toHaveLength(1);
  });

  it("shows the crosshair, the aim prompt and the hint", () => {
    render(hallway(), { aimPrompt: "Enter the Vampire room" });
    expect(container.querySelector('[data-testid="crosshair"]')?.getAttribute("data-aimed")).toBe("true");
    expect(container.querySelector('[data-testid="aim-prompt"]')?.textContent).toBe("[E] Enter the Vampire room");
    expect(container.querySelector('[data-testid="controls-hint"]')?.textContent).toBe(CONTROLS_HINT);
    render(hallway(), { aimPrompt: null, engaged: true, pointerLocked: true });
    expect(container.querySelector('[data-testid="aim-prompt"]')).toBeNull();
    expect(container.querySelector('[data-testid="crosshair"]')?.getAttribute("data-aimed")).toBe("false");
    expect(container.querySelector('[data-testid="controls-hint"]')?.textContent).toBe(LOCKED_HINT);
  });

  it("moves focus to 'Skip to The Reckoning' in the top bar at the Exit", () => {
    const inHallway = hallway();
    render(inHallway);
    render(playthroughReducer(inHallway, { type: "leave-early" }));
    expect(document.activeElement?.textContent).toBe(SKIP_TO_RECKONING_LABEL);
    act(() => (document.activeElement as HTMLButtonElement).click());
    expect(sent).toEqual([{ type: "end" }]);
  });
});

describe("controlsHint", () => {
  it("teaches the controls until the player engages, then names the way back", () => {
    expect(controlsHint(false, false)).toBe(CONTROLS_HINT);
    expect(controlsHint(true, true)).toBe(LOCKED_HINT);
    expect(controlsHint(true, false)).toBe(UNLOCKED_HINT);
  });
});
