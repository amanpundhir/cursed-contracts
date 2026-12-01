# Design Document

## Overview

The Level Generator is a small, pure TypeScript module that converts an `AnalysisResult` into a `LevelDescription`. It adds no dependency, makes no AI call, and has no side effects. A separate build script runs it over the five sample `analysis.json` files and writes a `level.json` next to each.

```mermaid
flowchart LR
  A[AnalysisResult<br/>src/lib/types.ts] --> G[generateLevel<br/>src/level/generate.ts]
  S[computeCurseScore / computeVerdict<br/>src/level/score.ts] --> G
  G --> L[LevelDescription<br/>src/lib/types.ts]
  L --> Game[src/game/]
  L --> Rec[src/reckoning/]
  P[scripts/prebuild-levels.ts] -->|reads analysis.json, writes level.json| G
```

Design decisions:

- **Types live in `src/lib/types.ts`.** `src/game/` and `src/reckoning/` import `LevelDescription` from there and never touch `src/analysis/`. This is the one-connection rule. (The `structure.md` steering file names `src/analysis/types.ts`, which does not exist. That sentence is updated as part of this work.)
- **Easter-egg findings are invisible to path, score and verdict.** The SpectreSocial sample stores its easter egg with severity `"Killer"`. Counting it would be wrong, so every rule that looks at severity first filters to Real_Findings (`monsterType !== "easter-egg"`).
- **Finding objects are passed through by reference, never cloned or edited.** This keeps identity checks in tests simple and keeps the generator free of mutation.
- **Sorting is done with an explicit index tie-break** (`originalIndex`) instead of relying on sort stability, so the result is the same in any JavaScript engine.
- **The prebuild script reuses `SAMPLE_SLUGS` and `writeFileAtomic`** from `scripts/prebuild-lib.ts`.

## Architecture

| File | Role |
|---|---|
| `src/lib/types.ts` | Adds `Verdict`, `LevelPath`, `RoomPlan`, `LevelDescription`. Header comment updated. |
| `src/level/score.ts` | `computeCurseScore`, `computeVerdict`, exported weight and threshold constants. |
| `src/level/generate.ts` | `generateLevel`, plus small internal helpers for ranking and sorting. |
| `scripts/prebuild-levels.ts` | CLI entry. Reads `analysis.json`, calls `generateLevel`, writes `level.json`. |
| `scripts/prebuild-levels-lib.ts` | Pure, injectable helper `buildLevels(slugs, deps)` so the script logic is unit-testable without touching the real samples. |
| `package.json` | New script `"prebuild-levels": "tsx scripts/prebuild-levels.ts"`. |
| `src/samples/{slug}/level.json` | Five generated, committed files. |
| `tests/unit/level/score.test.ts` | Examples for score and verdict. |
| `tests/unit/level/generate.test.ts` | Examples for path, rooms, hallway, duration, empty input. |
| `tests/unit/level/sample-levels.test.ts` | The five sample expectations (Requirement 13). |
| `tests/unit/scripts/prebuild-levels.test.ts` | Script helper behaviour (missing file, bad JSON, idempotence). |
| `tests/property/level-generator.test.ts` | fast-check properties (Requirement 14). |

`src/level/` imports only types and the `SEVERITIES` / `MONSTER_TYPES` constants from `@/lib/types`. It has no import from `src/analysis/`, `src/game/` or `src/reckoning/`.

## Components and Interfaces

### Types (`src/lib/types.ts`)

```ts
export type Verdict = "Safe to sign" | "Negotiate first" | "Don't sign as written";
export type LevelPath = "haunted-house" | "sunrise";

/** A monster type that can have a room (everything except "easter-egg"). */
export type RoomMonsterType = Exclude<MonsterType, "easter-egg">;

export interface RoomPlan {
  monsterType: RoomMonsterType;
  bossFinding: Finding;
  wallFindings: Finding[];
}

export interface LevelDescription {
  documentTitle: string;
  documentType: DocumentType;
  otherPartyName: string;
  path: LevelPath;
  curseScore: number;           // integer 0..100
  verdict: Verdict;
  rooms: RoomPlan[];            // 0..4, best rank first
  hallwayFindings: Finding[];
  allFindings: Finding[];       // Real findings first (Killer, Curse, Haunting), then easter eggs (Killer, Curse, Haunting)
  estimatedDurationSec: number; // integer, <= 180
}
```

