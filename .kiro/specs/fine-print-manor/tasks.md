# Implementation Plan: Fine Print Manor

## Overview

This plan builds Fine Print Manor in small, commit-sized steps. It follows the build order in the design: the pure game logic comes first and is fully tested, then the page shell and a text-only house that already plays the whole game through HTML buttons, then one complete 3D room (the Vampire room) as a vertical slice, then the hallway and camera, the other four rooms, sound, the sunrise ending, the exit, and finally the end-to-end tests and docs.

How to read each task:

- **Check** is the command that proves the task works. Run it before you commit.
- **Commit** is the suggested conventional-commit message for that task (per `workflow.md`, one commit per task).
- `_Requirements_` and **Property** lines point back to `requirements.md` and the Correctness Properties in `design.md`.
- Sub-tasks marked `*` are optional test tasks you may skip for speed. The finding-lookup properties (1, 2, 3) and the reducer validity and "never stuck" properties (5, 8) are **not** optional because they guard the session round-trip fix and the "never a trap" promise.

All TypeScript is strict mode. All game code lives under `src/game/` and imports only from `src/lib/` and `src/game/`.

## Tasks

- [x] 1. Install the 3D packages
  - Run exactly: `npm install three@~0.187.0 @react-three/fiber@^9.8.2 @react-three/drei@^10.7.9 @react-three/postprocessing@^3.2.2 postprocessing@^6.39.6` then `npm install -D @types/three@~0.187.0`
  - Do not use `--force` or `--legacy-peer-deps`. If npm reports a peer-dependency conflict, stop and report it instead of forcing it.
  - Keep `react` and `react-dom` at 19.3.0. React Three Fiber 9 only accepts React below 19.4 (design, "Known risk").
  - Add no other package. No app code in this task.
  - **Check:** `npm ls three @react-three/fiber @react-three/drei @react-three/postprocessing postprocessing @types/three` shows each package once with no `UNMET PEER` or `invalid` lines, and `three` is 0.187.x; then `npx tsc --noEmit` passes.
  - **Commit:** `build(game): add three, react-three-fiber, drei and postprocessing`
  - _Requirements: 27.1, 27.2, 27.4_

- [x] 2. Pure text helpers: opening line, exit line, rewrite number, severity glow, flicker
  - [x] 2.1 Implement the pure text and glow helpers
    - Create `src/game/logic/openingLine.ts` (`buildOpeningLine(otherPartyName, documentType)`), `src/game/logic/exitLine.ts` (`buildExitLine(followingCount)`), `src/game/logic/rewrite.ts` (`rewriteNumberToIndex(n)`), `src/game/logic/severityGlow.ts` (`severityGlow(severity)`, `isPulsing(severity)`, `KILLER_PULSE_HZ` at most 1).
    - Create `src/game/logic/flicker.ts`: `flickerSchedule({ reducedScares })` returns the on/off times of the room-light flicker. It lasts at most 1 s, has at most 3 flashes in any 1 s window, and returns an empty schedule when `reducedScares` is true.
    - Import types only from `src/lib/types.ts`. No React, no Three.js, no browser APIs.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 7.2, 7.3, 13.3, 13.4, 14.1, 17.2, 22.1, 22.5, 5.1_

  - [x] 2.2 Write unit tests for the text helpers
    - `tests/unit/game/openingLine.test.ts`: one exact sentence per document type, including "a contract" for `employment` and `other`.
    - `tests/unit/game/exitLine.test.ts`: exact strings for 0 and 1 following ghosts.
    - `tests/unit/game/rewrite.test.ts`: 1 → 0, 2 → 1, 3 → 2.
    - `tests/unit/game/severityGlow.test.ts`: Haunting < Curse < Killer, only Killer pulses, `KILLER_PULSE_HZ` ≤ 1.
    - `tests/unit/game/flicker.test.ts`: total length ≤ 1 s, ≤ 3 flashes per second, empty under reduced scares.
    - **Check:** `npx vitest run tests/unit/game`
    - _Requirements: 29.2, 7.2, 13.3, 13.4, 17.2, 5.1, 22.1, 22.5_

  - [x]* 2.3 Write property test for the "Someone" fallback
    - File: `tests/property/game/opening-line.test.ts`
    - **Property 10: An empty or whitespace other-party name becomes "Someone"**
    - **Validates: Requirements 7.3**
    - **Check:** `npx vitest run tests/property/game/opening-line.test.ts`

  - [x]* 2.4 Write property test for the plural exit line
    - File: `tests/property/game/exit-line.test.ts`
    - **Property 11: Two or more following ghosts use the plural exit line**
    - **Validates: Requirements 17.2**
    - **Check:** `npx vitest run tests/property/game/exit-line.test.ts`

  - [x]* 2.5 Write property test for the rewrite mapping
    - File: `tests/property/game/rewrite.test.ts`
    - **Property 12: Rewrite button number maps to a zero-based index**
    - **Validates: Requirements 5.1, 14.5**
    - **Check:** `npx vitest run tests/property/game/rewrite.test.ts`
  - **Commit:** `feat(game): add opening line, exit line, rewrite, glow and flicker helpers`

- [x] 3. Finding lookup that survives the session round trip
  - [x] 3.1 Implement `findFindingIndex`
    - Create `src/game/logic/findFinding.ts`: return the smallest index in `allFindings` whose `startIndex`, `endIndex` and `quote` all equal those of the given finding, else `-1`. Never compare finding objects by identity.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 4.1, 4.2, 4.3, 4.6_

  - [x] 3.2 Write property test for smallest-match lookup
    - File: `tests/property/game/find-finding-smallest.test.ts`. Use the existing generators in `tests/property/arbitraries/level.ts`, including findings that share a quote at different positions.
    - **Property 1: Finding lookup returns the smallest matching index, or -1 when absent**
    - **Validates: Requirements 4.2, 4.3**
    - **Check:** `npx vitest run tests/property/game/find-finding-smallest.test.ts`

  - [x] 3.3 Write property test for the JSON round trip
    - File: `tests/property/game/find-finding-roundtrip.test.ts`
    - **Property 2: Finding lookup survives the session JSON round trip**
    - **Validates: Requirements 4.4**
    - **Check:** `npx vitest run tests/property/game/find-finding-roundtrip.test.ts`

  - [x] 3.4 Write property test that every room boss is found
    - File: `tests/property/game/find-finding-boss.test.ts`
    - **Property 3: Every room boss is present in allFindings**
    - **Validates: Requirements 4.5, 5.1, 5.2**
    - **Check:** `npx vitest run tests/property/game/find-finding-boss.test.ts`
  - **Commit:** `feat(game): add findFindingIndex with round-trip property tests`

