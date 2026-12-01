// Curse_List filter helpers (design §10, Requirements 18.2, 18.3).
// Imports only from src/lib/ (the one-connection rule).

import { MONSTER_TYPES } from "@/lib/types";
import type { Finding, MonsterType } from "@/lib/types";

/**
 * "all" followed by each MonsterType present in `findings`, in MONSTER_TYPES order.
 */
export function filterOptions(
  findings: readonly Pick<Finding, "monsterType">[],
): ("all" | MonsterType)[] {
  const present = new Set(findings.map((f) => f.monsterType));
  return ["all", ...MONSTER_TYPES.filter((t) => present.has(t))];
}

/**
 * Indexes into `findings` (allFindings indexes) shown for `filter`, ascending.
 * "all" returns every index.
 */
export function filterIndexes(
  findings: readonly Pick<Finding, "monsterType">[],
  filter: "all" | MonsterType,
): number[] {
  const indexes: number[] = [];
  findings.forEach((f, i) => {
    if (filter === "all" || f.monsterType === filter) indexes.push(i);
  });
  return indexes;
}
