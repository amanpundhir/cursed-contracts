// @vitest-environment jsdom
// "Read the walls" (Requirements 15.3, 15.4, 15.6): the full quote of every
// wall clause, with monster icon and severity label, and the 😉 Wink_Marker
// plus "(easter egg)" (and no severity label) on easter eggs.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ReadTheWalls, {
  type ReadTheWallsProps,
  EASTER_EGG_TEXT,
  EMPTY_WALLS_TEXT,
  READ_THE_WALLS_LABEL,
  WINK_MARKER,
} from "@/game/hud/ReadTheWalls";
import { MONSTERS } from "@/lib/monsters";
import { getSample } from "@/lib/samples";
import type { Finding } from "@/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderWalls(findings: readonly Finding[], extra: Omit<ReadTheWallsProps, "findings"> = {}) {
  act(() => root.render(<ReadTheWalls findings={findings} {...extra} />));
}

function toggle(): HTMLButtonElement {
  const button = container.querySelector("button");
  if (!button) throw new Error("no toggle");
  return button;
}

function entries(): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-testid="wall-clause"]')];
}

describe("ReadTheWalls", () => {
  it("is a closed disclosure that opens the full quote of every wall clause, in order", () => {
    const findings = getSample("hollow-pines").level.rooms[0].wallFindings;
    expect(findings.length).toBeGreaterThan(0);
    renderWalls(findings);

    expect(toggle().textContent).toBe(READ_THE_WALLS_LABEL);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(toggle().getAttribute("aria-controls") ?? "");
    expect(panel?.hidden).toBe(true);

    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel?.hidden).toBe(false);

    const quotes = entries().map((e) => e.querySelector('[data-testid="wall-clause-quote"]')?.textContent);
    expect(quotes).toEqual(findings.map((f) => f.quote));
    entries().forEach((entry, i) => {
      const f = findings[i];
      expect(entry.textContent).toContain(MONSTERS[f.monsterType].icon);
      expect(entry.textContent).toContain(f.severity);
      expect(entry.querySelector('[aria-hidden="true"]')?.textContent).toBe(MONSTERS[f.monsterType].icon);
    });

    act(() => toggle().click());
    expect(panel?.hidden).toBe(true);
  });

  it("marks an easter egg with the wink and readable text", () => {
    const findings = getSample("spectresocial").level.hallwayFindings;
    const egg = findings.find((f) => f.monsterType === "easter-egg");
    expect(egg).toBeDefined();
    renderWalls(findings);
    act(() => toggle().click());

    const entry = entries()[findings.indexOf(egg as Finding)];
    expect(entry.querySelector('[aria-hidden="true"]')?.textContent).toBe(WINK_MARKER);
    expect(entry.textContent).toContain(EASTER_EGG_TEXT);
    expect(entry.querySelector('[data-testid="wall-clause-quote"]')?.textContent).toBe(egg?.quote);
  });

  it("leaves the severity label off the easter egg but keeps it on real findings", () => {
    const egg = getSample("spectresocial").level.hallwayFindings.find((f) => f.monsterType === "easter-egg");
    const real = getSample("hollow-pines").level.rooms[0].wallFindings[0];
    expect(egg).toBeDefined();
    expect(real).toBeDefined();
    renderWalls([egg as Finding, real]);
    act(() => toggle().click());

    const [eggEntry, realEntry] = entries();
    const header = (entry: HTMLElement) => entry.querySelector("p")?.textContent ?? "";
    for (const label of ["Haunting", "Curse", "Killer"]) {
      expect(header(eggEntry)).not.toContain(label);
    }
    expect(header(eggEntry)).toContain(EASTER_EGG_TEXT);
    expect(header(realEntry)).toContain(real.severity);
  });

  it("says nothing is written when the place has no wall clauses", () => {
    renderWalls([]);
    act(() => toggle().click());
    expect(entries()).toHaveLength(0);
    expect(container.textContent).toContain(EMPTY_WALLS_TEXT);
  });
});

describe("ReadTheWalls focus requests and the drawer (Requirement 31.6)", () => {
  const findings = getSample("spectresocial").level.hallwayFindings;

  it("opens at the requested clause, highlights and focuses it, and a new nonce asks again", () => {
    expect(findings.length).toBeGreaterThan(0);
    const last = findings.length - 1;
    renderWalls(findings, { variant: "drawer", focusRequest: { index: last, nonce: 1 } });
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    const target = entries()[last];
    expect(target.getAttribute("data-highlighted")).toBe("true");
    expect(document.activeElement).toBe(target);
    // Closed by the player, then the same clause is activated again in 3D.
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    renderWalls(findings, { variant: "drawer", focusRequest: { index: last, nonce: 2 } });
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(entries()[last]);
  });

  it("closes the drawer on Escape and gives focus back to the button", () => {
    renderWalls(findings, { variant: "drawer", focusRequest: { index: 0, nonce: 1 } });
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    act(() => {
      entries()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle());
  });

  it("marks the list as owning the movement keys", () => {
    renderWalls(findings);
    const panel = document.getElementById(toggle().getAttribute("aria-controls") ?? "");
    expect(panel?.hasAttribute("data-walk-block")).toBe(true);
  });
});
