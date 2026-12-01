# Requirements Document

## Introduction

The Level Generator turns an `AnalysisResult` (the output of the contract-analysis pipeline) into a `LevelDescription`. The `LevelDescription` is the only data structure that the 3D game (`src/game/`) and The Reckoning (`src/reckoning/`) read. The generator is a set of pure, deterministic functions that make zero AI calls. It decides the path (haunted house or sunrise), the curse score, the verdict, which monster types become rooms (at most four), what goes on room walls and hallway walls, and the estimated play time.

The spec also covers a build script that pre-computes a `level.json` for each of the five sample contracts, so judges can play every sample with the AI service offline.

Scope in this spec:

- Shared types in `src/lib/types.ts`: `Verdict`, `LevelPath`, `RoomPlan`, `LevelDescription`.
- `src/level/score.ts`: `computeCurseScore`, `computeVerdict`.
- `src/level/generate.ts`: `generateLevel`.
- `scripts/prebuild-levels.ts` and the `prebuild-levels` npm script.
- Unit tests for the five sample levels and fast-check property tests.

Out of scope: the 3D game, The Reckoning UI, API routes, and loading `level.json` at runtime.

### Assumptions and discrepancies with existing code

1. **Type location.** `.kiro/steering/structure.md` says `LevelDescription` lives in `src/analysis/types.ts`. That file does not exist. `Finding`, `AnalysisResult`, `MonsterType`, `Severity` and `DocumentType` are defined in `src/lib/types.ts`, and its header comment says `LevelDescription` is "NOT defined here. It belongs to a later spec." This spec puts the new types in `src/lib/types.ts` so `src/game/` and `src/reckoning/` never import from `src/analysis/`. The header comment in `src/lib/types.ts` and the type-location sentence in `structure.md` must be updated to match.
2. **Easter-egg severity.** `src/samples/spectresocial/analysis.json` gives its easter-egg finding the severity `"Killer"`. Taken literally, "any Curse or Killer finding" would make the easter egg count toward the path, score and verdict. This spec instead **ignores `"easter-egg"` findings for path, score and verdict**, so the product rule "easter-egg adds 0" holds. This refines the literal wording in the request ("path is sunrise iff no finding has severity Curse or Killer"): the rule applies to non-easter-egg findings only. The property tests use the same definition.
3. **Easter egg in `allFindings` (resolved).** Easter-egg findings go last. `allFindings` lists the Real_Findings first (Killer, then Curse, then Haunting), then the Easter_Egg_Findings (also Killer, then Curse, then Haunting), with input order kept on ties in both groups. Without this rule the SpectreSocial easter egg, which has severity `"Killer"`, would sort among the real Killer findings and a joke clause would appear ahead of real threats on The Reckoning. The same two-group order applies to `hallwayFindings`.
4. **Sunny Side sample.** The design brief (section 7) says Sunny Side has "one Haunting-level note". The current `src/samples/sunny-side/analysis.json` has `findings: []`. Both give the sunrise path with 0 rooms. The unit test checks only the path and room count.
5. **Sample file names.** `structure.md` describes `level.json` as the pre-computed sample level. Each sample folder currently holds `contract.txt`, `analysis.json` and `answer-key.json`. `level.json` is new and sits beside them.
6. **Existing script helpers.** `scripts/prebuild-lib.ts` already exports `SAMPLE_SLUGS` and `writeFileAtomic`. The new script reuses them instead of duplicating them.
7. **Test discovery.** `vitest.config.ts` includes `tests/unit/**/*.test.ts` and `tests/property/**/*.test.ts`, and provides the `@` alias for `src/`. No config change is needed.
8. **Room order.** Rooms are listed in ranked order (best rank first). This is the order the game visits them.
9. **Score weights.** The request asks for a severity-weighted score but gives no numbers. The weights are fixed in `design.md`. A Haunting-only contract must stay below the "Don't sign as written" score threshold of 70.

## Glossary

