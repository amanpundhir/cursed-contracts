// Monster and severity display data (design §7).
// Pure data: shared by the Choice page, The Reckoning and later the game.
// Imports only from @/lib/types.

import type { MonsterType, Severity } from "@/lib/types";

export interface MonsterDisplay {
  /** Emoji shown next to the name (never used alone, so colour is not the only cue). */
  icon: string;
  /** Display name, e.g. "Vampire" or "Easter egg". */
  name: string;
  /** Short plain-English meaning, e.g. "Drains your money". */
  meaning: string;
}

export const MONSTERS: Readonly<Record<MonsterType, MonsterDisplay>> = {
  Vampire: { icon: "🧛", name: "Vampire", meaning: "Drains your money" },
  Zombie: { icon: "🧟", name: "Zombie", meaning: "Won't die" },
  Phantom: { icon: "👁️", name: "Phantom", meaning: "Watches you" },
  Mummy: { icon: "🪦", name: "Mummy", meaning: "Binds and gags you" },
  Werewolf: { icon: "🐺", name: "Werewolf", meaning: "Changes form" },
  "easter-egg": { icon: "😉", name: "Easter egg", meaning: "A joke clause" },
};

export interface SeverityDisplay {
  /** Same as the Severity value: "Haunting", "Curse" or "Killer". */
  label: Severity;
  /** Short plain-English meaning. */
  meaning: string;
}

export const SEVERITY_LABELS: Readonly<Record<Severity, SeverityDisplay>> = {
  Haunting: { label: "Haunting", meaning: "Minor, worth knowing" },
  Curse: { label: "Curse", meaning: "Serious, negotiate it" },
  Killer: { label: "Killer", meaning: "Deal-breaker, don't sign as written" },
};

/** Display data for one monster type. */
export function monsterDisplay(type: MonsterType): MonsterDisplay {
  return MONSTERS[type];
}