- [x] 4. Time budget and clause layout
  - [x] 4.1 Implement the scripted-time budget
    - Create `src/game/logic/scriptedTime.ts` with `TIME_CAP_SEC = 180`, `PART_BUDGET` (arrival 15, glide 3, rise 3, resolve 2, exit 15) and `scriptedTime(level)` = arrival + exit + rooms × (glide + rise + resolve + glide back).
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 18.1_

  - [x]* 4.2 Write property test for the 3-minute cap
    - File: `tests/property/game/scripted-time-cap.test.ts`
    - **Property 13: Scripted time never exceeds the 3-minute cap**
    - **Validates: Requirements 18.2**
    - **Check:** `npx vitest run tests/property/game/scripted-time-cap.test.ts`

  - [x]* 4.3 Write property test against the generator's estimate
    - File: `tests/property/game/scripted-time-estimate.test.ts`. Call `generateLevel` from `src/level/generate.ts` inside the test only; the game never imports it.
    - **Property 14: Scripted time never exceeds the generator's estimate**
    - **Validates: Requirements 18.3**
    - **Check:** `npx vitest run tests/property/game/scripted-time-estimate.test.ts`

  - [x] 4.4 Implement the clause line layout
    - Create `src/game/logic/layoutClause.ts`: `layoutClauseLines(quote, { maxChars, maxCharsPerLine, maxLines })` does word wrap and the 240-character truncation with a trailing "…". Add `overflowNote(k)` returning "+{k} more in Read the walls" and `WALL_QUOTE_MAX_CHARS = 240`.
    - Pure: no canvas, no DOM.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 15.1, 15.3, 15.5_

  - [x]* 4.5 Write property test for the clause layout
    - File: `tests/property/game/layout-clause.test.ts`
    - **Property 15: Clause layout respects its line and length limits**
    - **Validates: Requirements 15.1, 15.3, 15.5**
    - **Check:** `npx vitest run tests/property/game/layout-clause.test.ts`
  - **Commit:** `feat(game): add scripted-time budget and clause layout`

- [x] 5. The playthrough state machine
  - [x] 5.1 Implement the state, actions and reducer
    - Create `src/game/state/playthrough.ts` (`Beat`, `RoomStatus`, `BossChoice`, `PlaythroughState`, `initialState(level)`), `src/game/state/actions.ts` (the `GameAction` union from the design) and `src/game/state/reducer.ts` (`playthroughReducer`).
    - The reducer is pure. It returns the **same object** when an action does not apply to the current beat. It records at most one choice per room, only for real rooms, with the banish rewrite index in range. It marks a room finished only after banish or let-it-be, skipped only after skip-room, and moves to the Exit when every room is done. With zero rooms the hallway ends at the Exit. On the sunrise path, "go to computer" needs the curtains open first, coffee is optional, and "approve" only works at the computer.
    - The `tick` action advances the Play_Clock. Add a derived helper `timeCapReached(state)` (true at ≥ 180 s). Reaching the cap never ends the run on its own (Decision D3).
    - The `ended` flag makes ending idempotent.
    - Create `tests/property/arbitraries/game.ts` with `arbGameActionSequence(level)` and a helper that folds a sequence over `initialState(level)` to reach a random reachable state. Build it on `tests/property/arbitraries/level.ts`.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 6.1, 6.3, 6.5, 6.6, 6.7, 6.8, 7.4, 7.5, 14.6, 14.7, 14.8, 16.2, 16.4, 18.4, 18.5_

  - [x] 5.2 Write reducer example tests
    - File: `tests/unit/game/reducer-examples.test.ts`: zero-room haunted house goes hallway → exit; skip intro and the 15 s arrival timeout both reach the hallway; the time cap never ends the run; coffee is optional on the sunrise path; a second "end" action is a no-op.
    - **Check:** `npx vitest run tests/unit/game/reducer-examples.test.ts`
    - _Requirements: 6.7, 7.4, 7.5, 5.6, 18.4, 18.5, 19.4_

  - [x]* 5.3 Write property test for no-op actions
    - File: `tests/property/game/reducer-noop.test.ts`
    - **Property 4: Non-applicable actions leave the state object unchanged**
    - **Validates: Requirements 6.1**
    - **Check:** `npx vitest run tests/property/game/reducer-noop.test.ts`

  - [x] 5.4 Write property test for valid choice bookkeeping
    - File: `tests/property/game/reducer-choices.test.ts`. Required: this is what keeps `recordBanish` from ever receiving a bad index.
    - **Property 5: Choice bookkeeping stays valid after any action sequence**
    - **Validates: Requirements 6.3**
    - **Check:** `npx vitest run tests/property/game/reducer-choices.test.ts`

  - [x]* 5.5 Write property test for room status causes
    - File: `tests/property/game/reducer-room-status.test.ts`
    - **Property 6: Room status reflects its cause**
    - **Validates: Requirements 6.5, 14.6, 14.7, 16.2**
    - **Check:** `npx vitest run tests/property/game/reducer-room-status.test.ts`

  - [x]* 5.6 Write property test for reaching the Exit
    - File: `tests/property/game/reducer-exit.test.ts`
    - **Property 7: All rooms resolved implies the run has reached the Exit**
    - **Validates: Requirements 6.6, 14.8**
    - **Check:** `npx vitest run tests/property/game/reducer-exit.test.ts`

  - [x] 5.7 Write property test that the player can never get stuck
    - File: `tests/property/game/reducer-never-stuck.test.ts`. Required: this guards "the game must never feel like a trap".
    - **Property 8: The player can never get stuck**
    - **Validates: Requirements 6.4**
    - **Check:** `npx vitest run tests/property/game/reducer-never-stuck.test.ts`

  - [x]* 5.8 Write property test for sunrise ordering
    - File: `tests/property/game/reducer-sunrise.test.ts`
    - **Property 9: Sunrise ordering is enforced**
    - **Validates: Requirements 6.8, 19.6, 19.7**
    - **Check:** `npx vitest run tests/property/game/reducer-sunrise.test.ts`
  - **Commit:** `feat(game): add playthrough state machine with property tests`