- **Level_Generator**: The module `src/level/generate.ts`, exporting `generateLevel`.
- **Score_Calculator**: The module `src/level/score.ts`, exporting `computeCurseScore` and `computeVerdict`.
- **Prebuild_Levels_Script**: The script `scripts/prebuild-levels.ts`, run by `npm run prebuild-levels`.
- **Analysis_Result**: The `AnalysisResult` type from `src/lib/types.ts`: document title, document type, other party name, `findings`, `rejectionLog`.
- **Finding**: The `Finding` type from `src/lib/types.ts`: one validated clause with a quote, `monsterType`, `severity`, explanation, rewrites and curse line.
- **Level_Description**: The `LevelDescription` type in `src/lib/types.ts`. It has the fields `documentTitle`, `documentType`, `otherPartyName`, `path`, `curseScore`, `verdict`, `rooms`, `hallwayFindings`, `allFindings` and `estimatedDurationSec`.
- **Room_Plan**: The `RoomPlan` type in `src/lib/types.ts`. It has the fields `monsterType`, `bossFinding` and `wallFindings`.
- **Monster_Type**: One of `"Vampire"`, `"Zombie"`, `"Phantom"`, `"Mummy"`, `"Werewolf"`, or `"easter-egg"` (the `MonsterType` union).
- **Room_Type**: A Monster_Type other than `"easter-egg"`.
- **Severity**: One of `"Haunting"`, `"Curse"`, `"Killer"`. The order from lowest to highest is Haunting, Curse, Killer.
- **Real_Finding**: A Finding whose `monsterType` is not `"easter-egg"`.
- **Easter_Egg_Finding**: A Finding whose `monsterType` is `"easter-egg"`.
- **Verdict**: One of `"Safe to sign"`, `"Negotiate first"`, `"Don't sign as written"`.
- **Level_Path**: One of `"haunted-house"` or `"sunrise"`.
- **Curse_Score**: An integer from 0 to 100 that summarises how risky the document is.
- **Room**: One Room_Plan in `rooms`, built for one Room_Type.
- **Boss_Finding**: The Finding that appears as the ghost in a Room.
- **Wall_Findings**: The other Findings of a Room's Room_Type, written on that Room's walls.
- **Hallway_Findings**: Findings written on the hallway walls instead of in a Room.
- **Type_Rank**: The ordering of Room_Types: first by the highest Severity among the type's Real_Findings, then by the number of Real_Findings in the type (more ranks higher), then by the fixed order Vampire, Zombie, Mummy, Phantom, Werewolf (earlier ranks higher).
- **Sample_Slug**: One of `hollow-pines`, `bloodbank-fitness`, `spectresocial`, `graveyard-shift`, `sunny-side`.
- **Sample_Level_File**: The file `src/samples/{slug}/level.json` for a Sample_Slug.
- **Sample_Analysis_File**: The file `src/samples/{slug}/analysis.json` for a Sample_Slug.

## Requirements

### Requirement 1: Shared level types

**User Story:** As a developer of the game and The Reckoning, I want one shared `LevelDescription` type outside `src/analysis/`, so that both areas read the same data without importing from the analysis code.

#### Acceptance Criteria

1. THE Level_Description type SHALL be exported from `src/lib/types.ts`.
2. THE Verdict type SHALL be the union `"Safe to sign" | "Negotiate first" | "Don't sign as written"`.
3. THE Level_Path type SHALL be the union `"haunted-house" | "sunrise"`.
4. THE Room_Plan type SHALL have the fields `monsterType` (a Room_Type, excluding `"easter-egg"`), `bossFinding` (a Finding) and `wallFindings` (a list of Findings).
5. THE Level_Description type SHALL have the fields `documentTitle` (string), `documentType` (DocumentType), `otherPartyName` (string), `path` (Level_Path), `curseScore` (number), `verdict` (Verdict), `rooms` (list of Room_Plan), `hallwayFindings` (list of Findings), `allFindings` (list of Findings) and `estimatedDurationSec` (number).
6. THE `src/lib/types.ts` module SHALL contain no import from `src/analysis/`.
7. THE `src/lib/types.ts` header comment SHALL state that Level_Description is defined in that file.

### Requirement 2: Curse score

**User Story:** As a person about to sign, I want a single 0 to 100 score for how cursed the document is, so that I can judge the risk at a glance.

#### Acceptance Criteria

1. WHEN `computeCurseScore` receives a list of Findings, THE Score_Calculator SHALL return an integer from 0 to 100 inclusive.
2. WHEN the list contains no Real_Findings, THE Score_Calculator SHALL return 0.
3. THE Score_Calculator SHALL give each Real_Finding a weight by Severity, with the weight of Killer greater than the weight of Curse and the weight of Curse greater than the weight of Haunting.
4. THE Score_Calculator SHALL give each Easter_Egg_Finding a weight of 0, whatever its Severity.
5. WHEN the weighted sum exceeds 100, THE Score_Calculator SHALL return 100.
6. WHEN the list contains only Haunting Real_Findings, THE Score_Calculator SHALL return a value below 70.
7. WHEN `computeCurseScore` is called twice with the same list, THE Score_Calculator SHALL return the same value both times.
8. WHEN `computeCurseScore` is called with a list in any order, THE Score_Calculator SHALL return the same value as for the same Findings in another order.

