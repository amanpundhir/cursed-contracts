// Level generator: turns an AnalysisResult into a LevelDescription.
// Pure and deterministic. Easter-egg findings never affect path, score or verdict.

import type {
  AnalysisResult,
  Finding,
  LevelDescription,
  LevelPath,
  RoomMonsterType,
  RoomPlan,
  Severity,
} from "@/lib/types";
import { computeCurseScore, computeVerdict } from "./score";

/** Tie-break order when two monster types rank equally. */
const TYPE_PRIORITY: readonly RoomMonsterType[] = [
  "Vampire",
  "Zombie",
  "Mummy",
  "Phantom",
  "Werewolf",
];
const SEVERITY_RANK: Record<Severity, number> = {
  Haunting: 0,
  Curse: 1,
  Killer: 2,
};
const MAX_ROOMS = 4;

interface Indexed {
  finding: Finding;
  originalIndex: number;
}

/** Severity descending, then input order ascending (no reliance on sort stability). */
function bySeverity(a: Indexed, b: Indexed): number {
  return (
    SEVERITY_RANK[b.finding.severity] - SEVERITY_RANK[a.finding.severity] ||
    a.originalIndex - b.originalIndex
  );
}

export function generateLevel(analysis: AnalysisResult): LevelDescription {
  const indexed: Indexed[] = analysis.findings.map((finding, originalIndex) => ({
    finding,
    originalIndex,
  }));
  const real = indexed
    .filter((x) => x.finding.monsterType !== "easter-egg")
    .sort(bySeverity);
  const eggs = indexed
    .filter((x) => x.finding.monsterType === "easter-egg")
    .sort(bySeverity);

  const allFindings = [...real, ...eggs].map((x) => x.finding);
  const curseScore = computeCurseScore(analysis.findings);
  const verdict = computeVerdict(analysis.findings, curseScore);

  const path: LevelPath = real.some(
    (x) => x.finding.severity === "Curse" || x.finding.severity === "Killer",
  )
    ? "haunted-house"
    : "sunrise";

  const base = {
    documentTitle: analysis.documentTitle,
    documentType: analysis.documentType,
    otherPartyName: analysis.otherPartyName,
    path,
    curseScore,
    verdict,
    allFindings,
  };

  if (path === "sunrise") {
    return {
      ...base,
      rooms: [],
      hallwayFindings: allFindings,
      estimatedDurationSec: 90,
    };
  }

  // `real` is already sorted, so each group's first element is its boss.
  const groups = new Map<RoomMonsterType, Indexed[]>();
  for (const x of real) {
    const type = x.finding.monsterType as RoomMonsterType;
    const group = groups.get(type);
    if (group) group.push(x);
    else groups.set(type, [x]);
  }

  const ranked = [...groups.entries()].sort(([typeA, a], [typeB, b]) => {
    return (
      SEVERITY_RANK[b[0].finding.severity] -
        SEVERITY_RANK[a[0].finding.severity] ||
      b.length - a.length ||
      TYPE_PRIORITY.indexOf(typeA) - TYPE_PRIORITY.indexOf(typeB)
    );
  });

  const roomGroups = ranked.slice(0, MAX_ROOMS);
  const demoted = ranked.slice(MAX_ROOMS);

  const rooms: RoomPlan[] = roomGroups.map(([monsterType, group]) => ({
    monsterType,
    bossFinding: group[0].finding,
    wallFindings: group.slice(1).map((x) => x.finding),
  }));

  const hallwayFindings = [
    ...demoted.flatMap(([, group]) => group).sort(bySeverity),
    ...eggs,
  ].map((x) => x.finding);

  return {
    ...base,
    rooms,
    hallwayFindings,
    estimatedDurationSec: 15 + 15 + rooms.length * 30 + 15,
  };
}
