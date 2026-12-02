// Crosshair interaction picking (fine-print-manor Requirement 31.6): the
// nearest tagged object within reach wins, tags are found on parents, and
// untagged or out-of-reach hits are ignored.
import { describe, expect, it, vi } from "vitest";
import {
  INTERACTION_KEY,
  INTERACT_REACH_M,
  aimPromptText,
  interactionOf,
  interactionUserData,
  pickInteraction,
  type AimNode,
  type Interaction,
} from "@/game/camera/aim";

function node(userData: Record<string, unknown> = {}, parent: AimNode | null = null): AimNode {
  return { userData, parent };
}

function tagged(prompt: string, parent: AimNode | null = null): { node: AimNode; interaction: Interaction } {
  const interaction: Interaction = { prompt, activate: vi.fn() };
  return { node: node(interactionUserData(interaction), parent), interaction };
}

describe("interactionUserData / interactionOf", () => {
  it("stores the interaction under INTERACTION_KEY and finds it on the node or an ancestor", () => {
    const door = tagged("Enter the Vampire room");
    expect(door.node.userData[INTERACTION_KEY]).toBe(door.interaction);
    const leaf = node({}, node({}, door.node));
    expect(interactionOf(leaf)).toBe(door.interaction);
    expect(interactionOf(node())).toBeNull();
    expect(interactionOf(null)).toBeNull();
  });

  it("ignores malformed tags", () => {
    expect(interactionOf(node({ [INTERACTION_KEY]: { prompt: "", activate: () => {} } }))).toBeNull();
    expect(interactionOf(node({ [INTERACTION_KEY]: { prompt: "x" } }))).toBeNull();
    expect(interactionOf(node({ [INTERACTION_KEY]: "Enter" }))).toBeNull();
  });
});

describe("pickInteraction", () => {
  it("returns the nearest tagged hit within reach, whatever the hit order", () => {
    const near = tagged("Banish it");
    const far = tagged("Let it be");
    const hits = [
      { distance: 3, object: far.node },
      { distance: 1.2, object: node({}, near.node) },
    ];
    expect(pickInteraction(hits)).toBe(near.interaction);
  });

  it("skips untagged hits and anything beyond reach", () => {
    const wall = tagged("Read the wall clause");
    expect(pickInteraction([{ distance: 1, object: node() }, { distance: 2, object: wall.node }])).toBe(wall.interaction);
    expect(pickInteraction([{ distance: INTERACT_REACH_M + 0.01, object: wall.node }])).toBeNull();
    expect(pickInteraction([{ distance: INTERACT_REACH_M, object: wall.node }])).toBe(wall.interaction);
    expect(pickInteraction([{ distance: 2, object: wall.node }], 1)).toBeNull();
  });

  it("ignores negative and non-finite distances, and returns null for no hits", () => {
    const door = tagged("Enter the Zombie room");
    expect(pickInteraction([{ distance: -1, object: door.node }])).toBeNull();
    expect(pickInteraction([{ distance: Number.NaN, object: door.node }])).toBeNull();
    expect(pickInteraction([])).toBeNull();
  });
});

describe("aimPromptText", () => {
  it("prefixes the action with the E key", () => {
    expect(aimPromptText("Open the curtains")).toBe("[E] Open the curtains");
  });
});