- [x] 6. Page shell, client wrapper, Scene shell, HUD and the text-only house
  - Before writing any Next.js code, read the relevant guides in `node_modules/next/dist/docs/` on `next/dynamic` with `ssr: false` and on Cache Components / `<Activity>` (`AGENTS.md`).
  - Design refinement: `GameClient` loads `src/game/GameRoot.tsx` with `next/dynamic({ ssr: false })`. `GameRoot` holds the HUD and reducer (no Three.js) and lazy-loads `src/game/Scene.tsx` itself. This way, if only the 3D chunk fails to download, the HUD is already there to run the text-only house (Requirement 25.4).
  - [x] 6.1 Implement the WebGL probe
    - Create `src/game/webgl/probe.ts`: `hasWebGL(createCanvas?)` tries `webgl2` then `webgl` on a throwaway canvas. The canvas factory is injectable for tests.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 25.1_

  - [x]* 6.2 Write unit test for the WebGL probe
    - File: `tests/unit/game/webgl-probe.test.ts`: returns false when the factory gives no context, true when it gives one.
    - **Check:** `npx vitest run tests/unit/game/webgl-probe.test.ts`
    - _Requirements: 25.1_

  - [x] 6.3 Implement the Scene shell
    - Create `src/game/Scene.tsx`: the R3F `<Canvas>` with a dark background, a `running` prop that stops the frame loop when false, a `dpr` prop, an `onFirstFrame` callback (drives the Scene_Ready_Signal), and an `onContextLost` callback from the `webglcontextlost` event. On unmount, dispose of the renderer and call `forceContextLoss()` so the WebGL context is released.
    - The Scene receives `state`, `level`, `prefs` and `dispatch` as props. For now it draws only an empty dark space.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 2.1, 24.2, 25.2, 30.2_

  - [x] 6.4 Implement the navigation HUD
    - Create `src/game/hud/Hud.tsx` and `src/game/hud/hudTheme.ts` (subtitle text and background colours).
    - Subtitles live in an `aria-live="polite"` region in the body font. The HUD announces each new place by name ("Hallway", "The Vampire room").
    - Arrival: "Fine Print Manor", `level.documentTitle`, the Opening_Line, and "Skip intro".
    - Hallway: one "Enter the {monster name} room" button per room not yet finished or skipped, in `level.rooms` order, with the icon from `src/lib/monsters.ts`.
    - Room: "Skip room". Hallway and room: "Leave house early", highlighted with the nudge subtitle once `timeCapReached(state)` is true.
    - Exit: the `buildExitLine` subtitle and "Skip to The Reckoning". Sunrise beats: "Skip to The Reckoning" (sunrise buttons come in task 12).
    - Text-only notice: "Your browser can't show the 3D house, so here is the text version." when a `textOnly` prop is true.
    - Every action is a native `<button>`. When a new set of choices appears, move focus to the first new button. Focus outline uses `DARK_THEME.focus`.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 7.1, 7.5, 8.2, 8.4, 16.1, 16.3, 16.5, 17.2, 18.4, 20.1, 20.2, 20.3, 20.4, 20.6, 21.1, 21.2, 21.4, 25.3_

  - [x] 6.5 Write unit test for subtitle contrast
    - File: `tests/unit/game/hud-contrast.test.ts`: `contrastRatio()` of the `hudTheme.ts` subtitle colours is at least 4.5.
    - **Check:** `npx vitest run tests/unit/game/hud-contrast.test.ts`
    - _Requirements: 21.3_

  - [x] 6.6 Implement GameRoot: dispatcher, timers, pause and fallback
    - Create `src/game/GameRoot.tsx`. It holds `useReducer(playthroughReducer, level, initialState)` and passes one `dispatch` to both the HUD and the Scene.
    - Load the Scene with `React.lazy` inside an error boundary. Run the text-only house (HUD only) when `hasWebGL()` is false, when the Scene chunk fails to load, or when the context is lost mid-run, keeping the current state.
    - Timers: dispatch `arrival-timeout` 15 s after the Arrival starts and `exit-timeout` 15 s after the Exit starts. Dispatch `tick` once per second, paused while `document.visibilityState` is `"hidden"`.
    - Ending: when the reducer reports `ended`, call `markGamePlayed()` from `useSessionActions()` once, then the `onFinished` prop (the app wrapper does the navigation). A ref guard makes double activation a no-op.
    - Cache Components: in an effect cleanup (runs when `<Activity>` hides the page) stop the frame loop and clear all timers. When the page is shown again, re-initialise the state to the first beat (Decision D7). Session choices are untouched.
    - Set `data-scene-ready` on the container: `"false"` on each beat or room change, `"true"` after the Scene's first frame for it.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 1.4, 1.5, 5.5, 5.6, 5.7, 6.2, 7.4, 17.3, 24.2, 24.3, 24.4, 25.1, 25.2, 25.4, 30.2_

  - [x] 6.7 Replace the placeholder page
    - Rewrite `src/app/game/page.tsx` as a Server Component: page heading plus `<GameClient />`.
    - Create `src/app/_components/GameClient.tsx` (`"use client"`): `null` session → `ThemedLoading`; not an Active_Session → `RecoveryScreen`; otherwise `next/dynamic(() => import("@/game/GameRoot"), { ssr: false, loading: ThemedLoading })` with `onFinished={() => router.push("/reckoning")}`.
    - Delete `src/app/_components/GamePlaceholderClient.tsx`.
    - **Check:** `npm run build` exits 0 with no error naming `three`, `@react-three/*`, `window` or `document`; then `npx tsc --noEmit`.
    - _Requirements: 1.1, 1.2, 1.3, 1.6, 2.1, 2.2, 2.3, 2.4, 3.3_

  - [x] 6.8 Extend the import-boundary test now
    - Note: this is done early, the moment `src/game/` and `GameClient.tsx` exist, so a wrong import fails a test the day it is written rather than after the whole game is built. Task 16 re-checks the rules at the end.
    - In `tests/unit/import-boundaries.test.ts`: files under `src/game/` import only `src/lib/` and `src/game/` among `src/` files, directly or transitively, and never `src/analysis/`, `src/level/`, `src/reckoning/`, `src/app/`, `src/samples/`, `@google/genai` or `pdfjs-dist`. `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` and `postprocessing` are imported only under `src/game/`. `GameClient.tsx` reaches `src/game/` only through a dynamic `import()`. At least one file exists under `src/game/`.
    - Replace the existing rule that names `GamePlaceholderClient.tsx`.
    - **Check:** `npx vitest run tests/unit/import-boundaries.test.ts`
    - _Requirements: 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 29.3_

  - [x] 6.9 Update the existing e2e tests and add the shell tests
    - In `tests/e2e/flow-sample.test.ts`, `tests/e2e/flow-upload.test.ts` and `tests/e2e/madame.test.ts`, replace the "Proceed to The Reckoning" click with "Skip intro" → "Leave house early" → "Skip to The Reckoning". Remove the "Rooms waiting for you" assertion and the `game-placeholder-hollow-pines.png` screenshot step. Keep each file's API request count unchanged.
    - Note: this is moved forward from the e2e task because deleting the placeholder breaks these three tests immediately.
    - New file `tests/e2e/game-shell.test.ts` (header: 0 requests to each API route): with JavaScript disabled, `/game` shows the heading and no `<canvas>`; with `HTMLCanvasElement.prototype.getContext` overridden by `page.addInitScript` to return `null`, the text-only notice appears, the Comfort_Controls are visible, and the HUD buttons reach The Reckoning.
    - **Check:** `npm run build`, `npx vitest run`, then `npx playwright test tests/e2e/game-shell.test.ts tests/e2e/flow-sample.test.ts tests/e2e/flow-upload.test.ts tests/e2e/madame.test.ts`
    - _Requirements: 1.3, 1.6, 2.2, 25.1, 25.3, 30.10, 30.11_
  - **Commit:** `feat(game): replace /game placeholder with client-only game shell and text-only house`

