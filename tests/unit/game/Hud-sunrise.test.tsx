// @vitest-environment jsdom
// The sunrise HUD (Requirements 19.2, 19.4–19.6, 20.1, 20.3, 21.1): the
// subtitle and buttons of each sunrise beat, the actions they send, the two
// "[YES]" buttons, and where keyboard focus goes when the choices change.
//
// The Hud is driven by the real playthroughReducer through a tiny harness, so
// each click goes through the same transition GameRoot would apply.
import { act, useLayoutEffect, useReducer, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Hud, {
  APPROVE_LABEL,
  APPROVE_QUESTION,
  DRINK_COFFEE_LABEL,
  GO_TO_COMPUTER_LABEL,
  OPEN_CURTAINS_LABEL,
  SKIP_TO_RECKONING_LABEL,
  SUNRISE_ALARM_LINE,
  SUNRISE_SIP_LINE,
} from "@/game/hud/Hud";
import type { GameAction } from "@/game/state/actions";
import { initialState, type PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { getSample } from "@/lib/samples";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sunnySide = getSample("sunny-side").level;

let container: HTMLDivElement;
let root: Root;
let sent: GameAction[];
let current: PlaythroughState;

function Harness({ start }: { start: PlaythroughState }) {
  const [state, reduce] = useReducer(playthroughReducer, start);
  useLayoutEffect(() => {
    current = state;
  });
  const dispatch: Dispatch<GameAction> = (action) => {
    sent.push(action);
    reduce(action);
  };
  return (
    <Hud
      state={state}
      level={sunnySide}
      dispatch={dispatch}
      encounter={null}
      textOnly
      quality="High"
      onQualityChange={() => {}}
    />
  );
}

function render(start: PlaythroughState = initialState(sunnySide)) {
  act(() => root.render(<Harness start={start} />));
}

function heading(): string {
  return container.querySelector("h2")?.textContent ?? "";
}

/** Subtitle lines in the aria-live panel (everything after the place heading). */
function subtitles(): string[] {
  const panel = container.querySelector('[aria-live="polite"]');
  return [...(panel?.querySelectorAll("p") ?? [])].map((p) => p.textContent ?? "");
}

function buttons(): HTMLButtonElement[] {
  return [...container.querySelectorAll("button")];
}

function labels(): string[] {
  return buttons().map((b) => b.textContent ?? "");
}

function click(label: string) {
  const button = buttons().find((b) => b.textContent === label);
  if (!button) throw new Error(`no button "${label}"`);
  act(() => button.click());
}

beforeEach(() => {
  expect(sunnySide.path).toBe("sunrise");
  sent = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("sunrise HUD", () => {
  it("starts in the dim bedroom with the alarm line, 'Open the curtains' and the skip", () => {
    render();
    expect(heading()).toBe("Bedroom");
    expect(subtitles()).toEqual([SUNRISE_ALARM_LINE]);
    expect(SUNRISE_ALARM_LINE).toBe("Morning. Your alarm is ticking.");
    expect(labels()).toEqual([OPEN_CURTAINS_LABEL, SKIP_TO_RECKONING_LABEL]);
    expect(OPEN_CURTAINS_LABEL).toBe("Open the curtains");
    // Nothing moves focus on the first render (the page heading owns it).
    expect(document.activeElement).toBe(document.body);
  });

  it("opens the curtains: sends open-curtains, offers coffee and the computer, focuses the coffee", () => {
    render();
    click(OPEN_CURTAINS_LABEL);
    expect(sent).toEqual([{ type: "open-curtains" }]);
    expect(heading()).toBe("Bedroom at sunrise");
    expect(subtitles()).toEqual([]);
    expect(labels()).toEqual([DRINK_COFFEE_LABEL, GO_TO_COMPUTER_LABEL, SKIP_TO_RECKONING_LABEL]);
    expect(DRINK_COFFEE_LABEL).toBe("Drink the coffee");
    expect(GO_TO_COMPUTER_LABEL).toBe("Go to the computer");
    expect(document.activeElement?.textContent).toBe(DRINK_COFFEE_LABEL);
  });

  it("drinks the coffee once: the sip line shows, the button goes, focus moves to the computer", () => {
    render();
    click(OPEN_CURTAINS_LABEL);
    click(DRINK_COFFEE_LABEL);
    expect(sent.at(-1)).toEqual({ type: "drink-coffee" });
    expect(current.coffeeDrunk).toBe(true);
    expect(subtitles()).toEqual([SUNRISE_SIP_LINE]);
    expect(SUNRISE_SIP_LINE).toBe("*sip* Much better.");
    expect(labels()).toEqual([GO_TO_COMPUTER_LABEL, SKIP_TO_RECKONING_LABEL]);
    expect(document.activeElement?.textContent).toBe(GO_TO_COMPUTER_LABEL);
  });

  it("shows the Approve_Screen with two '[YES]' buttons described by the question", () => {
    render();
    click(OPEN_CURTAINS_LABEL);
    click(GO_TO_COMPUTER_LABEL); // coffee is optional
    expect(sent.at(-1)).toEqual({ type: "go-to-computer" });
    expect(heading()).toBe("The computer");
    expect(subtitles()).toEqual([APPROVE_QUESTION]);
    expect(APPROVE_QUESTION).toBe("Approve this contract?");
    expect(APPROVE_LABEL).toBe("[YES]");
    expect(labels()).toEqual([APPROVE_LABEL, APPROVE_LABEL, SKIP_TO_RECKONING_LABEL]);

    const yes = buttons().filter((b) => b.textContent === APPROVE_LABEL);
    expect(yes).toHaveLength(2);
    for (const button of yes) {
      expect(button.tagName).toBe("BUTTON");
      const described = document.getElementById(button.getAttribute("aria-describedby") ?? "");
      expect(described?.textContent).toBe(APPROVE_QUESTION);
    }
    expect(document.activeElement).toBe(yes[0]);
  });

  it.each([0, 1])("[YES] button %i sends approve and ends the run", (which) => {
    render({ ...initialState(sunnySide), beat: "computer", curtainsOpen: true });
    const yes = buttons().filter((b) => b.textContent === APPROVE_LABEL);
    act(() => yes[which].click());
    expect(sent).toEqual([{ type: "approve" }]);
    expect(current.ended).toBe(true);
    expect(buttons().filter((b) => b.textContent === APPROVE_LABEL)).toHaveLength(0);
  });

  it.each(["bedroomDim", "bedroomLit", "computer"] as const)(
    "offers 'Skip to The Reckoning' in %s, which sends end",
    (beat) => {
      render({ ...initialState(sunnySide), beat, curtainsOpen: beat !== "bedroomDim" });
      click(SKIP_TO_RECKONING_LABEL);
      expect(sent).toEqual([{ type: "end" }]);
      expect(current.ended).toBe(true);
    },
  );
});
