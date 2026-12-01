// Shared fast-check generators for the level-generator property tests.
// Only types from src/lib/types.ts are used here; generate.ts is not imported.

import fc from "fast-check";
import {
  DOCUMENT_TYPES,
  MONSTER_TYPES,
  SEVERITIES,
  type AnalysisResult,
  type Finding,
  type MonsterType,
} from "@/lib/types";

const MAX_FINDINGS = 25;

const arbShortText = fc.string({ minLength: 1, maxLength: 20 });

const arbRewrites: fc.Arbitrary<Finding["rewrites"]> = fc.oneof(
  fc.tuple(arbShortText, arbShortText),
  fc.tuple(arbShortText, arbShortText, arbShortText),
);

function buildFinding(
  index: number,
  monsterType: MonsterType,
  severity: Finding["severity"],
): fc.Arbitrary<Finding> {
  return fc
    .record({
      startIndex: fc.nat({ max: 10_000 }),
      length: fc.integer({ min: 1, max: 500 }),
      explanation: arbShortText,
      whoItHurts: arbShortText,
      rewrites: arbRewrites,
      curseLine: arbShortText,
    })
    .map(({ startIndex, length, ...rest }) => ({
      // The index makes every quote unique within one generated list.
      quote: `quote ${index}`,
      startIndex,
      endIndex: startIndex + length,
      monsterType,
      severity,
      ...rest,
    }));
}

/** A full valid Finding. `index` is embedded in the quote so quotes are unique. */
export function arbFinding(index: number): fc.Arbitrary<Finding> {
  return fc
    .tuple(fc.constantFrom(...MONSTER_TYPES), fc.constantFrom(...SEVERITIES))
    .chain(([monsterType, severity]) =>
      buildFinding(index, monsterType, severity),
    );
}

/** 0 to 25 findings with unique quotes. */
export const arbFindings: fc.Arbitrary<Finding[]> = fc
  .integer({ min: 0, max: MAX_FINDINGS })
  .chain((n) =>
    n === 0
      ? fc.constant<Finding[]>([])
      : fc.tuple(...Array.from({ length: n }, (_, i) => arbFinding(i))),
  );

function arbAnalysisWith(
  findings: fc.Arbitrary<Finding[]>,
): fc.Arbitrary<AnalysisResult> {
  return fc.record({
    documentTitle: arbShortText,
    documentType: fc.constantFrom(...DOCUMENT_TYPES),
    otherPartyName: arbShortText,
    findings,
    rejectionLog: fc.constant([]),
  });
}

export const arbAnalysis: fc.Arbitrary<AnalysisResult> =
  arbAnalysisWith(arbFindings);

const ROOM_TYPES = MONSTER_TYPES.filter((t) => t !== "easter-egg");

/**
 * Favours all five Room_Types and mixed severities, so a fifth (demoted)
 * type shows up often. Starts with one finding of each room type, then adds
 * 0 to 15 more of any type (easter eggs included), then shuffles.
 */
const arbRichFindings: fc.Arbitrary<Finding[]> = fc
  .tuple(
    fc.integer({ min: 0, max: 15 }),
    fc.array(fc.constantFrom(...SEVERITIES), {
      minLength: ROOM_TYPES.length,
      maxLength: ROOM_TYPES.length,
    }),
  )
  .chain(([extra, baseSeverities]) =>
    fc.tuple(
      fc.constant(baseSeverities),
      fc.array(
        fc.tuple(
          fc.constantFrom<MonsterType>(...MONSTER_TYPES),
          fc.constantFrom(...SEVERITIES),
        ),
        { minLength: extra, maxLength: extra },
      ),
    ),
  )
  .chain(([baseSeverities, extras]) => {
    const specs: [MonsterType, Finding["severity"]][] = [
      ...ROOM_TYPES.map((t, i): [MonsterType, Finding["severity"]] => [
        t,
        baseSeverities[i],
      ]),
      ...extras,
    ];
    return fc
      .tuple(...specs.map(([t, s], i) => buildFinding(i, t, s)))
      .chain((list) => fc.shuffledSubarray(list, { minLength: list.length }));
  });

export const arbRichAnalysis: fc.Arbitrary<AnalysisResult> =
  arbAnalysisWith(arbRichFindings);

// TODO(task 3.1): add `arbLevelDescription` here once src/level/generate.ts exists.
// It will be `arbAnalysis.map(generateLevel)`. It is deferred on purpose so this
// file does not import a module that has not been written yet.
