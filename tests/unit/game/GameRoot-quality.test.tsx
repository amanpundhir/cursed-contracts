// @vitest-environment jsdom
// GameRoot's quality toggle with a (stand-in) 3D Scene (fine-print-manor task
// 9.5, Requirements 11.1, 11.3; Decision D4): the HUD shows High / Low with
// High selected, and switching it reaches the Scene as a prop while the
// reducer state, the encounter and the Scene itself (no remount) stay as they
// were. Nothing is written to the session.
//
// Like GameRoot-glide.test.tsx, the WebGL probe says "WebGL works" and the
// lazy Scene chunk is replaced by a stub that hands its props to the test.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GameRoot from "@/game/GameRoot";
import type { SceneProps } from "@/game/Scene";
import { RISE_SEC } from "@/game/state/encounter";
import { getSample } from "@/lib/samples";
import { getSessionStore, resetSessionStoreForTests, SESSION_KEY } from "@/lib/session";
import type { LevelDescription } from "@/lib/types";

const captured = vi.hoisted(() => ({
  scene: null as SceneProps | null,
  mounts: 0,
}));

vi.mock("@/game/webgl/probe", () => ({ hasWebGL: () => true }));

vi.mock("@/game/Scene", async () => {
  const { useEffect } = await import("react");
  function StubScene(props: SceneProps) {
    captured.scene = props;
    useEffect(() => {
      captured.mounts += 1;
    }, []);
    return <div data-testid="stub-scene" />;
  }
  return { default: StubScene };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sample = getSample("hollow-pines");

let container: HTMLDivElement;
let root: Root;

function findButton(label: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((b) => b.textContent === label);
}

function click(label: string) {
  const button = findButton(label);
  if (!button) throw new Error(`no button "${label}"`);
  act(() => button.click());
}

function pressed(label: string): string | null {
  return findButton(label)?.getAttribute("aria-pressed") ?? null;
}

function heading(): string {
  return container.querySelector("h2")?.textContent ?? "";
}

async function renderGame(level: LevelDescription) {
  await act(async () => {
    root.render(<GameRoot level={level} onFinished={() => {}} />);
  });
  // Let React.lazy resolve the stub Scene chunk.
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  resetSessionStoreForTests();
  captured.scene = null;
  captured.mounts = 0;
  getSessionStore().startSample("hollow-pines", sample.contractText, sample.level);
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

describe("GameRoot quality toggle", () => {
  it("starts at High and switches mid-encounter without restarting the run or remounting the Scene", async () => {
    const level = getSessionStore().getLevel();
    if (!level) throw new Error("no active session");
    await renderGame(level);
    expect(container.querySelector('[data-testid="stub-scene"]')).not.toBeNull();

    // Requirement 11.1: both options, High selected, in a labelled group.
    const group = container.querySelector('[role="group"]');
    expect(group?.textContent).toContain("Quality");
    expect(pressed("High")).toBe("true");
    expect(pressed("Low")).toBe("false");
    expect(captured.scene?.quality).toBe("High");

    // Into the first room, let the ghost rise, open the rewrites sub-menu.
    click("Skip intro");
    act(() => captured.scene?.dispatch({ type: "enter-room", roomIndex: 0 }));
    act(() => {
      vi.advanceTimersByTime(RISE_SEC * 1000);
    });
    click("Banish it");
    expect(findButton("Back")).toBeDefined();
    const roomHeading = heading();
    const stateBefore = captured.scene?.state;
    const encounterBefore = captured.scene?.encounter;
    const sessionBefore = sessionStorage.getItem(SESSION_KEY);

    // Requirement 11.3: Low applies at once; the run carries on.
    click("Low");
    expect(captured.scene?.quality).toBe("Low");
    expect(pressed("Low")).toBe("true");
    expect(pressed("High")).toBe("false");
    expect(captured.scene?.state).toBe(stateBefore);
    expect(captured.scene?.encounter).toEqual(encounterBefore);
    expect(heading()).toBe(roomHeading);
    expect(findButton("Back")).toBeDefined(); // the HUD's sub-menu is still open
    expect(captured.mounts).toBe(1);

    click("High");
    expect(captured.scene?.quality).toBe("High");
    expect(captured.scene?.state).toBe(stateBefore);
    expect(captured.mounts).toBe(1);

    // Decision D4: the quality is never written to the session.
    expect(sessionStorage.getItem(SESSION_KEY)).toBe(sessionBefore);
    expect(sessionStorage.getItem(SESSION_KEY) ?? "").not.toContain("quality");
  });
});