`RoomMonsterType` is a small helper alias so the "no easter-egg room" rule is enforced by the compiler. The `MONSTER_TYPES` tuple is unchanged.

### Score module (`src/level/score.ts`)

```ts
export const SEVERITY_WEIGHT: Record<Severity, number> = { Killer: 25, Curse: 10, Haunting: 3 };
export const HAUNTING_CONTRIBUTION_CAP = 20;
export const DONT_SIGN_SCORE_THRESHOLD = 70;

export function computeCurseScore(findings: Finding[]): number;
export function computeVerdict(findings: Finding[], curseScore: number): Verdict;
```

`computeCurseScore`:

1. Keep Real_Findings only.
2. `killer = 25 * count(Killer)`, `curse = 10 * count(Curse)`, `haunting = min(3 * count(Haunting), 20)`.
3. Return `Math.min(100, killer + curse + haunting)`.

The sum is an integer by construction. The Haunting cap guarantees that a Haunting-only document scores at most 20, below the 70 threshold (Requirement 2.6). The result does not depend on input order (Requirement 2.8).

`computeVerdict`:

1. Keep Real_Findings only.
2. If none has severity Curse or Killer, return `"Safe to sign"`.
3. If any has severity Killer, or `curseScore >= 70`, return `"Don't sign as written"`.
4. Otherwise return `"Negotiate first"`.

The "Safe to sign" check runs first, so a Haunting-only document is always safe even if a caller passes a large `curseScore`.

### Generator (`src/level/generate.ts`)

```ts
export function generateLevel(analysis: AnalysisResult): LevelDescription;
```

Fixed constants:

```ts
const TYPE_PRIORITY: readonly RoomMonsterType[] = ["Vampire", "Zombie", "Mummy", "Phantom", "Werewolf"];
const SEVERITY_RANK: Record<Severity, number> = { Haunting: 0, Curse: 1, Killer: 2 };
const MAX_ROOMS = 4;
```

Algorithm:

1. `indexed = analysis.findings.map((finding, originalIndex) => ({ finding, originalIndex }))`.
2. `bySeverity(a, b)` compares severity rank descending, then `originalIndex` ascending. Split `indexed` into two groups and sort each with `bySeverity`: `real = indexed.filter(x => x.finding.monsterType !== "easter-egg").sort(bySeverity)` and `eggs = indexed.filter(x => x.finding.monsterType === "easter-egg").sort(bySeverity)`.
3. `allFindings = [...real, ...eggs].map(x => x.finding)`. Real findings always come first, so a joke clause never sits ahead of a real threat.
4. `real` (from step 2) is already in `bySeverity` order and holds only Real_Findings.
5. `curseScore = computeCurseScore(analysis.findings)`; `verdict = computeVerdict(analysis.findings, curseScore)`.
6. `path = real.some(x => severity is Curse or Killer) ? "haunted-house" : "sunrise"`.
7. If `path === "sunrise"`: `rooms = []`, `hallwayFindings = allFindings` (every finding is Haunting or easter-egg here, by the path rule, and the order is the same real-first, eggs-last order), `estimatedDurationSec = 90`.
8. Otherwise:
   1. Group `real` by `monsterType` into a `Map`. Because `real` is already in `bySeverity` order, each group's first element is its boss, and the rest are its walls, already in the required order.
   2. For each group compute `topSeverity` (severity of the first element) and `count`.
   3. Rank groups with the comparator: `topSeverity` descending, then `count` descending, then index in `TYPE_PRIORITY` ascending.
   4. `ranked = groups.sort(typeRank)`; `roomGroups = ranked.slice(0, 4)`; `demoted = ranked.slice(4)`.
   5. `rooms = roomGroups.map(g => ({ monsterType, bossFinding: g[0].finding, wallFindings: g.slice(1).map(x => x.finding) }))`.
   6. `hallwayFindings` = the demoted groups' findings sorted with `bySeverity`, followed by `eggs` (already sorted with `bySeverity`). Real demoted findings come first, easter eggs last, matching `allFindings`.
   7. `estimatedDurationSec = 15 + 15 + rooms.length * 30 + 15`.
9. Return the object with `documentTitle`, `documentType`, `otherPartyName` copied from the input.

