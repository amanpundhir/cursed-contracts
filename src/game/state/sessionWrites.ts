// Session writes for boss choices (Requirements 4.6, 4.7, 5.1, 5.2).
// Pure: no React, no Three.js, no browser APIs. GameRoot turns the result into
// a recordBanish / recordLetItBe call, or a console warning.
//
// The room's boss finding is matched to allFindings by its Finding_Key through
// findFindingIndex, never by object identity: after the sessionStorage round
// trip the findings are copies.

import type { LevelDescription } from "@/lib/types";
import { findFindingIndex } from "@/game/logic/findFinding";
import type { BossChoice } from "./playthrough";

export type SessionWrite =
  | { kind: "banish"; findingIndex: number; rewriteIndex: number }
  | { kind: "let-it-be"; findingIndex: number }
  | { kind: "warn" };

/**
 * The session call for the choice recorded in room `roomIndex`.
 *
 * `choice.rewriteIndex` is already zero-based: the reducer converted the
 * player's "Rewrite n" with rewriteNumberToIndex(n) when it accepted the
 * banish. So "Rewrite n" ends up as recordBanish(i, n - 1) (Requirement 5.1).
 *
 * Returns `{ kind: "warn" }` (no session call) when the boss finding is not in
 * allFindings (Requirement 4.7). The same applies to a room index with no room
 * or a banish without a rewrite index; the reducer never produces either.
 */
export function sessionWriteFor(
  level: LevelDescription,
  roomIndex: number,
  choice: BossChoice,
): SessionWrite {
  const room = level.rooms[roomIndex];
  if (room === undefined) return { kind: "warn" };

  const findingIndex = findFindingIndex(level.allFindings, room.bossFinding);
  if (findingIndex === -1) return { kind: "warn" };

  if (choice.kind === "let-it-be") return { kind: "let-it-be", findingIndex };

  const rewriteIndex = choice.rewriteIndex;
  if (rewriteIndex === undefined) return { kind: "warn" };
  return { kind: "banish", findingIndex, rewriteIndex };
}
