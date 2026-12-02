// Crosshair interaction (fine-print-manor Requirement 31.6). Pure: no React,
// no Three.js, no browser APIs.
//
// An interactive 3D object (a door, a wall clause, an encounter plaque, the
// sunrise curtains, mug, computer and [YES] plaques) carries an Interaction
// in its `userData` under INTERACTION_KEY, next to the R3F onClick handler
// that does the same thing. AimProbe raycasts from the crosshair (or the
// pointer when the cursor is free), and `pickInteraction` walks the hits from
// nearest to farthest and up each hit's parents to the first tagged object
// within reach. Its prompt goes to the HUD ("[E] Enter the Vampire room"),
// and E calls its `activate`.
//
// The shapes below are structural, so this file needs no Three.js types:
// a THREE.Object3D and a THREE.Intersection fit them as they are.

/** The `userData` key that marks an interactive object. */
export const INTERACTION_KEY = "ccInteraction";

/** How far the player can reach to interact, in metres (from the eye). */
export const INTERACT_REACH_M = 6.5;

/** What an interactive object does, and how the HUD names it. */
export interface Interaction {
  /** The action, as the HUD prompt shows it after "[E]", e.g. "Enter the Vampire room". */
  prompt: string;
  /** Sends the same Game_Action (or HUD effect) as the matching HUD button. */
  activate: () => void;
}

/** The part of a scene node pickInteraction reads (a THREE.Object3D fits). */
export interface AimNode {
  userData: Record<string, unknown>;
  parent: AimNode | null;
}

/** The part of a raycast hit pickInteraction reads (a THREE.Intersection fits). */
export interface AimHit {
  distance: number;
  object: AimNode;
}

/** `userData` for an interactive object (spread into the R3F `userData` prop). */
export function interactionUserData(interaction: Interaction): Record<string, Interaction> {
  return { [INTERACTION_KEY]: interaction };
}

function isInteraction(value: unknown): value is Interaction {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<Interaction>;
  return typeof v.prompt === "string" && v.prompt.length > 0 && typeof v.activate === "function";
}

/** The Interaction on `node` or its nearest tagged ancestor, or null. */
export function interactionOf(node: AimNode | null): Interaction | null {
  for (let n = node; n !== null; n = n.parent) {
    const tag = n.userData?.[INTERACTION_KEY];
    if (isInteraction(tag)) return tag;
  }
  return null;
}

/**
 * The Interaction the player is aiming at: the nearest hit (hits need not be
 * sorted) that belongs to a tagged object and lies within `reach` metres.
 * Hits with a negative or non-finite distance are ignored.
 */
export function pickInteraction(hits: readonly AimHit[], reach: number = INTERACT_REACH_M): Interaction | null {
  const inReach = hits
    .filter((h) => Number.isFinite(h.distance) && h.distance >= 0 && h.distance <= reach)
    .sort((a, b) => a.distance - b.distance);
  for (const hit of inReach) {
    const found = interactionOf(hit.object);
    if (found) return found;
  }
  return null;
}

/** The text of the HUD aim prompt for an action, e.g. "[E] Read the wall clause". */
export function aimPromptText(prompt: string): string {
  return `[E] ${prompt}`;
}

/** Prompt for a wall clause, which opens "Read the walls" at that clause. */
export const READ_WALL_PROMPT = "Read the wall clause";