The boss rule (highest severity, first in `analysis.findings` on ties) falls out of the `bySeverity` ordering. The maximum duration is `45 + 4 * 30 = 165`, within the 180 cap.

Complexity is O(n log n) for n at most 25 findings, so performance is not a concern.

### Prebuild script (`scripts/prebuild-levels.ts` and `scripts/prebuild-levels-lib.ts`)

```ts
export interface LevelRunDeps {
  root: string;
  log: (line: string) => void;
  readFile: (p: string) => Promise<string>;               // defaults to fs.readFile
  writeFileAtomic: (p: string, c: string) => Promise<void>; // from prebuild-lib
}
export interface LevelRunSummary { succeeded: SampleSlug[]; failed: { slug: SampleSlug; error: string }[]; }
export async function buildLevels(slugs: readonly SampleSlug[], deps: LevelRunDeps): Promise<LevelRunSummary>;
```

For each slug, in order: read `src/samples/{slug}/analysis.json`, `JSON.parse`, run a minimal shape check (an object with string `documentTitle`, string `otherPartyName`, and array `findings`), call `generateLevel`, then write `JSON.stringify(level, null, 2) + "\n"` through `writeFileAtomic`. A failure for one slug is logged and recorded, and the loop continues. The entry script sets `process.exitCode = 1` if any slug failed. The script does not import `llm-adapter`, `analyze`, or load `.env.local`.

Output is deterministic because `generateLevel` is deterministic and the JSON formatting is fixed, so repeat runs give byte-identical files (Requirement 12.6).

## Data Models

`LevelDescription` and `RoomPlan` are defined above. `level.json` is the JSON form of `LevelDescription`. Every `Finding` in it is a full copy of the finding from `analysis.json` (quote, indices, type, severity, explanation, whoItHurts, rewrites, curseLine). `Finding` contains only strings, numbers and arrays, so it survives JSON round trips.

Expected sample results, checked against the current `analysis.json` files:

| Sample | Real types present | Rooms (rank order) | Notes |
|---|---|---|---|
| hollow-pines | Vampire, Zombie, Werewolf | 3 | Vampire has the most Killers. |
| bloodbank-fitness | Mummy, Vampire, Zombie | 3 | Mummy and Vampire both top at Killer. Vampire has more findings, so Vampire ranks first. |
| spectresocial | Phantom, Werewolf, Mummy | 3 | Easter egg (severity Killer) goes to `hallwayFindings` and is ignored for the path. Phantom (Killer) ranks first. |
| graveyard-shift | Vampire, Mummy | 2 | Both top at Killer. Mummy has 3 findings against 2, so Mummy ranks first. |
| sunny-side | none | 0 | `findings: []`, path `sunrise`, duration 90. |

## Correctness Properties

*A property is a statement that must hold for every valid input. Each property below is checked by a fast-check test with at least 100 runs.*

### Property 1: Room count and room types

*For any* Analysis_Result, `rooms.length` is between 0 and 4, no room has `monsterType` `"easter-egg"`, and no two rooms share a `monsterType`.

**Validates: Requirements 6.5, 6.6, 6.7**

### Property 2: Every finding is in `allFindings`

*For any* Analysis_Result, `allFindings` holds each input finding exactly once (compared by reference).

**Validates: Requirements 9.1, 14.3**

### Property 3: Exactly-one placement

*For any* Analysis_Result with `path` `"haunted-house"`, each finding appears in exactly one of: a room's `bossFinding`, a room's `wallFindings`, or `hallwayFindings`.

**Validates: Requirements 7.5, 8.4**

### Property 4: Path rule

*For any* Analysis_Result, `path === "sunrise"` if and only if no Real_Finding has severity Curse or Killer. In the sunrise case, `rooms` is empty and `estimatedDurationSec` is 90.

**Validates: Requirements 4.1, 4.2, 4.3, 5.1, 5.3**

### Property 5: Score and duration bounds

*For any* Analysis_Result, `curseScore` is an integer between 0 and 100 and `estimatedDurationSec` is an integer at most 180. For a haunted-house level it equals `30 + 30 * rooms.length + 15`.

**Validates: Requirements 2.1, 10.1, 10.2**

### Property 6: Sorted all-findings list

*For any* Analysis_Result, every Real_Finding comes before every Easter_Egg_Finding in `allFindings`. Within the real group and within the easter-egg group, severities never increase from left to right (Killer, then Curse, then Haunting), and findings of equal severity within a group keep their input order. The same real-first, eggs-last order holds for `hallwayFindings`.