- [x] 7. Vertical slice: room shell, Vampire room and the ghost encounter
  - [x] 7.1 Freeze the room costume contract
    - Create `src/game/rooms/costume.ts` with `RoomCostumeContext`, `RoomCostume` and `DroneId` (one id per monster type plus `"hallway"`), exactly as in the design.
    - Create `src/game/rooms/costumes.ts`: a registry mapping each `RoomMonsterType` to its costume, importing one export from each costume file.
    - Create stub costumes in `ZombieRoom.tsx`, `PhantomRoom.tsx`, `MummyRoom.tsx` and `WerewolfRoom.tsx` (a coloured light, no props, an empty ghost feature). Tasks 10.1–10.4 fill these in without touching the registry.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 12.2, 12.3_

  - [x] 7.2 Implement canvas-drawn clause text
    - Create `src/game/text/drawClause.ts` (paints lines from `layoutClauseLines` onto a 2D canvas in two styles, "wall" and "parchment", coloured by monster with Severity_Glow strength, with the 😉 Wink_Marker for easter eggs) and `src/game/text/ClausePlane.tsx` (a plane mesh with a `THREE.CanvasTexture`, redrawn after `document.fonts.ready`, disposed on unmount).
    - Use only the fonts the page already loads. No drei `<Text>`, no `<Text3D>`, no font downloads.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 15.2, 15.3, 15.6, 15.7, 26.2, 26.4_

  - [x] 7.3 Implement RoomShell
    - Create `src/game/rooms/RoomShell.tsx`: entrance, floor, walls, ceiling, the ghost-rise spot, the parchment plane showing `bossFinding.quote`, and at least six wall places showing `wallFindings` in order. When there are more wall clauses than places, show the overflow note on the last place.
    - Mounts exactly one costume's `Props`, `Lighting` and `GhostFeature`. Costumes never position the ghost, parchment or wall planes.
    - All geometry is built in code (boxes, planes, cylinders).
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 10.5, 12.1, 12.2, 12.3, 14.3, 15.1, 15.5_

  - [x] 7.4 Implement the ghost and the encounter
    - Create `src/game/ghost/Ghost.tsx`: a translucent shape with an emissive material in the Monster_Colour, a slow float, glow from `severityGlow`, a Killer pulse at `KILLER_PULSE_HZ`, and three animation states: rise (≤ 3 s), dissolve into light (≤ 2 s) and grin-and-float-behind-camera (≤ 2 s). PG-13 only.
    - Create `src/game/ghost/Encounter.tsx`: on arrival, run the `flickerSchedule` light flicker, raise the ghost, then show clickable "Banish it" and "Let it be" objects that highlight on hover with a pointer cursor and dispatch the same actions as the HUD.
    - Reduced scares: no flicker and a gentle fade of at least 1 s. Reduced motion: no idle motion and a steady Killer glow. Both settings are read from props so changes apply without a restart.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 13.1, 13.3, 13.4, 13.5, 13.6, 14.1, 14.4, 14.6, 14.7, 20.5, 22.1, 22.2, 22.4, 22.5, 22.6_

  - [x] 7.5 Implement the complete Vampire costume
    - Fill in `src/game/rooms/VampireRoom.tsx`: a dining hall with a long table, chairs and candles, red candlelight in the Vampire Monster_Colour, fangs as the ghost feature, and `ambientDrone: "vampire"`.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 12.3, 12.4, 13.2_

  - [x] 7.6 Implement session writes for choices
    - Create `src/game/state/sessionWrites.ts`: a pure `sessionWriteFor(level, roomIndex, choice)` that uses `findFindingIndex` and returns `{ kind: "banish", findingIndex, rewriteIndex }`, `{ kind: "let-it-be", findingIndex }` or `{ kind: "warn" }` when the index is `-1`.
    - In `GameRoot.tsx`, after the reducer accepts a banish or let-it-be, call `recordBanish(i, n - 1)` or `recordLetItBe(i)`. On `"warn"`, finish the encounter, make no session call, and log one console warning with no contract text. Skips and leaving early write nothing.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 4.6, 4.7, 5.1, 5.2, 5.3, 5.4, 5.7_

  - [x] 7.7 Write unit tests for session writes
    - File: `tests/unit/game/sessionWrites.test.ts`: Rewrite 1 → rewrite index 0 on the boss's index; let-it-be uses the boss's index; a boss missing from `allFindings` gives `"warn"`; the lookup works on a `JSON.parse(JSON.stringify(level))` copy of the Hollow Pines sample.
    - **Check:** `npx vitest run tests/unit/game/sessionWrites.test.ts`
    - _Requirements: 4.7, 5.1, 5.2, 29.2_

  - [x] 7.8 Add the encounter and "Read the walls" to the HUD
    - In `src/game/hud/Hud.tsx`: once the ghost has risen, show `bossFinding.curseLine` as a subtitle, the quote as text equal to `bossFinding.quote`, and "Banish it" / "Let it be". "Banish it" opens "Rewrite 1", "Rewrite 2" (and "Rewrite 3" when present), each with the full rewrite text, plus "Back".
    - Create `src/game/hud/ReadTheWalls.tsx`: a list of the full quote of every wall clause in the current place, with the monster icon, severity label and the 😉 marker for easter eggs.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 14.2, 14.3, 14.4, 14.5, 14.9, 15.4, 15.6, 20.1, 20.3_

  - [x] 7.9 Mount the room in the Scene
    - In `src/game/Scene.tsx`: while the beat is `"room"`, mount `RoomShell` with the costume from the registry for the current room only. Create the room's meshes on entry and dispose of them on exit. Use a fixed room viewpoint for now (the guided camera arrives in task 9).
    - **Check:** `npx tsc --noEmit` and `npm run build`
    - _Requirements: 12.2, 12.10, 28.3_

  - [x] 7.10 Configure WebGL for Playwright and screenshot the Vampire room
    - Note: the SwiftShader flags are added here, not in the final e2e task, because this is the first screenshot that needs a real WebGL canvas.
    - In `playwright.config.ts`, add Chromium launch args `--use-gl=angle`, `--use-angle=swiftshader` and `--enable-unsafe-swiftshader`.
    - Create `tests/e2e/helpers/game.ts`: `startSample(page, slug)` (landing → sample → choice → "Enter the house"), `waitForSceneReady(page)` (waits for `data-scene-ready="true"`), and `guardNetwork(page)` (records every request and fails on `/api/analyze`, `/api/madame-clause` or another origin).
    - Create `tests/e2e/game-hollow-pines.test.ts` (header: 0 requests to each API route): skip intro, enter the Vampire room, save `screenshots/game-vampire-room-hollow-pines.png`, wait for the ghost and save `screenshots/game-ghost-encounter-vampire.png`, banish with "Rewrite 1", and check `sessionStorage` `banishedChoices` maps the Vampire boss's Finding_Index to 0.
    - **Check:** `npx playwright test tests/e2e/game-hollow-pines.test.ts`, then open both screenshots in `screenshots/` and confirm the room and the ghost are visible.
    - _Requirements: 26.1, 30.1, 30.2, 30.4, 30.8, 30.9, 30.11_
  - **Commit:** `feat(game): add room shell, Vampire room and ghost encounter`

