# Implementation Plan: level-generator

## Overview

Build the Level Generator in small steps: shared types, then score and verdict, then the generator, then the sample prebuild script and the five committed `level.json` files. Each unit of code is followed by its tests. After every working step, run `npx vitest run`, then stop and commit with the suggested conventional-commit message. No new libraries are needed, and nothing in this spec makes an AI call.

## Tasks

- [x] 1. Shared level types
  - [x] 1.1 Add the shared level types
    - In `src/lib/types.ts`, add `Verdict`, `LevelPath`, `RoomMonsterType` (`Exclude<MonsterType, "easter-egg">`), `RoomPlan` and `LevelDescription` exactly as in the design
    - Update the header comment of `src/lib/types.ts` to say `LevelDescription` is defined in this file, and keep the rule that the file never imports from `src/analysis/`
    - Update the sentence in `.kiro/steering/structure.md` that names `src/analysis/types.ts` as the home of `LevelDescription`, so it names `src/lib/types.ts`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(types): add LevelDescription, RoomPlan, Verdict and LevelPath`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [x] 1.2 Write `tests/unit/level/types.test.ts`
    - Build one valid `LevelDescription` literal (with one `RoomPlan`) and check it with `satisfies LevelDescription`
    - Add a type-level check that `RoomPlan["monsterType"]` does not accept `"easter-egg"` (use `// @ts-expect-error`)
    - Read `src/lib/types.ts` as text and assert it contains no import path with `analysis/`
    - Runnable check: `npx vitest run tests/unit/level/types.test.ts`
    - _Requirements: 1.4, 1.5, 1.6_