### Requirement 3: Verdict

**User Story:** As a person about to sign, I want a one-line verdict, so that I know whether to sign, negotiate or walk away.

#### Acceptance Criteria

1. WHEN `computeVerdict` receives a list with no Real_Finding of Severity Curse or Killer, THE Score_Calculator SHALL return `"Safe to sign"`.
2. WHEN `computeVerdict` receives a list with at least one Real_Finding of Severity Killer, THE Score_Calculator SHALL return `"Don't sign as written"`.
3. WHEN `computeVerdict` receives a list with at least one Real_Finding of Severity Curse or Killer and a Curse_Score of 70 or more, THE Score_Calculator SHALL return `"Don't sign as written"`.
4. WHEN `computeVerdict` receives a list with at least one Real_Finding of Severity Curse or Killer, no Real_Finding of Severity Killer, and a Curse_Score below 70, THE Score_Calculator SHALL return `"Negotiate first"`.
5. THE Score_Calculator SHALL ignore Easter_Egg_Findings when it chooses the Verdict.
6. WHEN `computeVerdict` is called twice with the same arguments, THE Score_Calculator SHALL return the same Verdict both times.

### Requirement 4: Path selection

**User Story:** As a player, I want clean contracts to end in the sunrise and cursed contracts to become a haunted house, so that the game matches the document.

#### Acceptance Criteria

1. WHEN the Analysis_Result contains no Real_Finding of Severity Curse or Killer, THE Level_Generator SHALL set `path` to `"sunrise"`.
2. WHEN the Analysis_Result contains at least one Real_Finding of Severity Curse or Killer, THE Level_Generator SHALL set `path` to `"haunted-house"`.
3. THE Level_Generator SHALL ignore Easter_Egg_Findings when it chooses the path.
4. THE Level_Generator SHALL copy `documentTitle`, `documentType` and `otherPartyName` from the Analysis_Result into the Level_Description without change.
5. THE Level_Generator SHALL set `curseScore` to the result of `computeCurseScore` on `findings`, and `verdict` to the result of `computeVerdict` on `findings` and that `curseScore`.

### Requirement 5: Sunrise level

**User Story:** As a player with a clean contract, I want the sunrise ending with any minor notes on the hallway walls, so that the game stays short and the minor notes are still shown.

#### Acceptance Criteria

1. WHEN `path` is `"sunrise"`, THE Level_Generator SHALL set `rooms` to an empty list.
2. WHEN `path` is `"sunrise"`, THE Level_Generator SHALL set `hallwayFindings` to every Finding that has Severity Haunting or Monster_Type `"easter-egg"`, in the same order as `allFindings`.
3. WHEN `path` is `"sunrise"`, THE Level_Generator SHALL set `estimatedDurationSec` to 90.

### Requirement 6: Room selection and ranking

**User Story:** As a player, I want the worst monster types to become rooms, so that the short game shows me the clauses that matter most.

#### Acceptance Criteria

1. WHEN `path` is `"haunted-house"`, THE Level_Generator SHALL group the Real_Findings by Monster_Type.
2. WHEN `path` is `"haunted-house"`, THE Level_Generator SHALL order the Room_Types that have at least one Real_Finding by Type_Rank.
3. WHEN `path` is `"haunted-house"`, THE Level_Generator SHALL create one Room for each of the first `min(4, n)` Room_Types in Type_Rank order, where `n` is the number of Room_Types that have at least one Real_Finding.
4. THE Level_Generator SHALL list the Rooms in Type_Rank order, highest rank first.
5. THE Level_Generator SHALL create at most one Room for each Room_Type.
6. THE Level_Generator SHALL create no Room for the Monster_Type `"easter-egg"`.
7. THE Level_Generator SHALL create at most 4 Rooms.
8. WHEN two Room_Types have the same highest Severity and the same number of Real_Findings, THE Level_Generator SHALL rank the Room_Type that comes first in the order Vampire, Zombie, Mummy, Phantom, Werewolf higher.

### Requirement 7: Room contents

**User Story:** As a player, I want each room to show its worst clause as the boss ghost and its other clauses on its walls, so that every room follows the encounter design.

#### Acceptance Criteria