- [x] 8. Checkpoint: vertical slice
  - Ensure all tests pass (`npx vitest run`, `npm run build`, `npx playwright test`), ask the user if questions arise.

- [x] 9. Arrival, hallway, guided camera, flashlight, fog and quality
  - [x] 9.1 Implement the guided camera
    - Create `src/game/camera/viewpoints.ts` (fixed viewpoints for arrival, hallway, each room slot, exit and the three sunrise beats), `src/game/camera/mouseLook.ts` (pure clamp: ±20° yaw, ±10° pitch, centred when the pointer is idle or outside) and `src/game/camera/GuidedCamera.tsx` (glides ≤ 3 s; under reduced motion a cut or fade ≤ 0.5 s and no mouse look).
    - In `GameRoot.tsx`, drop `enter-room` and `skip-room` actions while a glide is in progress, so glides never overlap. The reducer stays timing-free.
    - Mount `GuidedCamera` in `Scene.tsx`. No keyboard walking, physics or collision.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 22.3, 22.4_

  - [x]* 9.2 Write unit test for the mouse-look clamp
    - File: `tests/unit/game/mouseLook.test.ts`: pointer at the screen edges never exceeds ±20° / ±10°; idle or outside returns 0, 0.
    - **Check:** `npx vitest run tests/unit/game/mouseLook.test.ts`
    - _Requirements: 9.4, 9.5_

  - [x] 9.3 Implement the Arrival scene
    - Create `src/game/hallway/FrontDoor.tsx` (a front door that opens, reused by the Exit in task 13) and mount it in `Scene.tsx` for the `"arrival"` beat.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 7.1, 10.5_

  - [x] 9.4 Implement the hallway
    - Create `src/game/hallway/Door.tsx` (glows in the room's Monster_Colour with its boss's Severity_Glow, closed and unlit once finished or skipped, clickable with hover highlight) and `src/game/hallway/Hallway.tsx` (one door per room, `level.hallwayFindings` on the walls through `ClausePlane` with the overflow note, each Following_Ghost floating behind the camera).
    - Mount the hallway in `Scene.tsx`. Show the hallway's "Read the walls" list in the HUD.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 8.1, 8.3, 8.4, 8.5, 8.6, 15.4, 15.5, 15.6, 20.5_

  - [x] 9.5 Add fog, flashlight, effects and the quality toggle
    - Create `src/game/effects/Fog.tsx` (distance fog in every haunted-house beat), `src/game/effects/Flashlight.tsx` (spotlight aimed under the pointer, centred when idle) and `src/game/effects/Effects.tsx` (Bloom, Vignette and Noise from `@react-three/postprocessing`, mounted only on High).
    - Create `src/game/hud/QualityToggle.tsx` (High / Low, starts High, held in `GameRoot` state, not saved). Low: no composer, device pixel ratio capped at 1, shadows off. The change applies without restarting the run.
    - Keep ambient light low enough that wall text is readable only in the beam.
    - **Check:** `npx tsc --noEmit` and `npm run build`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 11.1, 11.2, 11.3_

  - [x] 9.6 Screenshot the arrival and hallways
    - Extend `tests/e2e/game-hollow-pines.test.ts`: save `screenshots/game-arrival-hollow-pines.png` before skipping the intro and `screenshots/game-hallway-hollow-pines.png` in the hallway.
    - Create `tests/e2e/game-spectresocial.test.ts` (header: 0 requests to each API route): the HUD lists exactly 3 enter buttons (Phantom, Mummy, Werewolf), "Read the walls" shows the easter egg clause with 😉, and `screenshots/game-hallway-spectresocial-easter-egg.png` is saved. Use `guardNetwork`.
    - **Check:** `npx playwright test tests/e2e/game-hollow-pines.test.ts tests/e2e/game-spectresocial.test.ts`, then open the three screenshots and confirm doors, fog and the wink marker are visible.
    - _Requirements: 8.1, 8.2, 15.6, 30.6, 30.8, 30.9_
  - **Commit:** `feat(game): add arrival, hallway, guided camera, flashlight and quality toggle`