- [x] 2. Curse score and verdict
  - [x] 2.1 Implement `src/level/score.ts`
    - Export `SEVERITY_WEIGHT` (`Killer: 25, Curse: 10, Haunting: 3`), `HAUNTING_CONTRIBUTION_CAP` (20) and `DONT_SIGN_SCORE_THRESHOLD` (70)
    - Implement `computeCurseScore(findings)`: filter out `"easter-egg"`, sum Killer and Curse weights, add Haunting weight capped at 20, return `Math.min(100, sum)`
    - Implement `computeVerdict(findings, curseScore)`: ignore easter eggs; `"Safe to sign"` if no Curse or Killer; `"Don't sign as written"` if any Killer or `curseScore >= 70`; otherwise `"Negotiate first"`
    - Import only from `@/lib/types`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(level): add curse score and verdict calculation`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [x] 2.2 Write `tests/unit/level/score.test.ts`
    - Score examples: empty list is 0; one Haunting is 3; one Curse is 10; one Killer is 25; five Killers clamp to 100; 10 Haunting is 20 (cap); an easter egg with severity Killer adds 0
    - Verdict examples: Haunting only gives `"Safe to sign"`; one Curse gives `"Negotiate first"`; one Killer gives `"Don't sign as written"`; seven Curses (score exactly 70) gives `"Don't sign as written"`; six Curses (score 60) gives `"Negotiate first"`; an easter-egg Killer alone gives `"Safe to sign"`
    - Runnable check: `npx vitest run tests/unit/level/score.test.ts`
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5_
  - [x] 2.3 Create the shared fast-check generators in `tests/property/arbitraries/level.ts`
    - `arbFinding(index)`: a full valid `Finding` with `monsterType` from all six values, `severity` from all three, a unique `quote` containing `index`, number indices, short text fields, and 2 or 3 `rewrites`
    - `arbFindings`: 0 to 25 findings with unique quotes
    - `arbAnalysis`: an `AnalysisResult` with a random `documentType`, short strings for title and party, `findings` from `arbFindings`, and an empty `rejectionLog`
    - `arbRichAnalysis`: a variant that favours all five Room_Types and mixed severities, so a fifth (demoted) type appears often
    - `arbLevelDescription`: `generateLevel` applied to `arbAnalysis`, added once task 3.1 exists
    - Runnable check: `npx tsc --noEmit` exits 0
    - _Requirements: 14.1_
  - [x] 2.4 Write property tests for score and verdict in `tests/property/level-score.test.ts`
    - **Property 9: Score order independence and easter-egg neutrality** (score part: permutation gives the same score; adding or removing easter-egg findings does not change score or verdict)
    - **Validates: Requirements 2.4, 2.8, 3.5**
    - **Property 10: Verdict rule**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 14.12**
    - Also assert for every input that the score is an integer from 0 to 100 (Requirement 2.1) and that Haunting-only lists score below 70 (Requirement 2.6)
    - Use `{ numRuns: 100 }` at least
    - Runnable check: `npx vitest run tests/property/level-score.test.ts`

- [ ] 3. Level generator
  - [ ] 3.1 Implement `src/level/generate.ts`
    - Implement `generateLevel(analysis)` following the algorithm in the design: index the findings, split them into Real_Findings and Easter_Egg_Findings, sort each group by severity then original index, set `allFindings` to the real group followed by the easter-egg group, compute score and verdict, choose the path
    - Sunrise: `rooms = []`, `hallwayFindings = allFindings` (same real-first, easter-eggs-last order), `estimatedDurationSec = 90`
    - Haunted house: group Real_Findings by type, rank groups by top severity, then count, then `Vampire, Zombie, Mummy, Phantom, Werewolf`; first group element is the boss, the rest are walls; take the first four groups as rooms; `hallwayFindings` is the demoted real findings (sorted by severity then original index) followed by the easter eggs (sorted the same way), so real findings come first and easter eggs last; duration is `15 + 15 + rooms.length * 30 + 15`
    - Pass `Finding` objects through by reference; never mutate the input
    - Import only from `@/lib/types` and `./score`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(level): add generateLevel with room ranking`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3, 8.4, 9.1, 9.2, 9.3, 9.4, 10.1, 10.2, 11.1, 11.2, 11.3, 11.4, 11.5_
  - [ ] 3.2 Write `tests/unit/level/generate.test.ts`
    - Empty findings: sunrise, score 0, `"Safe to sign"`, no rooms, empty hallway, empty `allFindings`, duration 90
    - Haunting-only plus an easter egg: sunrise, hallway holds both, duration 90
    - One Curse in one type: haunted house, 1 room, duration 75
    - Five types present: exactly 4 rooms, the lowest-ranked type's findings are in `hallwayFindings` and still in `allFindings`, duration 165
    - Tie-breaks: equal top severity and equal count resolves by `Vampire, Zombie, Mummy, Phantom, Werewolf`; equal top severity with different counts puts the larger count first; a lower top severity never beats a higher one even with more findings
    - Boss tie: two Killers of one type, the earlier one in `analysis.findings` is the boss
    - SpectreSocial-shaped input: an easter egg with severity Killer does not create a room and does not by itself make the path `"haunted-house"`
    - Easter-egg ordering: an easter egg with severity Killer listed first in the input still comes after every real finding (including Haunting ones) in `allFindings`, and after any demoted real findings in `hallwayFindings`; two easter eggs are ordered Killer, Curse, Haunting with input order on ties
    - Input is unchanged after the call (deep-clone before, compare after)
    - Boundary check: read `src/level/*.ts` as text and assert no import path contains `analysis/`, `game/` or `reckoning/`, and no text `llm-adapter`
    - Runnable check: `npx vitest run tests/unit/level/generate.test.ts`
    - _Requirements: 4.1, 4.3, 5.1, 5.2, 5.3, 6.3, 6.7, 6.8, 7.3, 8.3, 10.1, 11.1, 11.3, 11.4, 11.5_
  - [ ] 3.3 Write property tests for structure in `tests/property/level-generator.test.ts`
    - **Property 1: Room count and room types**
    - **Validates: Requirements 6.5, 6.6, 6.7**
    - **Property 2: Every finding is in `allFindings`**
    - **Validates: Requirements 9.1, 14.3**
    - **Property 3: Exactly-one placement**
    - **Validates: Requirements 7.5, 8.4**
    - Use `arbAnalysis` and `arbRichAnalysis`, at least 100 runs each
    - Runnable check: `npx vitest run tests/property/level-generator.test.ts`
  - [ ] 3.4 Write property tests for path, score and duration in `tests/property/level-generator.test.ts`
    - **Property 4: Path rule**
    - **Validates: Requirements 4.1, 4.2, 4.3, 5.1, 5.3**
    - **Property 5: Score and duration bounds**
    - **Validates: Requirements 2.1, 10.1, 10.2**
    - Runnable check: `npx vitest run tests/property/level-generator.test.ts`
  - [ ] 3.5 Write property tests for ordering and ranking in `tests/property/level-generator.test.ts`
    - **Property 6: Sorted all-findings list** (all Real_Findings before all Easter_Egg_Findings; within each group Killer, Curse, Haunting with input order on ties; the same real-first, eggs-last order holds for `hallwayFindings`)
    - **Validates: Requirements 9.2, 9.3, 9.4, 8.2**
    - **Property 7: Ranking order** (compare against an independent reference ranking built from `[-severityRank, -count, priorityIndex]` tuples, not a copy of the production comparator)
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.8, 8.3**
    - Runnable check: `npx vitest run tests/property/level-generator.test.ts`
  - [ ] 3.6 Write property tests for boss selection, determinism and round trip in `tests/property/level-generator.test.ts`
    - **Property 8: Boss selection**
    - **Validates: Requirements 7.2, 7.3, 7.4**
    - **Property 11: Determinism and purity**
    - **Validates: Requirements 11.2, 11.3**
    - **Property 12: JSON round trip**
    - **Validates: Requirements 14.11**
    - Also assert that removing easter-egg findings from the input does not change `path`
    - Runnable check: `npx vitest run tests/property/level-generator.test.ts`

- [ ] 4. Checkpoint: generator complete
  - Run `npx vitest run` and `npx tsc --noEmit`; fix any failure before moving on
  - Commit the tests if not yet committed: `test(level): add property tests for the level generator`

