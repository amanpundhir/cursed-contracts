// Offline_Notes for the Madame Clause panel (design §10, Requirements 25.2, 25.3, 25.6).
// Shown when the Madame Clause route cannot answer (500, 502, 504, network error).
// Built in the browser from the Level alone: no network request.
// Imports only from src/lib/ (the one-connection rule).

import { DISCLAIMER_LINE } from "@/lib/constants";
import type { Finding, LevelDescription, RoomMonsterType } from "@/lib/types";

export interface OfflineNoteItem {
  quote: string;
  explanation: string;
  monsterType: RoomMonsterType;
}

export interface OfflineNotes {
  intro: string;
  items: OfflineNoteItem[];
  closing: string;
}

/** Intro used when the Level has no Killer Real_Finding (Requirement 25.3). */
export const OFFLINE_NO_KILLERS_INTRO = "I see no deal-breakers in this contract.";

type RealFinding = Finding & { monsterType: RoomMonsterType };

function isRealKiller(finding: Finding): finding is RealFinding {
  return finding.severity === "Killer" && finding.monsterType !== "easter-egg";
}

/**
 * Every Killer Real_Finding in `allFindings` order, each with its quote and
 * explanation. Easter_Egg_Findings are left out even when their severity is
 * Killer. `closing` is always DISCLAIMER_LINE.
 */
export function buildOfflineNotes(level: LevelDescription): OfflineNotes {
  const items = level.allFindings.filter(isRealKiller).map((finding) => ({
    quote: finding.quote,
    explanation: finding.explanation,
    monsterType: finding.monsterType,
  }));

  const intro =
    items.length === 0
      ? OFFLINE_NO_KILLERS_INTRO
      : items.length === 1
        ? "I see 1 deal-breaker in this contract. Do not sign it as written:"
        : `I see ${items.length} deal-breakers in this contract. Do not sign them as written:`;

  return { intro, items, closing: DISCLAIMER_LINE };
}