- [x] 10. The other four room costumes (independent, can run in parallel)
  - Each sub-task edits **only its own costume file and its own new e2e file**. Do not edit `RoomShell.tsx`, `costume.ts`, `costumes.ts`, `Scene.tsx`, `Hud.tsx` or another costume. Put the ghost's symbolic feature inside the costume's `GhostFeature`, not in a shared file. If the contract seems to need a change, stop and ask.
  - [x] 10.1 Build the Zombie cellar
    - Fill in `src/game/rooms/ZombieRoom.tsx`: a cellar lit in the Zombie Monster_Colour, a side door that keeps creaking open (stays still under reduced motion), dragging limbs on the ghost, `ambientDrone: "zombie"`.
    - New `tests/e2e/game-room-zombie.test.ts` (Hollow Pines, 0 requests per API route): enter the Zombie room, save `screenshots/game-zombie-room-hollow-pines.png`.
    - **Check:** `npx tsc --noEmit`, then `npx playwright test tests/e2e/game-room-zombie.test.ts` and look at the screenshot.
    - **Commit:** `feat(game): add Zombie cellar costume`
    - _Requirements: 12.3, 12.5, 13.2_

  - [x] 10.2 Build the Phantom portrait gallery
    - Fill in `src/game/rooms/PhantomRoom.tsx`: a portrait gallery lit in the Phantom Monster_Colour whose painted eyes turn to follow the camera or pointer, many watching eyes on the ghost, `ambientDrone: "phantom"`.
    - New `tests/e2e/game-room-phantom.test.ts` (SpectreSocial, 0 requests per API route): save `screenshots/game-phantom-room-spectresocial.png`.
    - **Check:** `npx tsc --noEmit`, then `npx playwright test tests/e2e/game-room-phantom.test.ts` and look at the screenshot.
    - **Commit:** `feat(game): add Phantom portrait gallery costume`
    - _Requirements: 12.3, 12.6, 13.2_

  - [x] 10.3 Build the Mummy crypt
    - Fill in `src/game/rooms/MummyRoom.tsx`: a sealed crypt lit in the Mummy Monster_Colour with bandages and drifting dust particles, bandages and chains on the ghost, `ambientDrone: "mummy"`.
    - New `tests/e2e/game-room-mummy.test.ts` (Graveyard Shift, 0 requests per API route): save `screenshots/game-mummy-room-graveyard-shift.png`.
    - **Check:** `npx tsc --noEmit`, then `npx playwright test tests/e2e/game-room-mummy.test.ts` and look at the screenshot.
    - **Commit:** `feat(game): add Mummy crypt costume`
    - _Requirements: 12.3, 12.7, 13.2_

  - [x] 10.4 Build the Werewolf library
    - Fill in `src/game/rooms/WerewolfRoom.tsx`: a moonlit library lit in the Werewolf Monster_Colour where a fixed list of **decorative** words on open books rearranges (still under reduced motion), a wolf silhouette on the ghost, `ambientDrone: "werewolf"`. Clause text is never shuffled.
    - New `tests/e2e/game-room-werewolf.test.ts` (Hollow Pines, 0 requests per API route): check the HUD quote equals the boss quote, save `screenshots/game-werewolf-room-hollow-pines.png`.
    - **Check:** `npx tsc --noEmit`, then `npx playwright test tests/e2e/game-room-werewolf.test.ts` and look at the screenshot.
    - **Commit:** `feat(game): add Werewolf library costume`
    - _Requirements: 12.3, 12.8, 12.9, 13.2_

- [x] 11. Procedural sound
  - [x] 11.1 Implement the sound engine
    - Create `src/game/sound/voices.ts` (Web Audio recipes: door creak, hallway drone, one drone per `DroneId`, ghost-rise stinger, dissolve chime, alarm tick, coffee sip) and `src/game/sound/SoundEngine.ts`.
    - Add pure helpers in `SoundEngine.ts`: `masterGainFor(prefs)` (volume when not muted, 0 when muted) and `shouldPlay(sound, prefs)` (false for the stinger under reduced scares).
    - The engine starts on the first click or key press on the page, never blocks the playthrough, and runs silently when `AudioContext` is missing. `suspend()` zeroes the gain and stops all sources; `close()` releases everything.
    - No audio files and no music.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 22.1, 23.1, 23.2, 23.3, 23.5, 23.6_

  - [x] 11.2 Write unit tests for sound decisions
    - File: `tests/unit/game/sound.test.ts`: `masterGainFor` for muted and unmuted volumes; `shouldPlay` blocks only the stinger under reduced scares; constructing the engine with no `AudioContext` does not throw.
    - **Check:** `npx vitest run tests/unit/game/sound.test.ts`
    - _Requirements: 22.1, 23.3, 23.6_

  - [x] 11.3 Wire sound into the game
    - In `GameRoot.tsx`: create the engine, update the master gain within 200 ms when Mute or Volume change, suspend within 500 ms in the hide cleanup and on `visibilitychange`, close on unmount.
    - Trigger sounds through a small `sound` prop: creak in `FrontDoor.tsx`, hallway drone in `Hallway.tsx`, the costume's `ambientDrone` in `RoomShell.tsx`, stinger and chime in `Encounter.tsx`.
    - **Check:** `npx tsc --noEmit`, `npx vitest run` and `npm run build`
    - _Requirements: 23.2, 23.3, 23.4, 24.1_
  - **Commit:** `feat(game): add procedural Web Audio sound engine`

