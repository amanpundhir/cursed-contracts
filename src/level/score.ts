// Curse score and verdict for a document.
// Easter-egg findings are jokes: they never affect the score or the verdict.

import type { Finding, Severity, Verdict } from "@/lib/types";

/** Points each finding adds to the curse score, by severity. */
export const SEVERITY_WEIGHT: Record<Severity, number> = {
  Killer: 25,
  Curse: 10,
  Haunting: 3,
};

/** Haunting findings can add at most this many points in total. */
export const HAUNTING_CONTRIBUTION_CAP = 20;

/** A curse score at or above this means "Don't sign as written". */
export const DONT_SIGN_SCORE_THRESHOLD = 70;

function realFindings(findings: Finding[]): Finding[] {
  return findings.filter((f) => f.monsterType !== "easter-egg");
}

/** Integer 0..100. Does not depend on the order of `findings`. */
export function computeCurseScore(findings: Finding[]): number {
  let killerAndCurse = 0;
  let haunting = 0;
  for (const f of realFindings(findings)) {
    if (f.severity === "Haunting") {
      haunting += SEVERITY_WEIGHT.Haunting;
    } else {
      killerAndCurse += SEVERITY_WEIGHT[f.severity];
    }
  }
  const total =
    killerAndCurse + Math.min(haunting, HAUNTING_CONTRIBUTION_CAP);
  return Math.min(100, total);
}

export function computeVerdict(
  findings: Finding[],
  curseScore: number,
): Verdict {
  const real = realFindings(findings);
  const hasSerious = real.some(
    (f) => f.severity === "Curse" || f.severity === "Killer",
  );
  if (!hasSerious) return "Safe to sign";
  const hasKiller = real.some((f) => f.severity === "Killer");
  if (hasKiller || curseScore >= DONT_SIGN_SCORE_THRESHOLD) {
    return "Don't sign as written";
  }
  return "Negotiate first";
}