- [ ] 5. Prebuild script for sample levels
  - [ ] 5.1 Implement the prebuild script
    - Create `scripts/prebuild-levels-lib.ts` exporting `buildLevels(slugs, deps)` as in the design: per slug read `analysis.json`, `JSON.parse`, run the minimal shape check, call `generateLevel`, write `JSON.stringify(level, null, 2) + "\n"` with `writeFileAtomic`
    - Catch errors per slug: log the slug and a short reason (never the file contents), record the failure, keep the existing `level.json`, continue with the next slug
    - Reuse `SAMPLE_SLUGS`, `SampleSlug` and `writeFileAtomic` from `scripts/prebuild-lib.ts`
    - Create `scripts/prebuild-levels.ts`: resolve the repo root from `__dirname` (as `prebuild-samples.ts` does), call `buildLevels(SAMPLE_SLUGS, ...)`, print a summary to stderr, set `process.exitCode = 1` if any slug failed
    - The script must not import `src/analysis/analyze` or `src/analysis/llm-adapter`, and must not load `.env.local`
    - Add `"prebuild-levels": "tsx scripts/prebuild-levels.ts"` to the `scripts` block of `package.json`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(scripts): add prebuild-levels script`
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_
  - [ ] 5.2 Write `tests/unit/scripts/prebuild-levels.test.ts`
    - With fake `readFile` and `writeFileAtomic`: a valid analysis writes the exact expected JSON text to `src/samples/{slug}/level.json`
    - Missing file and invalid JSON: the slug is reported as failed, nothing is written for it, later slugs still succeed
    - Running twice on the same input produces identical output text
    - Assert that `scripts/prebuild-levels.ts` and `scripts/prebuild-levels-lib.ts` contain no reference to `llm-adapter`, `analyze` or `.env.local`
    - Runnable check: `npx vitest run tests/unit/scripts/prebuild-levels.test.ts`
    - _Requirements: 12.2, 12.3, 12.4, 12.5, 12.6_

- [ ] 6. Sample level files
  - [ ] 6.1 Generate and verify the five sample levels
    - Run `npm run prebuild-levels` once (zero AI calls) to create `src/samples/{slug}/level.json` for all five slugs
    - Open each file and check it against the expected table in the design (3, 3, 3, 2, 0 rooms)
    - Make sure `.gitignore` does not exclude `level.json`
    - Runnable check: `git status` shows five new `level.json` files; running the script a second time leaves `git status` unchanged
    - Commit: `feat(samples): add pre-built level.json for the five sample contracts`
    - _Requirements: 12.1, 12.2, 12.6, 12.8_
  - [ ] 6.2 Write `tests/unit/level/sample-levels.test.ts`
    - For each of the five slugs: `level.json` exists, parses as JSON, and has every `LevelDescription` field with the right primitive type
    - For each slug: the parsed `level.json` deep-equals `generateLevel(analysis.json)` (catches stale files)
    - `hollow-pines`: `"haunted-house"`, 3 rooms
    - `bloodbank-fitness`: `"haunted-house"`, 3 rooms
    - `spectresocial`: `"haunted-house"`, 3 rooms whose types are exactly Phantom, Werewolf and Mummy, `hallwayFindings` contains exactly one finding with `monsterType` `"easter-egg"`, and that easter egg is the last entry of `allFindings`
    - `graveyard-shift`: `"haunted-house"`, 2 rooms
    - `sunny-side`: `"sunrise"`, 0 rooms
    - Runnable check: `npx vitest run tests/unit/level/sample-levels.test.ts`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

- [ ] 7. Final checkpoint and build log
  - Run `npx vitest run` (all tests pass), `npx tsc --noEmit` and `npm run lint`
  - Append a dated entry to `BUILD-LOG.md`: what was asked, what was done, Kiro features used (spec workflow, steering, property-based tests), anything surprising (the easter-egg severity discrepancy, the missing `src/analysis/types.ts`)
  - No Playwright screenshot is needed: this spec has no visual output
  - Commit: `docs(build-log): record level-generator spec`

## Notes

- Every task ends with a runnable check. Run it and see it pass before moving on, and never claim a step works without running it.
- After each working step, stop and commit with the suggested conventional-commit message. Do not bundle unrelated changes into one commit.
- Property tests sit right after the code they test so a failure is caught early. They are required, not optional, for this spec.
- The easter-egg finding in `src/samples/spectresocial/analysis.json` has severity `"Killer"`. The generator and the tests must ignore easter-egg findings when they decide path, score and verdict.
- `npm run prebuild-levels` makes zero AI calls and needs no `.env.local`. The generated `level.json` files must be committed.
- This spec stops after the five `level.json` files and their tests. Loading `level.json` in the game or the Reckoning belongs to later specs.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.3"] },
    { "id": 2, "tasks": ["2.2", "2.4", "3.1"] },
    { "id": 3, "tasks": ["3.2", "3.3", "3.4", "3.5", "3.6", "5.1"] },
    { "id": 4, "tasks": ["4", "5.2", "6.1"] },
    { "id": 5, "tasks": ["6.2"] },
    { "id": 6, "tasks": ["7"] }
  ]
}
```