- [x] 12. Sunrise ending
  - [x] 12.1 Build the sunrise bedroom
    - Create `src/game/sunrise/SunriseEnding.tsx`: a dim small bedroom with a curtained window, a coffee mug, a computer and faint decorative ghost silhouettes (not tied to findings). Clicking the curtains opens them and fills the room with the Sunrise_Colour within 3 s while the silhouettes dissolve. Clicking the mug plays the sip. Clicking the computer glides to it and shows the Approve_Screen on the monitor ("Approve this contract?" and two "[YES]" objects that both dispatch `approve`). Alarm tick plays from the start. No encounter, stinger or flicker.
    - Mount it in `Scene.tsx` for the sunrise beats.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 19.1, 19.3, 19.5, 19.6, 19.7, 19.8, 20.5_

  - [x] 12.2 Add the sunrise HUD
    - In `src/game/hud/Hud.tsx`: subtitle "Morning. Your alarm is ticking." and "Open the curtains"; once open, "Drink the coffee" and "Go to the computer"; the coffee subtitle "*sip* Much better."; at the computer, "Approve this contract?" with two `<button>`s both labelled "[YES]".
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 19.2, 19.4, 19.5, 19.6, 20.1, 20.3, 21.1_

  - [x] 12.3 Write the Sunny Side play-through
    - New `tests/e2e/game-sunny-side.test.ts` (header: 0 requests to each API route, uses `guardNetwork`): save `screenshots/sunrise-bedroom-dim.png`, open the curtains and save `screenshots/sunrise-curtains-open.png`, drink the coffee, go to the computer and save `screenshots/sunrise-approve-screen.png`, press one "[YES]", and check The Reckoning shows "No curses found".
    - **Check:** `npx playwright test tests/e2e/game-sunny-side.test.ts`, then open the three screenshots.
    - _Requirements: 19.7, 30.5, 30.8, 30.9, 30.11_
  - **Commit:** `feat(game): add sunrise ending`

- [x] 13. Exit
  - [x] 13.1 Build the Exit scene
    - In `Scene.tsx`, for the `"exit"` beat: reuse `FrontDoor.tsx` with the camera leaving through it and every Following_Ghost (the bosses let be in this playthrough) drifting out behind. Banished ghosts never appear.
    - **Check:** `npx tsc --noEmit`
    - _Requirements: 17.1, 17.3_

  - [x] 13.2 Complete the Hollow Pines play-through
    - Extend `tests/e2e/game-hollow-pines.test.ts`: after banishing the Vampire ghost, let the Werewolf ghost be and skip the Zombie room; at the Exit wait for the scene and save `screenshots/game-exit-following-ghosts.png`; press "Skip to The Reckoning"; check the Verdict shows "You banished 1 ghost. 1 still follows you." and `sessionStorage` `ignoredIndices` contains the Werewolf boss's Finding_Index.
    - **Check:** `npx playwright test tests/e2e/game-hollow-pines.test.ts`, then open the exit screenshot.
    - _Requirements: 5.3, 17.2, 17.4, 30.3, 30.4, 30.9_
  - **Commit:** `feat(game): add exit with following ghosts`

- [x] 14. Checkpoint: before the final e2e pass
  - Ensure all tests pass (`npx vitest run`, `npm run build`, `npx playwright test`), ask the user if questions arise.

- [x] 15. Finish the end-to-end suite
  - [x] 15.1 Write the keyboard-only play-through
    - New `tests/e2e/game-keyboard.test.ts` (header: 0 requests to each API route, uses `guardNetwork`): play the Vampire room in Hollow Pines with only Tab, Enter and Space, checking focus moves to the first new choice each time.
    - **Check:** `npx playwright test tests/e2e/game-keyboard.test.ts`
    - _Requirements: 20.2, 20.3, 30.7_

  - [x]* 15.2 Add an automated triangle-budget check
    - In `Scene.tsx`, expose `renderer.info.render.triangles` on a `data-triangles` attribute. New `tests/e2e/game-performance.test.ts` (0 requests per API route): in the hallway and each Hollow Pines room, the value is at most 100,000.
    - **Check:** `npx playwright test tests/e2e/game-performance.test.ts`
    - _Requirements: 28.1_

  - [x] 15.3 Audit the request budget and the visual diary
    - Confirm every new game e2e file calls `guardNetwork` and states "0 requests" per API route in its header, and that the shares in the existing files' headers still add up to ≤ 10 per endpoint.
    - Delete the obsolete `screenshots/game-placeholder-hollow-pines.png` (`screenshots/` is not committed).
    - Run the whole suite and confirm all nine required screenshots exist: `game-arrival-hollow-pines.png`, `game-hallway-hollow-pines.png`, `game-vampire-room-hollow-pines.png`, `game-ghost-encounter-vampire.png`, `game-exit-following-ghosts.png`, `game-hallway-spectresocial-easter-egg.png`, `sunrise-bedroom-dim.png`, `sunrise-curtains-open.png`, `sunrise-approve-screen.png`.
    - **Check:** `npx playwright test` passes in full.
    - _Requirements: 26.1, 30.8, 30.9, 30.11, 30.12_
  - **Commit:** `test(game): add keyboard play-through and audit e2e budget`