**Validates: Requirements 9.2, 9.3, 9.4, 8.2**

### Property 7: Ranking order

*For any* Analysis_Result with `path` `"haunted-house"`, rooms are in non-increasing Type_Rank order, and every type that has a room ranks strictly higher than every Room_Type with Real_Findings but no room. The test computes the expected ranking with an independent, simple reference implementation (model-based check) built from sorted tuples `[−severityRank, −count, priorityIndex]`.

**Validates: Requirements 6.2, 6.3, 6.4, 6.8, 8.3**

### Property 8: Boss selection

*For any* room, `bossFinding` has the highest severity among the Real_Findings of that room's type, and when several share it, the one with the lowest input index. Wall findings are the type's remaining findings.

**Validates: Requirements 7.2, 7.3, 7.4**

### Property 9: Score order independence and easter-egg neutrality

*For any* list of findings, `computeCurseScore` gives the same value for any permutation, and adding or removing Easter_Egg_Findings does not change it, the verdict, or the path.

**Validates: Requirements 2.4, 2.8, 3.5, 4.3**

### Property 10: Verdict rule

*For any* list of findings, `computeVerdict(findings, computeCurseScore(findings))` is `"Safe to sign"` if and only if no Real_Finding has severity Curse or Killer, is `"Don't sign as written"` whenever a Real_Finding has severity Killer, and is otherwise `"Negotiate first"` or `"Don't sign as written"` according to the threshold of 70.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 14.12**

### Property 11: Determinism and purity

*For any* Analysis_Result, two calls return deep-equal results, and the input (deep-cloned before the call) is deep-equal to the input after the call.

**Validates: Requirements 11.2, 11.3**

### Property 12: JSON round trip

*For any* generated Level_Description, `JSON.parse(JSON.stringify(level))` is deep-equal to `level`.

**Validates: Requirements 14.11**

### Test input generator

An `arbFinding(i)` arbitrary builds a complete `Finding`: `monsterType` from all six values, `severity` from all three, a unique `quote` containing the index `i`, `startIndex`/`endIndex` numbers, short strings for the text fields, and `rewrites` with 2 or 3 strings. `arbAnalysis` builds 0 to 25 findings with unique quotes and a random `documentType`. Unique quotes let the tests tell findings apart even when two have identical severity and type. A second arbitrary weights toward all five types and mixed severities, so the demotion case (a fifth type) is hit often rather than rarely.

## Error Handling

- **Generator.** `generateLevel` assumes a well-typed `AnalysisResult` (the Validator has already enforced the fixed type and severity lists). It has no failure path and does not throw for an empty `findings` list.
- **Unknown values at runtime.** TypeScript prevents invalid types at compile time. The generator does not add runtime checks for them, because `validate.ts` is the trust boundary.
- **Prebuild script.** Missing file, unreadable file, invalid JSON and a failed shape check are caught per slug. The slug name and a short reason are logged (never the file contents), the slug's existing `level.json` is left untouched, the other slugs still run, and the exit code is 1.
- **Atomic writes.** `writeFileAtomic` writes a temp file and renames it, so an interrupted run never leaves a half-written `level.json`.

## Testing Strategy

- **Unit tests (Vitest)** cover specific examples: score values for known inputs, each verdict branch (including the threshold of exactly 70), the empty-input level, a five-type document that demotes the fifth type, tie-breaks (equal severity, equal count, priority order), and the SpectreSocial easter egg.
- **Sample level tests** read the five `level.json` files and check Requirement 13, including deep equality with `generateLevel(analysis.json)`. This also catches a stale `level.json` after a generator change.
- **Script tests** call `buildLevels` with injected `readFile` and `writeFileAtomic` fakes: success writes the expected text, a missing file and bad JSON are logged and skipped while later slugs still run, and two runs give identical output.
- **Property tests (fast-check)** implement Properties 1 to 12 in `tests/property/level-generator.test.ts`.
- **Import boundary check.** A unit test reads `src/level/*.ts` as text and asserts there is no import path containing `analysis/`, `game/` or `reckoning/`, and no reference to `llm-adapter`.
- **No Playwright screenshot is needed**, because this spec has no visual output.
- All tests run with `npx vitest run`.