1. THE Level_Generator SHALL set the `monsterType` of each Room_Plan to the Room_Type of that Room.
2. THE Level_Generator SHALL set the `bossFinding` of each Room_Plan to the Real_Finding of that Room_Type with the highest Severity.
3. WHEN two or more Real_Findings of a Room_Type share the highest Severity, THE Level_Generator SHALL choose the one that comes first in `Analysis_Result.findings` as the `bossFinding`.
4. THE Level_Generator SHALL set the `wallFindings` of each Room_Plan to every other Real_Finding of that Room_Type, ordered by Severity from highest to lowest, with ties kept in their order in `Analysis_Result.findings`.
5. THE Level_Generator SHALL place each Real_Finding of a Room_Type that has a Room in exactly one of: that Room's `bossFinding`, or that Room's `wallFindings`.

### Requirement 8: Hallway findings and demotion

**User Story:** As a player, I want clauses that do not fit in a room to be written on the hallway walls, so that no clause is hidden from me.

#### Acceptance Criteria

1. WHEN `path` is `"haunted-house"`, THE Level_Generator SHALL set `hallwayFindings` to every Easter_Egg_Finding and every Real_Finding whose Room_Type has no Room.
2. THE Level_Generator SHALL order `hallwayFindings` with the Real_Findings first and the Easter_Egg_Findings after them. Within each of those two groups, THE Level_Generator SHALL order by Severity from highest to lowest, with ties kept in their order in `Analysis_Result.findings`.
3. WHEN the Analysis_Result has Real_Findings of five Room_Types, THE Level_Generator SHALL place all Real_Findings of the fifth-ranked Room_Type in `hallwayFindings`.
4. THE Level_Generator SHALL place every Finding of the Analysis_Result in exactly one of: a Room's `bossFinding`, a Room's `wallFindings`, or `hallwayFindings`.

### Requirement 9: All findings list

**User Story:** As the author of The Reckoning, I want every finding in one list with the real threats worst first and the joke clauses last, so that the curse list shows all clauses even when some were demoted and an easter egg never sits ahead of a real threat.

#### Acceptance Criteria

1. THE Level_Generator SHALL set `allFindings` to every Finding of the Analysis_Result, so that each Finding appears exactly once.
2. THE Level_Generator SHALL place every Real_Finding before every Easter_Egg_Finding in `allFindings`, and SHALL order the Real_Findings by Severity, with Killer first, then Curse, then Haunting.
3. THE Level_Generator SHALL order the Easter_Egg_Findings in `allFindings` by Severity in the same way (Killer, then Curse, then Haunting), after all Real_Findings.
4. WHEN two Findings in the same group (Real_Findings or Easter_Egg_Findings) have the same Severity, THE Level_Generator SHALL keep them in their order in `Analysis_Result.findings`.

### Requirement 10: Estimated duration

**User Story:** As a player, I want the choice screen to show an honest play time, so that I know how long the house takes.

#### Acceptance Criteria

1. WHEN `path` is `"haunted-house"`, THE Level_Generator SHALL set `estimatedDurationSec` to `15 + 15 + (rooms.length * 30) + 15`.
2. THE Level_Generator SHALL set `estimatedDurationSec` to an integer of at most 180.

### Requirement 11: Purity and determinism

**User Story:** As a developer, I want the generator to be pure and free of AI calls, so that sample levels work offline and tests are repeatable.

#### Acceptance Criteria

1. THE Level_Generator SHALL make no network request and no call to `src/analysis/llm-adapter.ts`.
2. WHEN `generateLevel` is called twice with deep-equal Analysis_Results, THE Level_Generator SHALL return deep-equal Level_Descriptions.
3. THE Level_Generator SHALL leave the input Analysis_Result and its `findings` list unchanged.
4. THE Level_Generator SHALL import types only from `src/lib/types.ts` and SHALL NOT import from `src/analysis/`, `src/game/` or `src/reckoning/`.
5. WHEN the Analysis_Result has an empty `findings` list, THE Level_Generator SHALL return a Level_Description with `path` `"sunrise"`, `curseScore` 0, `verdict` `"Safe to sign"`, no Rooms, empty `hallwayFindings`, empty `allFindings` and `estimatedDurationSec` 90.

### Requirement 12: Pre-built sample levels

**User Story:** As a judge, I want the five sample levels computed in advance, so that I can play every sample with the AI service offline.

#### Acceptance Criteria