- [x] 16. Final import-boundary re-check
  - Re-read `tests/unit/import-boundaries.test.ts` against everything now under `src/game/` (sound, sunrise, camera, effects, costumes). Add a rule for any new pattern, for example that `src/game/hud/` and `src/game/state/` never import Three.js packages, so the HUD stays light.
  - **Check:** `npx vitest run` passes in full.
  - **Commit:** `test(game): tighten import-boundary rules for the finished game`
  - _Requirements: 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 29.3, 29.4_

- [x] 17. Docs: structure, asset licences and build log
  - Update the `src/game/` part of the folder layout in `.kiro/steering/structure.md` with the real folders (`state/`, `logic/`, `hud/`, `camera/`, `hallway/`, `rooms/`, `ghost/`, `sunrise/`, `effects/`, `text/`, `sound/`, `webgl/`), replace `GamePlaceholderClient.tsx` with `GameClient.tsx` in the `_components/` list, and update the one-connection rule note about `/game`. Leave the `game-design.md` `fileMatchPattern` as `src/game/**`.
  - Confirm `src/assets/` gained no files, so `ASSETS-LICENSES.md` needs no new rows. Record that in the build log.
  - Append a dated `BUILD-LOG.md` entry (what was asked, what was done, Kiro features used, anything surprising), including the hand-checked frame rate on Low quality.
  - **Check:** `npx vitest run` and `npm run build`
  - **Commit:** `docs: update structure and build log for Fine Print Manor`
  - _Requirements: 26.3, 26.4, 28.2_

- [x] 18. Final checkpoint
  - Ensure all tests pass (`npx tsc --noEmit`, `npx vitest run`, `npm run build`, `npx playwright test`), ask the user if questions arise.

- [x] 19. First-person upgrade, Pass 1: full screen, overlaid HUD, walking, pointer lock, crosshair interaction
  - `/game` fills the viewport while the 3D house runs (`fixed inset-0 z-40 h-dvh w-screen`); the site header is hidden behind it so the Comfort_Controls render once, in the game's top bar (passed in by `GameClient` as a slot, so `src/game/` still never imports `src/app/`).
  - HUD overlaid on the canvas: reticle and aim prompt in the centre, place name, subtitles, boss quote and compact choice buttons at the bottom, a top bar with "Read the walls" (a drawer), "Leave house early" / "Skip to The Reckoning", Quality and Comfort. Same accessible names as before.
  - New pure helper `src/game/camera/walk.ts` (walk bounds per space, WASD / arrow movement, heading maths) and `src/game/camera/aim.ts` (interaction tags, reach, hit picking), both in `PURE_HELPERS`.
  - `GuidedCamera` glides to each space's spawn, then hands over: walking, pointer-lock look, hover / drag fallback. `AimProbe` raycasts from the crosshair for the prompt and the E key. R3F pointer events raycast from the screen centre while locked.
  - _Requirements: 31_

## Notes

- Tasks marked `*` are optional test tasks. Skipping them leaves parts of Requirement 29.1 untested, so run them if time allows.
- **Playwright and the dev server.** `tech.md` says end-to-end tests need the dev server running. The current `playwright.config.ts` actually starts its own dev server on port 3100 with the mock AI provider and refuses to reuse an existing one. You do not need `npm run dev` for `npx playwright test`; a dev server you started on port 3000 does not get in the way.
- **Why the import-boundary test comes early (6.8).** The one-connection rule is easiest to keep when a wrong import fails a test the day it is written. Task 16 re-checks the rules once the game is complete.
- **Why some e2e work moved earlier.** The three existing e2e files are updated in 6.9 because deleting the placeholder breaks them at once. The SwiftShader flags are added in 7.10 because that is the first screenshot that needs real WebGL.
- **Why the four costumes can run in parallel.** Task 7.1 creates the registry and stub files up front, so 10.1–10.4 each change exactly one costume file and one new e2e file. None of them touches a shared file.
- `GameRoot` gets `onFinished` from `GameClient` instead of calling `useRouter` itself, so the game code has no Next.js routing in it.
- This spec adds no files to `src/assets/`: geometry, sound and text are all made in code.
- To begin, open `tasks.md` and click "Start task" next to task 1.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "3.1", "4.1", "4.4"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4", "2.5", "3.2", "3.3", "3.4", "4.2", "4.3", "4.5", "5.1"] },
    { "id": 3, "tasks": ["5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "6.1", "6.3", "6.4"] },
    { "id": 4, "tasks": ["6.2", "6.5", "6.6"] },
    { "id": 5, "tasks": ["6.7"] },
    { "id": 6, "tasks": ["6.8", "6.9"] },
    { "id": 7, "tasks": ["7.1", "7.2", "7.6"] },
    { "id": 8, "tasks": ["7.4", "7.5", "7.7", "7.8"] },
    { "id": 9, "tasks": ["7.3"] },
    { "id": 10, "tasks": ["7.9"] },
    { "id": 11, "tasks": ["7.10"] },
    { "id": 12, "tasks": ["8"] },
    { "id": 13, "tasks": ["9.1"] },
    { "id": 14, "tasks": ["9.2", "9.3"] },
    { "id": 15, "tasks": ["9.4"] },
    { "id": 16, "tasks": ["9.5"] },
    { "id": 17, "tasks": ["9.6"] },
    { "id": 18, "tasks": ["10.1", "10.2", "10.3", "10.4"] },
    { "id": 19, "tasks": ["11.1"] },
    { "id": 20, "tasks": ["11.2", "11.3"] },
    { "id": 21, "tasks": ["12.1", "12.2"] },
    { "id": 22, "tasks": ["12.3", "13.1"] },
    { "id": 23, "tasks": ["13.2"] },
    { "id": 24, "tasks": ["14"] },
    { "id": 25, "tasks": ["15.1", "15.2"] },
    { "id": 26, "tasks": ["15.3"] },
    { "id": 27, "tasks": ["16"] },
    { "id": 28, "tasks": ["17"] },
    { "id": 29, "tasks": ["18"] }
  ]
}
```
