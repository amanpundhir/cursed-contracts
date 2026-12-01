// Finding_Matcher (Requirement 4). Pure: no React, Three.js or browser APIs.
//
// The session stores the Level as JSON in sessionStorage, so the findings the
// game sees are copies. We therefore never compare Finding objects by
// identity. A finding is identified by its Finding_Key: the triple
// (startIndex, endIndex, quote).
import type { Finding } from "@/lib/types";

/**
 * Returns the smallest index in `allFindings` whose entry has the same
 * `startIndex`, `endIndex` and `quote` as `finding`, or -1 if none does.
 */
export function findFindingIndex(
  allFindings: readonly Finding[],
  finding: Finding,
): number {
  for (let i = 0; i < allFindings.length; i++) {
    const entry = allFindings[i];
    if (
      entry.startIndex === finding.startIndex &&
      entry.endIndex === finding.endIndex &&
      entry.quote === finding.quote
    ) {
      return i;
    }
  }
  return -1;
}
