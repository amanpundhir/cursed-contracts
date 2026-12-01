// The ghost encounter's phases, timings and choice menu (Requirements 14.1,
// 14.4–14.7, 20.1, 22.1, 22.2, 22.4). Pure: no React, no Three.js, no browser APIs.
//
// GameRoot owns the phase. It sets "rising" when the camera arrives in a room,
// "choosing" after riseDurationSec, and when the player picks a choice (from the
// HUD or the 3D scene) it plays "dissolving" or "attaching" for outroDurationSec
// and only then dispatches the real action to the reducer. The 3D scene
// (Encounter.tsx) and the HUD build their choices from encounterMenu(), so the
// two always offer the same options and send the same actions (Requirement 6.2).

import type { FlickerStep } from "@/game/logic/flicker";
import { PART_BUDGET } from "@/game/logic/scriptedTime";
import type { GameAction } from "@/game/state/actions";

/**
 * - "rising": lights flicker (unless reduced scares) and the ghost rises / fades in.
 * - "choosing": the ghost floats; "Banish it" / "Let it be" are offered.
 * - "dissolving": banished, the ghost dissolves into light.
 * - "attaching": let be, the ghost grins and floats behind the camera.
 */
export type EncounterPhase = "rising" | "choosing" | "dissolving" | "attaching";

/** The comfort settings that change encounter timing. */
export interface ComfortTiming {
  reducedScares: boolean;
  reducedMotion: boolean;
}

/** Normal rise: the ghost comes up through the floor (Requirement 14.1: within 3 s). */
export const RISE_SEC = PART_BUDGET.rise;
/** Reduced scares: a gentle fade-in of at least 1 s, never a sudden pop (Requirement 22.2). */
export const GENTLE_FADE_SEC = 1.5;
/** Reduced motion only: a short fade with no movement. */
export const REDUCED_MOTION_FADE_SEC = 0.5;
/** Dissolve into light / grin and float behind the camera (Requirements 14.6, 14.7: within 2 s). */
export const OUTRO_SEC = PART_BUDGET.resolve;

/** How long the "rising" phase lasts, in seconds. Always ≤ 3. */
export function riseDurationSec(c: ComfortTiming): number {
  // Reduced scares wins over reduced motion: the fade must still last ≥ 1 s.
  if (c.reducedScares) return GENTLE_FADE_SEC;
  if (c.reducedMotion) return REDUCED_MOTION_FADE_SEC;
  return RISE_SEC;
}

/** How long the "dissolving" (banish) or "attaching" (let it be) phase lasts. Always ≤ 2. */
export function outroDurationSec(kind: "banish" | "let-it-be", c: ComfortTiming): number {
  if (c.reducedMotion) return REDUCED_MOTION_FADE_SEC;
  // Both outros use the full resolve budget today; `kind` lets them be tuned apart later.
  return OUTRO_SEC;
}

/** The outro phase that plays before a choice is sent to the reducer. */
export function outroPhaseFor(kind: "banish" | "let-it-be"): "dissolving" | "attaching" {
  return kind === "banish" ? "dissolving" : "attaching";
}

/** True for the two outro phases, when the choice has been made and is playing out. */
export function isOutroPhase(phase: EncounterPhase): phase is "dissolving" | "attaching" {
  return phase === "dissolving" || phase === "attaching";
}

/**
 * How long `phase` lasts with these comfort settings, in seconds.
 * "choosing" has no time limit, so it reports 0 (the ghost just floats).
 */
export function encounterPhaseDurationSec(phase: EncounterPhase, c: ComfortTiming): number {
  switch (phase) {
    case "rising":
      return riseDurationSec(c);
    case "choosing":
      return 0;
    case "dissolving":
      return outroDurationSec("banish", c);
    case "attaching":
      return outroDurationSec("let-it-be", c);
  }
}

/**
 * What GameRoot tells the HUD and the Scene about the current encounter.
 * null outside a room. A fresh room always starts at "rising".
 */
export interface EncounterView {
  /** Index into level.rooms of the room this encounter belongs to. */
  roomIndex: number;
  phase: EncounterPhase;
  /** Length of the current phase in seconds (0 while "choosing"). */
  phaseDurationSec: number;
}

/**
 * Whether the flickering light is on `t` seconds into the flicker: the state of
 * the last step at or before `t`, and on before the first step and when the
 * schedule is empty (reduced scares).
 */
export function lightOnAt(steps: readonly FlickerStep[], t: number): boolean {
  let on = true;
  for (const step of steps) {
    if (step.atSec > t) break;
    on = step.lightOn;
  }
  return on;
}

/** The two choice actions an encounter can end with. */
export type EncounterAction = Extract<GameAction, { type: "banish" } | { type: "let-it-be" }>;

/** What picking a menu item does. */
export type EncounterMenuEffect =
  | { kind: "action"; action: EncounterAction }
  | { kind: "open-rewrites" }
  | { kind: "back" };

export interface EncounterMenuItem {
  /** The visible label, the same in the HUD and the 3D scene. */
  label: string;
  effect: EncounterMenuEffect;
}

/** Most rewrites a Finding can have. */
const MAX_REWRITES = 3;

/**
 * The encounter choices, in display order.
 * - Closed: "Banish it" (opens the rewrites) and "Let it be".
 * - Rewrites open: "Rewrite 1" … "Rewrite n" (n = rewriteCount, at most 3), then "Back".
 */
export function encounterMenu(rewriteCount: number, rewritesOpen: boolean): EncounterMenuItem[] {
  if (!rewritesOpen) {
    return [
      { label: "Banish it", effect: { kind: "open-rewrites" } },
      { label: "Let it be", effect: { kind: "action", action: { type: "let-it-be" } } },
    ];
  }
  const n = Math.max(0, Math.min(MAX_REWRITES, Math.floor(rewriteCount)));
  const items: EncounterMenuItem[] = [];
  for (let rewriteNumber = 1; rewriteNumber <= n; rewriteNumber++) {
    items.push({
      label: `Rewrite ${rewriteNumber}`,
      effect: { kind: "action", action: { type: "banish", rewriteNumber } },
    });
  }
  items.push({ label: "Back", effect: { kind: "back" } });
  return items;
}
