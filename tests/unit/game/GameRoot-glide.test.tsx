// @vitest-environment jsdom
// GameRoot with a (stand-in) 3D Scene: room changes are dropped while the
// camera glides, so two glides never overlap (fine-print-manor task 9.1,
// Requirement 9.6).
//
// A separate file from GameRoot.test.tsx because GameRoot caches its WebGL
// probe per page load (module scope): here the probe says "WebGL works" and
// the lazy Scene chunk is replaced by a stub that only hands its props to the
// test, so the test can report glide starts and ends the way GuidedCamera does.
import { act, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GameRoot from "@/game/GameRoot";
import type { HudProps } from "@/game/hud/Hud";
import type { SceneProps } from "@/game/Scene";
import type { GameAction } from "@/game/state/actions";
import { getSample } from "@/lib/samples";
import { getSessionStore, resetSessionStoreForTests } from "@/lib/session";
import type { LevelDescription } from "@/lib/types";

const captured = vi.hoisted(() => ({
  scene: null as SceneProps | null,
  dispatch: null as Dispatch<GameAction> | null,
}));

vi.mock("@/game/webgl/probe", () => ({ hasWebGL: () => true }));

vi.mock("@/game/Scene", () => {
  function StubScene(props: SceneProps) {
    captured.scene = props;
    return <div data-testid="stub-scene" />;
  }
  return { default: StubScene };
});

vi.mock("@/game/hud/Hud", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/game/hud/Hud")>();
  const RealHud = actual.default;
  function CapturingHud(props: HudProps) {
    captured.dispatch = props.dispatch;
    return <RealHud {...props} />;
  }
  return { ...actual, default: CapturingHud };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sample = getSample("hollow-pines");

let container: HTMLDivElement;
let root: Root;

function send(action: GameAction) {
  const dispatch = captured.dispatch;
  if (!dispatch) throw new Error("the Hud has not rendered");
  act(() => dispatch(action));
}

function glide(gliding: boolean) {
  const scene = captured.scene;
  if (!scene?.onGlideChange) throw new Error("the Scene has not rendered");
  act(() => scene.onGlideChange?.(gliding));
}

function heading(): string {
  return container.querySelector("h2")?.textContent ?? "";
}

function glidingAttr(): string | null {
  return container.querySelector('[data-testid="game-root"]')?.getAttribute("data-camera-gliding") ?? null;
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
  sessionStorage.clear();
  resetSessionStoreForTests();
  captured.scene = null;
  captured.dispatch = null;
  getSessionStore().startSample("hollow-pines", sample.contractText, sample.level);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("GameRoot camera glides", () => {
  it("ignores enter-room and skip-room while the camera glides, and accepts them once it has arrived", async () => {
    const level = getSessionStore().getLevel();
    if (!level) throw new Error("no active session");
    await renderGame(level);
    expect(container.querySelector('[data-testid="stub-scene"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="game-root"]')?.getAttribute("data-text-only")).toBe("false");

    send({ type: "skip-intro" });
    expect(heading()).toBe("Hallway");

    // Gliding into the hallway: the door click is dropped.
    glide(true);
    expect(glidingAttr()).toBe("true");
    send({ type: "enter-room", roomIndex: 0 });
    expect(heading()).toBe("Hallway");

    // Arrived: the same click now enters the room.
    glide(false);
    expect(glidingAttr()).toBe("false");
    send({ type: "enter-room", roomIndex: 0 });
    const roomHeading = `The ${level.rooms[0].monsterType} room`;
    expect(heading()).toBe(roomHeading);

    // Gliding in from the doorway: "Skip room" is dropped too.
    glide(true);
    send({ type: "skip-room" });
    expect(heading()).toBe(roomHeading);

    // Leaving early is never blocked, even mid-glide.
    send({ type: "leave-early" });
    expect(heading()).toBe("Exit");
  });
});
