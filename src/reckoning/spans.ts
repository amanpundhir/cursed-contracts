// Span_Splitter (design §10, Requirements 15 and 16).
// Pure functions that cut the contract text into Segments, each with a fixed
// set of covering Findings. No React, no browser APIs, never mutates input.
// Imports only from @/lib/types and @/lib/monsters (one-connection rule).

import type { Finding } from "@/lib/types";
import { SEVERITIES } from "@/lib/types";
import { MONSTERS } from "@/lib/monsters";

export interface Segment {
  start: number;
  end: number;
  text: string;
  /** Indexes into allFindings of every Placed_Finding covering this Segment, ascending. */
  findingIndexes: number[];
}

/** Reads a span field as unknown so bad data (NaN, strings, missing) never throws. */
function readIndex(f: unknown, key: "startIndex" | "endIndex"): unknown {
  if (typeof f !== "object" || f === null) return undefined;
  return (f as Record<string, unknown>)[key];
}

/**
 * True when the Finding's span is a non-empty integer range inside the text:
 * Number.isInteger(start) && Number.isInteger(end) && 0 <= start < end <= textLength.
 */
export function isPlaced(
  f: Pick<Finding, "startIndex" | "endIndex">,
  textLength: number,
): boolean {
  const start = readIndex(f, "startIndex");
  const end = readIndex(f, "endIndex");
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    0 <= (start as number) &&
    (start as number) < (end as number) &&
    (end as number) <= textLength
  );
}

function sameIndexes(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
  return true;
}

/**
 * Splits `text` at every start and end of every Placed_Finding, lists the
 * covering Finding_Indexes for each piece, and merges equal neighbours.
 * Unplaced_Findings are ignored. Returns [] for empty text.
 */
export function splitSpans(text: string, findings: readonly Finding[]): Segment[] {
  if (typeof text !== "string" || text.length === 0) return [];
  const length = text.length;

  // 2. Placed findings only.
  const placed: { i: number; start: number; end: number }[] = [];
  const list: readonly unknown[] = Array.isArray(findings) ? findings : [];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (isPlaced(f as Pick<Finding, "startIndex" | "endIndex">, length)) {
      placed.push({
        i,
        start: readIndex(f, "startIndex") as number,
        end: readIndex(f, "endIndex") as number,
      });
    }
  }

  // 3. Sorted, de-duplicated cuts.
  const cutSet = new Set<number>([0, length]);
  for (const p of placed) {
    cutSet.add(p.start);
    cutSet.add(p.end);
  }
  const cuts = [...cutSet].sort((a, b) => a - b);

  // 4–6. Covering sets per neighbouring pair, merging equal neighbours.
  const segments: Segment[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k];
    const b = cuts[k + 1];
    if (!(a < b)) continue;
    // `placed` is built in ascending i, so this list is already ascending.
    const findingIndexes = placed
      .filter((p) => p.start <= a && b <= p.end)
      .map((p) => p.i);
    const last = segments[segments.length - 1];
    if (last !== undefined && sameIndexes(last.findingIndexes, findingIndexes)) {
      last.end = b;
    } else {
      segments.push({ start: a, end: b, text: "", findingIndexes });
    }
  }
  for (const s of segments) s.text = text.slice(s.start, s.end);
  return segments;
}

function severityRank(f: unknown): number {
  if (typeof f !== "object" || f === null) return -1;
  const severity = (f as Record<string, unknown>).severity;
  return (SEVERITIES as readonly unknown[]).indexOf(severity);
}

/**
 * The covering index with the highest Severity (Killer > Curse > Haunting).
 * Ties go to the lowest index. Returns -1 when `indexes` is empty.
 */
export function dominantIndex(
  indexes: readonly number[],
  findings: readonly Finding[],
): number {
  let best = -1;
  let bestRank = -Infinity;
  for (const i of indexes) {
    const rank = severityRank(findings[i]);
    if (rank > bestRank || (rank === bestRank && i < best)) {
      best = i;
      bestRank = rank;
    }
  }
  return best;
}

/** Maps each Finding_Index to the position of the first Segment it covers. */
export function firstSegmentByFinding(
  segments: readonly Segment[],
): Map<number, number> {
  const first = new Map<number, number>();
  segments.forEach((segment, position) => {
    for (const i of segment.findingIndexes) {
      if (!first.has(i)) first.set(i, position);
    }
  });
  return first;
}

/**
 * Accessible name for a highlighted Segment, e.g.
 * "Vampire Killer and Werewolf Curse, ghost still perched: Landlord may also deduct…".
 * The text part is the first 80 characters of the Segment text.
 */
export function segmentLabel(
  segment: Segment,
  findings: readonly Finding[],
  perched: boolean,
): string {
  const parts: string[] = [];
  for (const i of segment.findingIndexes) {
    const f = findings[i];
    if (f === undefined) continue;
    const name = MONSTERS[f.monsterType]?.name ?? String(f.monsterType);
    parts.push(`${name} ${String(f.severity)}`);
  }
  const perchedPart = perched ? ", ghost still perched" : "";
  return `${parts.join(" and ")}${perchedPart}: ${segment.text.slice(0, 80)}`;
}
