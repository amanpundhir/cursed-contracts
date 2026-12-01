// Playthrough summary for the Verdict panel (design §10, Requirements 14.2, 14.3, 19.5).
// Imports only from src/lib/ (the one-connection rule).

import type { LevelDescription } from "@/lib/types";

/**
 * "You banished {B} ghost(s). {F} still follow(s) you."
 *
 * Returns null unless `playedGame` is true and the Level's path is "haunted-house".
 * B = Banished_Findings (keys of `banishedChoices`) that are Real_Findings.
 * F = Following_Findings (entries of `ignoredIndices`) that are Real_Findings.
 * Easter_Egg_Findings and indices outside `allFindings` are never counted.
 * The summary is live: per Decision D8, "Keep it as written" clears a choice,
 * so that ghost leaves the "still follow you" count.
 */
export function playthroughSummary(
  level: LevelDescription,
  playedGame: boolean,
  banishedChoices: Readonly<Record<number, number>>,
  ignoredIndices: readonly number[],
): string | null {
  if (!playedGame || level.path !== "haunted-house") return null;

  const isReal = (i: number): boolean => {
    const finding = level.allFindings[i];
    return finding !== undefined && finding.monsterType !== "easter-egg";
  };

  let banished = 0;
  level.allFindings.forEach((_, i) => {
    if (Object.prototype.hasOwnProperty.call(banishedChoices, i) && isReal(i)) {
      banished += 1;
    }
  });

  const following = new Set(
    ignoredIndices.filter((i) => Number.isInteger(i) && isReal(i)),
  ).size;

  const ghostWord = banished === 1 ? "ghost" : "ghosts";
  const followWord = following === 1 ? "follows" : "follow";
  return `You banished ${banished} ${ghostWord}. ${following} still ${followWord} you.`;
}