1. WHEN `npm run prebuild-levels` runs, THE Prebuild_Levels_Script SHALL read the Sample_Analysis_File of each Sample_Slug.
2. WHEN `npm run prebuild-levels` runs, THE Prebuild_Levels_Script SHALL write the Level_Description from `generateLevel` to the Sample_Level_File of each Sample_Slug as JSON.
3. THE Prebuild_Levels_Script SHALL make no AI call and SHALL NOT read `.env.local`.
4. THE Prebuild_Levels_Script SHALL write each Sample_Level_File through a temporary file and a rename, so that a failed write leaves no partial file.
5. IF the Sample_Analysis_File of a Sample_Slug is missing or is not valid JSON, THEN THE Prebuild_Levels_Script SHALL log the Sample_Slug and the reason, leave that Sample_Slug's existing Sample_Level_File unchanged, continue with the remaining Sample_Slugs, and exit with a non-zero code.
6. WHEN the Prebuild_Levels_Script runs twice on unchanged Sample_Analysis_Files, THE Prebuild_Levels_Script SHALL produce byte-identical Sample_Level_Files.
7. THE `package.json` SHALL define the script `prebuild-levels` that runs `scripts/prebuild-levels.ts` with `tsx`.
8. THE repository SHALL contain a committed Sample_Level_File for each of the five Sample_Slugs.

### Requirement 13: Sample level expectations

**User Story:** As the project owner, I want the committed sample levels checked against the design, so that a change to the generator cannot silently break a sample.

#### Acceptance Criteria

1. THE unit test suite SHALL verify that a Sample_Level_File exists for each of the five Sample_Slugs and parses as JSON.
2. THE unit test suite SHALL verify that each Sample_Level_File parses into an object that has every field of the Level_Description type.
3. THE unit test suite SHALL verify that each Sample_Level_File deep-equals the result of `generateLevel` on its Sample_Analysis_File.
4. THE unit test suite SHALL verify that `hollow-pines` has `path` `"haunted-house"` and 3 Rooms.
5. THE unit test suite SHALL verify that `bloodbank-fitness` has `path` `"haunted-house"` and 3 Rooms.
6. THE unit test suite SHALL verify that `spectresocial` has `path` `"haunted-house"`, exactly 3 Rooms for the Room_Types Phantom, Werewolf and Mummy, one Easter_Egg_Finding in `hallwayFindings`, and that the Easter_Egg_Finding is the last entry of `allFindings`.
7. THE unit test suite SHALL verify that `graveyard-shift` has `path` `"haunted-house"` and 2 Rooms.
8. THE unit test suite SHALL verify that `sunny-side` has `path` `"sunrise"` and 0 Rooms.

### Requirement 14: Property-based verification

**User Story:** As the project owner, I want property-based tests over arbitrary findings, so that the room-ranking rule and the trust guarantees hold for any input.

#### Acceptance Criteria

1. THE property test suite SHALL generate arbitrary Analysis_Results with 0 to 25 Findings, using every Monster_Type and every Severity, and SHALL run each property on at least 100 generated inputs.
2. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that `rooms.length` is between 0 and 4 inclusive and that no Room has the Monster_Type `"easter-egg"`.
3. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that every Finding in `findings` appears in `allFindings`, and that `allFindings.length` equals `findings.length`.
4. FOR ALL generated Analysis_Results with `path` `"haunted-house"`, THE property test suite SHALL verify that every Finding appears in exactly one of: a Room's `bossFinding`, a Room's `wallFindings`, or `hallwayFindings`.
5. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that `path` is `"sunrise"` if and only if no Real_Finding has Severity Curse or Killer.
6. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that `curseScore` is an integer from 0 to 100 and that `estimatedDurationSec` is at most 180.
7. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that `allFindings` lists all Real_Findings before all Easter_Egg_Findings, that within each group the Severity order is Killer, then Curse, then Haunting, and that findings of equal Severity within a group keep their input order.
8. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that the Rooms are in Type_Rank order and that every Room_Type with a Room ranks higher than every Room_Type with Real_Findings but no Room.
9. FOR ALL generated Analysis_Results, THE property test suite SHALL verify that `generateLevel` called twice returns deep-equal results, and that the input Analysis_Result is unchanged after the call.
10. FOR ALL generated Analysis_Results with `path` `"haunted-house"`, THE property test suite SHALL verify that each Room's `bossFinding` has the highest Severity among the Real_Findings of its Room_Type.
11. FOR ALL generated Level_Descriptions, THE property test suite SHALL verify that serialising to JSON and parsing back gives a deep-equal Level_Description (round trip).
12. FOR ALL generated lists of Findings, THE property test suite SHALL verify that `computeVerdict` returns `"Safe to sign"` if and only if no Real_Finding has Severity Curse or Killer.
