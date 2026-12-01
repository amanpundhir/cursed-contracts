# Implementation Plan: reckoning-and-flow

## Overview

Build every screen except the 3D house, one small step at a time. The order is:

1. A short spike that proves sample bundling (design Decision D1) works in `next dev`, `npm run build` and Vitest, before anything depends on it.
2. Shared types, schemas and the Session_Store, with unit and property tests.
3. The Sample_Loader.
4. Theme, fonts, the root layout and shared page components.
5. The pages in flow order: Landing, Summoning, Choice, Lures, Game_Placeholder. Each page task grows `tests/e2e/flow-sample.test.ts` by one step and saves a screenshot.
6. The Reckoning's pure helpers (span splitter, summary, filter, Exorcism Kit builders) with unit and property tests, then the Reckoning components.
7. Madame Clause: adapter function, prompt and reply rules, route, browser client, panel and mock fixture.
8. The remaining end-to-end suites, the import-boundary test, the `structure.md` update and a final checkpoint.

Every implementation task is TypeScript (strict mode) in the existing Next.js 16 app. No new npm packages. Before writing page, layout or config code, read the matching guide in `node_modules/next/dist/docs/` (AGENTS.md rule).

How to run the checks:

- `npx vitest run` runs unit and property tests.
- `npx playwright test` starts its **own** dev server on port 3100 with `NODE_ENV=test` and the mock LLM (see `playwright.config.ts`, `reuseExistingServer: false`). You do not need to start `npm run dev` for it. If Playwright cannot start its server because a `next dev` you started is already running in this folder, stop yours first.
- `npm run build` and `npm run lint` are run at checkpoints.

After each working step, stop and commit with the suggested conventional-commit message.

## Tasks

- [x] 1. Spike: prove sample text bundling (Decision D1)
  - [x] 1.1 Add the `?raw` text import rule
    - Read `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/turbopack.md` ("Module types") first
    - In `next.config.ts`, add `"*.txt": { condition: { query: "?raw" }, type: "text" }` to `turbopack.rules`; keep the existing `*.css` rule, `cacheComponents: true` and `partialPrefetching: true`
    - Create `src/lib/raw-imports.d.ts` with `declare module "*.txt?raw" { const text: string; export default text; }`
    - Temporary probe: in the current `src/app/page.tsx`, import `@/samples/hollow-pines/contract.txt?raw` and render its length in a `<p data-testid="raw-probe">`; open the page in `npm run dev` (you run it manually) and check the number matches the file's character count; run `npm run build` and check exit code 0 with no warning about the `.txt` file
    - Revert the probe from `src/app/page.tsx` before committing
    - If `?raw` fails in dev or build, stop and ask the user to approve Decision D1(b) (a generated `src/samples/bundle.generated.ts`) before continuing. The Sample_Loader's public API stays the same either way
    - Runnable check: `npm run build` exits 0 with the probe in place; `npx tsc --noEmit` exits 0 after the revert
    - Commit: `build(next): add turbopack ?raw rule for sample contract text`
    - _Requirements: 4.3, 4.7, 29.1_
  - [x] 1.2 Write `tests/unit/lib/raw-import.test.ts`
    - Import `@/samples/hollow-pines/contract.txt?raw` and assert it equals `fs.readFileSync("src/samples/hollow-pines/contract.txt", "utf8")`
    - This proves Vite's built-in `?raw` works in Vitest with the project's path alias
    - Runnable check: `npx vitest run tests/unit/lib/raw-import.test.ts`
    - Commit: `test(samples): prove ?raw text import works in vitest`
    - _Requirements: 4.3, 4.6_

- [x] 2. Shared types, constants and schemas
  - [x] 2.1 Add shared types and constants
    - In `src/lib/types.ts`, add `SAMPLE_SLUGS`, `SampleSlug`, `MadameMessage`, `MadameFindingSummary`, `MadameRequestBody` and `MadameReply` exactly as in design §1
    - In `src/lib/constants.ts`, add `PRIVACY_NOTICE`, `RECKONING_DISCLAIMER`, `DISCLAIMER_LINE` and the `MADAME_*` limits from design §2; keep the module free of browser-only and server-only imports
    - Runnable check: `npx tsc --noEmit` exits 0 and `npx vitest run` still passes (existing `types.test.ts` included)
    - Commit: `feat(types): add sample slugs and Madame Clause request and reply types`
    - _Requirements: 1.1, 4.1, 21.4, 22.1, 22.5, 24.5, 24.6, 28.5_
  - [x] 2.2 Implement `src/lib/schemas.ts`
    - Export `FindingSchema`, `LevelDescriptionSchema` and `AnalyzeResponseSchema` with zod, using `MONSTER_TYPES`, `SEVERITIES` and `DOCUMENT_TYPES` from `types.ts`
    - Rules from design §4: `rewrites` 2 or 3 strings, `curseScore` integer 0..100, `estimatedDurationSec` integer 0..180, at most 4 `rooms`, at most 25 `allFindings`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(lib): add zod schemas for Finding, LevelDescription and analyze response`
    - _Requirements: 2.1, 8.6_
  - [x] 2.3 Write `tests/unit/lib/schemas.test.ts`
    - Each of the five `src/samples/{slug}/level.json` files passes `LevelDescriptionSchema`
    - A Level with an unknown `monsterType`, a bad `severity`, 1 or 4 `rewrites`, `curseScore` 101 or 3.5, or 5 rooms fails
    - `AnalyzeResponseSchema` accepts the body shape in `tests/e2e/fixtures/analyze-mock.json` wrapped as the route returns it, and rejects a body without `result`
    - Runnable check: `npx vitest run tests/unit/lib/schemas.test.ts`
    - _Requirements: 2.1, 8.6_

- [x] 3. Session_Store
  - [x] 3.1 Implement `src/lib/session.ts`
    - Export `SESSION_KEY`, `SESSION_VERSION`, `Preferences`, `SessionState`, `SessionStatus`, `sessionStatus()`, `parseStoredSession()`, the pure reducers, `StorageLike`, `SessionStoreDeps`, `SessionStore`, `createSessionStore()`, `getSessionStore()` and `resetSessionStoreForTests()` as in design §3
    - Validation and index clean-up in `parseStoredSession` follow design §3 steps 1–5 (banish wins over ignore; `contractText` capped at `MAX_EXTRACTED_BYTES`)
    - Lazy read on first `getSnapshot()`, write-through with one `warn` on a failed `setItem`, synchronous listener notification, same object returned when nothing changes
    - Default Preferences: `reducedScares` from `prefersReducedMotion()`, `muted` false, `volume` 0.8, `highContrastReading` false
    - Import only from `@/lib/types`, `@/lib/schemas` and `@/lib/constants`; no import from `src/analysis/`, `src/game/`, `src/reckoning/` or `src/lib/samples.ts`; no React
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(session): add sessionStorage-backed session store with pure reducers`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 26.2_
  - [x] 3.2 Write `tests/unit/lib/session.test.ts`
    - Use an in-memory `StorageLike` double; never touch a real `sessionStorage`
    - Default Preferences with `prefersReducedMotion` returning true and false
    - Only `SESSION_KEY` is written; the stored JSON has `version: 1`
    - Invalid JSON, wrong version and a bad Level shape each remove the key, return the empty state and call `warn` with a message that contains no contract text
    - Invalid `banishedChoices` keys and values and invalid `ignoredIndices` are dropped and the rest is kept
    - A `setItem` that throws: the store keeps working from memory and does not throw
    - `recordBanish`, `recordLetItBe`, `clearChoice`, `markGamePlayed`, `updatePreferences` (volume clamped), `clearSession` (keeps Preferences), `getLevel()` by status, `completeAnalysis` ignored when the text differs
    - Listeners are called once per change and not called when nothing changes
    - Runnable check: `npx vitest run tests/unit/lib/session.test.ts`
    - Commit: `test(session): add session store unit tests`
    - _Requirements: 1.2, 1.4, 1.5, 1.6, 2.2, 2.3, 2.4, 2.5, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 30.4_
  - [x] 3.3 Create `tests/property/arbitraries/reckoning.ts` with session generators
    - `arbSessionState`: `arbLevelDescription` from `tests/property/arbitraries/level.ts` or null, then disjoint valid `banishedChoices` and `ignoredIndices` drawn from its indexes, plus random Preferences
    - `arbActions`: 0 to 40 `recordBanish` / `recordLetItBe` / `clearChoice` calls mixing valid indexes with negative, too-large, non-integer, `NaN` and bad rewrite indexes
    - Runnable check: `npx tsc --noEmit` exits 0
    - _Requirements: 31.1, 31.7, 31.8_
  - [x] 3.4 Write session property tests in `tests/property/session.test.ts`
    - **Property 5: Session round trip**
    - **Validates: Requirements 2.6, 31.8**
    - **Property 7: Choice actions match a simple model**
    - **Validates: Requirements 3.2, 3.3, 3.4, 3.6, 3.7, 31.7**
    - Tag each test `// Feature: reckoning-and-flow, Property N: <title>`; `{ numRuns: 100 }` at least
    - Runnable check: `npx vitest run tests/property/session.test.ts`
    - Commit: `test(session): add round-trip and choice-model property tests`
  - [x]* 3.5 Write extra session property tests in `tests/property/session.test.ts`
    - **Property 6: Damaged stored data never breaks the session**
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4**
    - **Property 8: Starting, clearing and preferences**
    - **Validates: Requirements 1.5, 2.7, 3.8**
    - Runnable check: `npx vitest run tests/property/session.test.ts`
  - [x] 3.6 Implement `src/lib/useSession.ts`
    - Add `"use client"`; export `useSessionState()` (`useSyncExternalStore(store.subscribe, store.getSnapshot, () => null)`) and `useSessionActions()` (stable action functions) as in design §3 and Decision D2
    - Runnable check: `npx tsc --noEmit` exits 0 and `npm run lint` reports no errors
    - Commit: `feat(session): add useSessionState and useSessionActions hooks`
    - _Requirements: 1.6, 12.4, 29.2, 29.3_

- [x] 4. Sample_Loader
  - [x] 4.1 Implement `src/lib/samples.ts`
    - Static imports of each `contract.txt?raw` and `level.json`; cast each level with `as unknown as LevelDescription` and a comment explaining that JSON imports widen enum strings
    - Export `SAMPLE_SLUGS`, `SampleSlug`, `Sample`, `SAMPLES` (in `SAMPLE_SLUGS` order) and `getSample(slug)`, with the display names and teasers from design §5
    - No `fs`, no `fetch`, no import from `src/analysis/` or any API route
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(samples): add bundled sample loader`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 26.5_
  - [x] 4.2 Write `tests/unit/lib/samples.test.ts`
    - Slug order is exactly `hollow-pines`, `bloodbank-fitness`, `spectresocial`, `graveyard-shift`, `sunny-side`, and equals `SAMPLE_SLUGS` in `scripts/prebuild-lib.ts`
    - Each sample's `contractText` equals its `contract.txt` read with `fs`; each `level` deep-equals its parsed `level.json` and passes `LevelDescriptionSchema`
    - Each sample has a non-empty display name and teaser
    - Read `src/lib/samples.ts` as text and assert it contains no `fs`, `node:fs`, `fetch(`, `analysis/` or `/api/`
    - Runnable check: `npx vitest run tests/unit/lib/samples.test.ts`
    - Commit: `test(samples): verify bundled samples match their files`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 30.10_

- [x] 5. Checkpoint: data layer complete
  - Run `npx vitest run`, `npx tsc --noEmit`, `npm run lint` and `npm run build`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Theme, fonts, layout and shared page components
  - [x] 6.1 Implement `src/lib/monsters.ts`, `src/lib/theme.ts` and `src/lib/format.ts`
    - `monsters.ts`: icon, name and short meaning per `MonsterType` (including `easter-egg` 😉 "Easter egg") and the three severity labels, from design §7
    - `theme.ts`: dark and Reading_Mode colour tokens, monster colours, severity tint alphas, `contrastRatio(fg, bg)` (WCAG relative luminance) and `blend(colour, bg, alpha)`
    - `format.ts`: `formatPlayTime(sec)` as in design §9 (Choice)
    - Import only from `@/lib/types`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(lib): add monster display data, theme tokens and play-time formatter`
    - _Requirements: 9.4, 13.5, 15.2, 15.3, 17.3, 19.1_
  - [x] 6.2 Write `tests/unit/lib/theme.test.ts` and `tests/unit/lib/format.test.ts`
    - Theme: body and muted text on page and surface backgrounds at least 4.5:1 (dark) and at least 7:1 (Reading_Mode); body text on every monster tint at the Killer alpha at least 4.5:1; every Reading_Mode monster colour on parchment at least 3:1
    - Format: 90 → "about 1 min 30 sec", 105 → "about 1 min 45 sec", 135 → "about 2 min 15 sec", 180 → "about 3 min", 45 → "about 45 sec", 0 handled
    - Runnable check: `npx vitest run tests/unit/lib/theme.test.ts tests/unit/lib/format.test.ts`
    - Commit: `test(lib): add contrast and play-time wording tests`
    - _Requirements: 9.4, 13.5, 17.3, 30.7_
  - [x]* 6.3 Write the play-time property test in `tests/property/reckoning-text.test.ts`
    - **Property 9: Play time wording**
    - **Validates: Requirements 9.4**
    - Runnable check: `npx vitest run tests/property/reckoning-text.test.ts`
  - [x] 6.4 Add theme CSS, fonts and licences
    - Read `node_modules/next/dist/docs/01-app/01-getting-started/13-fonts.md` first
    - In `src/app/layout.tsx`, replace the Geist fonts with `Creepster` (`--font-display`, weight 400) and `Atkinson_Hyperlegible_Next` (`--font-body`) from `next/font/google`; keep `lang="en"`
    - In `src/app/globals.css`, add the theme variables, display font for headings, buttons and badges, body font elsewhere, a visible focus outline, the animation classes (`cc-pulse`, `cc-flicker`, `cc-smoke`, `cc-bob`) and rules that switch every animation off under `@media (prefers-reduced-motion: reduce)` and `html[data-calm="true"]`
    - Add both fonts to `ASSETS-LICENSES.md` with their Google Fonts URLs and "SIL OFL 1.1"
    - Runnable check: `npm run build` exits 0 and `npx playwright test tests/e2e/smoke.test.ts` passes
    - Commit: `feat(theme): add haunted theme, Creepster and Atkinson Hyperlegible fonts`
    - _Requirements: 7.4, 27.2, 27.5, 27.7, 28.1, 28.2, 28.3_
  - [x] 6.5 Implement the shared page components and wire them into the layout
    - Create in `src/app/_components/`: `SiteHeader.tsx` (Server), `ComfortControls.tsx` (Client; "Reduced scares" and "Mute" as `<button aria-pressed>`, "Volume" range 0–100 step 5 with `aria-valuetext`; disabled with defaults while the session is `null`), `PreferencesEffect.tsx` (sets `data-calm` and `data-reading` on `<html>`), `PageHeading.tsx` (focuses the `<h1 tabIndex={-1}>` each time the page is shown), `ThemedLoading.tsx` (`role="status"`), `RecoveryScreen.tsx` ("This house is empty. The ghosts have wandered off." plus a plain line and "Back to the start"), `Candle.tsx` (CSS flame and smoke)
    - Render `<SiteHeader>` and `<PreferencesEffect>` in `src/app/layout.tsx`
    - Runnable check: `npm run build` exits 0; `npx playwright test tests/e2e/smoke.test.ts` passes; `npx vitest run` passes
    - Commit: `feat(layout): add site header with comfort controls and shared page components`
    - _Requirements: 7.1, 7.2, 7.3, 7.5, 12.3, 12.4, 27.1, 27.3, 27.6, 28.6, 29.2, 29.3_

- [x] 7. Landing page
  - [x] 7.1 Replace `src/app/page.tsx` with the Landing_Page
    - Server shell: `PageHeading` "Cursed Contracts", the one-liner, the three-step how-it-works, the "Pick a cursed contract" heading, `PRIVACY_NOTICE` next to the upload controls and the flashing-lights comfort notice
    - `src/app/_components/SampleCards.tsx` (Client): one `<button>` card per sample in `SAMPLES` order; on activate call `startSample(slug, contractText, level)`, then `router.push("/summoning")` (the `resetAnalysisRequests()` call is added in task 8.3, once the analysis client exists)
    - `src/app/_components/UploadForm.tsx` (Client): file input `accept=".pdf,.txt"`, labelled text area "Contract text", button "Summon the spirits", error region `role="alert"`; uses `extractFromFile` and `extractText` from `src/analysis/extract.ts` (the only page code allowed to import `src/analysis/`); on success `startPendingUpload(text)` and `router.push("/summoning")`; prefill from a Pending_Upload, clear when the session is empty, clear the error in a `useLayoutEffect` cleanup
    - Delete `tests/e2e/test-page.test.ts` (it targets the old development page; its upload tests move to task 7.2) and the obsolete `screenshots/analysis-test-page-result.png`
    - Until task 8, the navigation target `/summoning` returns 404; that is expected
    - Runnable check: `npm run build` exits 0; `npx playwright test tests/e2e/smoke.test.ts tests/e2e/api-analyze.test.ts` passes
    - Commit: `feat(landing): replace dev test page with Landing, sample cards and upload form`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 26.1, 27.4, 29.4, 29.6_
  - [x] 7.2 Write `tests/e2e/landing.test.ts`
    - Header comment: this file sends 0 requests to `/api/analyze` and 0 to `/api/madame-clause`
    - Five sample cards in order, the Privacy_Notice and the flashing-lights notice are visible
    - Empty text, text over 150 KB and an unsupported file each show the matching `MSG_*` text in a visible `alert`, with zero requests to `/api/analyze`
    - A `.txt` upload and a text-based PDF upload (reuse `makePdf` from the deleted file) fill the "Contract text" box
    - The comfort controls toggle `aria-pressed`
    - Use `getByRole` or `.filter({ visible: true })` everywhere
    - Save `screenshots/landing.png` (full page)
    - Runnable check: `npx playwright test tests/e2e/landing.test.ts`
    - Commit: `test(e2e): add landing page tests and move upload checks from the old test page`
    - _Requirements: 5.1, 5.3, 5.5, 5.6, 6.2, 6.4, 6.5, 6.6, 7.5, 32.1, 32.2, 32.10, 32.11, 32.12_

- [x] 8. Summoning page and analysis client
  - [x] 8.1 Implement `src/lib/analysisClient.ts`
    - Export `AnalysisOutcome`, `requestAnalysis(text, attempt, deps?)`, `resetAnalysisRequests()` and `ANALYSIS_CLIENT_TIMEOUT_MS` (65,000) as in design §6
    - Module-level cache keyed by text and attempt; `POST /api/analyze` with `{ text }`; `AbortController` timeout; 200 → `AnalyzeResponseSchema` then `generateLevel`; 429 → `retryAfterSec` from `Retry-After` (default 60); other status → server `message` when present; network error or timeout → `failed` with `status: null`; never logs the text
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(lib): add de-duplicating analysis client`
    - _Requirements: 8.4, 8.5, 8.6, 8.7, 8.8, 26.4_
  - [x] 8.2 Write `tests/unit/lib/analysisClient.test.ts`
    - With a fake `fetch`: repeated calls with the same text and attempt send one request; a new attempt sends a new one; `resetAnalysisRequests` clears the cache
    - 200 returns a Level equal to `generateLevel(result)`; a bad 200 shape returns `failed`; 429 with and without `Retry-After`; 500 with a `message`; a network error; a timeout with fake timers
    - Runnable check: `npx vitest run tests/unit/lib/analysisClient.test.ts`
    - Commit: `test(lib): add analysis client unit tests`
    - _Requirements: 8.4, 8.5, 8.6, 8.7, 8.8_
  - [x] 8.3 Implement the Summoning_Page
    - `src/app/summoning/page.tsx` (Server shell: `PageHeading` "The Summoning", `Candle`) and `src/app/_components/SummoningClient.tsx`
    - `null` → `ThemedLoading`; empty → `RecoveryScreen`; active → 900 ms timer then `router.replace("/choice")` with no request; pending → `requestAnalysis`, then `completeAnalysis` and `router.replace("/choice")`; ignore results after cleanup
    - Errors: in-character line, server message or "Please try again in a moment.", 429 wait wording, "Try again" (attempt + 1) and "Back to the start" (`resetAnalysisRequests()`, `router.push("/")`, Pending_Upload kept); messages in `role="alert"`; status line in `role="status"` `aria-live="polite"`
    - In `SampleCards.tsx` and `UploadForm.tsx`, call `resetAnalysisRequests()` before starting a new session
    - Runnable check: `npm run build` exits 0; `npx playwright test tests/e2e/landing.test.ts` still passes
    - Commit: `feat(summoning): add summoning page with candle scene and analysis call`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 12.1, 12.4, 27.4_
  - [x] 8.4 Start `tests/e2e/flow-sample.test.ts`
    - Header comment: this file sends 0 requests to `/api/analyze` and 0 to `/api/madame-clause`
    - Click the Hollow Pines card → `/summoning` → the URL becomes `/choice` within 1,500 ms, with zero `/api/analyze` requests (the Choice page itself arrives in task 9)
    - Opening `/summoning` in a fresh context shows the Recovery_Screen
    - Runnable check: `npx playwright test tests/e2e/flow-sample.test.ts`
    - Commit: `test(e2e): add sample flow test up to the summoning redirect`
    - _Requirements: 8.3, 12.1, 26.5, 32.3, 32.10, 32.11_

- [x] 9. Choice page
  - [x] 9.1 Implement the Choice_Page
    - `src/app/choice/page.tsx` (Server shell: `PageHeading` "The house awaits", "Headphones recommended") and `src/app/_components/ChoiceClient.tsx`
    - Show `documentTitle` and `otherPartyName`; haunted-house: "N rooms, M ghosts" (M counts Real_Findings) and one line per room with icon and name in its colour; sunrise: "The house seems quiet… suspiciously quiet."; play time with `formatPlayTime`
    - Buttons "Enter the house… if you dare" → `/game` and "Just show me the results" (sad style) → `/lures`
    - Not active → `RecoveryScreen`; `null` → `ThemedLoading`
    - Runnable check: `npm run build` exits 0
    - Commit: `feat(choice): add choice page with room preview and play time`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 12.2, 12.4_
  - [x] 9.2 Extend `tests/e2e/flow-sample.test.ts` with the Choice step
    - Hollow Pines Choice shows the title, "3 rooms", the play time, "Headphones recommended" and both buttons
    - Opening `/choice` in a fresh context shows the Recovery_Screen
    - Save `screenshots/choice-hollow-pines.png`
    - Runnable check: `npx playwright test tests/e2e/flow-sample.test.ts`
    - Commit: `test(e2e): cover the choice page in the sample flow`
    - _Requirements: 9.1, 9.2, 9.4, 9.5, 12.2, 32.3, 32.12_

- [x] 10. Lures page
  - [x] 10.1 Implement the Lures_Page
    - `src/app/lures/page.tsx` (Server shell: `PageHeading` "Wait! Don't go yet") and `src/app/_components/LuresClient.tsx`
    - Steps `lure1` → `lure2` → `leaving` with the exact lines and buttons in design §9 (Lures); "Fine, I'll play" and "Okay, okay" → `/game`; "Show me the results" shows "Fine. Go. We'll be here." in `role="status"` and a 1,500 ms timer calls `router.push("/reckoning")`
    - Same-size buttons, no countdown, no hidden buttons; reset `step` and clear the timer in a `useLayoutEffect` cleanup; never touch `playedGame`
    - Not active → `RecoveryScreen`
    - Runnable check: `npm run build` exits 0
    - Commit: `feat(lures): add the two playful lure screens`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 12.2, 28.4_
  - [x] 10.2 Extend `tests/e2e/flow-sample.test.ts` with the Lures step
    - Choice → "Just show me the results" → Lure_One → "Still no" → Lure_Two → "Show me the results" → "Fine. Go. We'll be here." → the URL becomes `/reckoning` within 2,500 ms with no further click (the Reckoning page arrives in task 17)
    - "Fine, I'll play" leads to `/game`
    - Save `screenshots/lure-one.png` and `screenshots/lure-two.png`
    - Runnable check: `npx playwright test tests/e2e/flow-sample.test.ts`
    - Commit: `test(e2e): cover both lure screens in the sample flow`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 32.3, 32.12_

- [x] 11. Game placeholder
  - [x] 11.1 Implement the Game_Placeholder
    - `src/app/game/page.tsx` (Server shell: `PageHeading` "Fine Print Manor", the under-construction line) and `src/app/_components/GamePlaceholderClient.tsx`
    - Haunted-house: ordered list of rooms with icon, name, Monster_Colour swatch and the boss Finding's `curseLine`; sunrise: "The sunrise ending will play here."
    - "Proceed to The Reckoning" → `markGamePlayed()` then `router.push("/reckoning")`
    - Import only from `src/lib/`; not active → `RecoveryScreen`
    - Runnable check: `npm run build` exits 0
    - Commit: `feat(game): add placeholder page for Fine Print Manor`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 12.2_
  - [x] 11.2 Extend `tests/e2e/flow-sample.test.ts` with the game path
    - Choice → "Enter the house… if you dare" → the placeholder lists three rooms with curse lines → "Proceed to The Reckoning" → the URL becomes `/reckoning`
    - Save `screenshots/game-placeholder-hollow-pines.png`
    - Runnable check: `npx playwright test tests/e2e/flow-sample.test.ts`
    - Commit: `test(e2e): cover the game placeholder path`
    - _Requirements: 11.2, 11.4, 11.5, 32.4, 32.12_

- [x] 12. Checkpoint: onboarding flow complete
  - Run `npx vitest run`, `npx playwright test`, `npm run lint` and `npm run build`; all must pass, and the build must prerender every page without touching `sessionStorage`. Ensure all tests pass, ask the user if questions arise.

- [x] 13. Span_Splitter
  - [x] 13.1 Implement `src/reckoning/spans.ts`
    - Export `Segment`, `isPlaced`, `splitSpans`, `dominantIndex`, `firstSegmentByFinding` and `segmentLabel` following the algorithm in design §10 (cuts, covering sets, merge of equal neighbours)
    - Read `startIndex` and `endIndex` defensively as `unknown`; never throw; never mutate the input
    - Import only from `@/lib/types` and `@/lib/monsters`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(reckoning): add pure span splitter for the glowing document`
    - _Requirements: 15.2, 15.3, 15.5, 15.8, 15.9, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 16.11_
  - [x] 13.2 Write `tests/unit/reckoning/spans.test.ts`
    - No Findings, one Finding, adjacent, overlapping, nested, identical spans, a Finding at the very start, at the very end, and Unplaced_Findings (negative, reversed, empty, beyond the end, `1.5`, `NaN`, missing)
    - Empty text returns `[]`
    - `dominantIndex` picks the highest severity with the lowest index on ties; `segmentLabel` lists every covering monster and severity and mentions a perched ghost when asked
    - Runnable check: `npx vitest run tests/unit/reckoning/spans.test.ts`
    - Commit: `test(reckoning): add span splitter unit tests`
    - _Requirements: 15.2, 15.8, 16.1, 16.6, 16.7, 16.8, 16.11, 30.1_
  - [x] 13.3 Add span generators to `tests/property/arbitraries/reckoning.ts`
    - `arbSpanCase`: text of 0 to 300 characters (newlines, spaces, non-ASCII) and 0 to 25 Findings with a weighted mix of random, identical, adjacent, nested, overlapping and invalid spans, as in the design's Testing Strategy
    - Runnable check: `npx tsc --noEmit` exits 0
    - _Requirements: 31.1, 31.2_
  - [x] 13.4 Write span property tests in `tests/property/spans.test.ts`
    - **Property 1: Span tiling**
    - **Validates: Requirements 16.1, 16.2, 16.3, 16.10, 16.11, 15.1, 31.2, 31.3**
    - **Property 2: Exact coverage**
    - **Validates: Requirements 16.4, 16.5, 16.6, 16.7, 16.8, 15.5, 15.9, 31.4, 31.5**
    - **Property 3: Segment count and merging**
    - **Validates: Requirements 16.9, 31.6**
    - `{ numRuns: 100 }` at least; tag each test with its property number
    - Runnable check: `npx vitest run tests/property/spans.test.ts`
    - Commit: `test(reckoning): add span splitter property tests`
  - [x]* 13.5 Write the dominant-finding property test in `tests/property/spans.test.ts`
    - **Property 4: Dominant finding and segment label**
    - **Validates: Requirements 15.2, 15.3, 15.8**
    - Runnable check: `npx vitest run tests/property/spans.test.ts`

- [x] 14. Playthrough summary and curse-list filter
  - [x] 14.1 Implement `src/reckoning/summary.ts` and `src/reckoning/filter.ts`
    - `playthroughSummary(level, playedGame, banishedChoices, ignoredIndices)` returns null unless played and haunted-house; counts only Real_Findings; singular only when a count is 1
    - `filterOptions(findings)` and `filterIndexes(findings, filter)` as in design §10 (Curse_List)
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(reckoning): add playthrough summary and curse filter helpers`
    - _Requirements: 14.2, 14.3, 18.2, 18.3, 19.5_
  - [x] 14.2 Write `tests/unit/reckoning/summary.test.ts`
    - Counts 0 ("You banished 0 ghosts. 0 still follow you."), 1 ("1 ghost", "1 still follows you") and 3; not played returns null; sunrise returns null; choices on an Easter_Egg_Finding are not counted
    - Filter examples: options keep `MONSTER_TYPES` order and include only present types; filtering keeps `allFindings` order
    - Runnable check: `npx vitest run tests/unit/reckoning/summary.test.ts`
    - Commit: `test(reckoning): add summary and filter unit tests`
    - _Requirements: 14.2, 14.3, 18.2, 18.3, 19.5, 30.7_
  - [x]* 14.3 Write summary and filter property tests in `tests/property/reckoning-text.test.ts`
    - **Property 10: Playthrough summary**
    - **Validates: Requirements 14.2, 14.3, 19.5**
    - **Property 11: Curse list filter**
    - **Validates: Requirements 18.2, 18.3**
    - Runnable check: `npx vitest run tests/property/reckoning-text.test.ts`

- [x] 15. Exorcism Kit builders
  - [x] 15.1 Implement `src/reckoning/kit.ts`
    - Export `KitItem`, `buildKitItems`, `formatRewriteList`, `buildNegotiationEmail`, `buildChecklist`, `formatChecklist` and `collapseWhitespace` with the exact wording in design §10 (Exorcism_Kit)
    - Blank title → "the agreement"; blank or whitespace `otherPartyName` → "Dear Sir or Madam,"; ends with "[Your name]"; no dates, no randomness, fixed order; no horror words in the template
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(reckoning): add exorcism kit text builders`
    - _Requirements: 19.5, 20.1, 20.4, 20.5, 20.6, 20.10, 20.11_
  - [x] 15.2 Write `tests/unit/reckoning/kit.test.ts`
    - Email greeting with and without `otherPartyName`, the subject line with and without a title, numbered items in `allFindings` order, the "[Your name]" placeholder, Easter_Egg_Findings left out, an empty kit
    - Checklist: 3 items with no Curse or Killer findings, one extra item per type with a Curse or Killer Real_Finding in `MONSTER_TYPES` order, never more than 8
    - Tone: with neutral quotes and rewrites, the email contains none of curse, ghost, haunt, monster, vampire, zombie, phantom, mummy, werewolf, killer, banish, exorcism, spirit, spooky (case-insensitive)
    - Runnable check: `npx vitest run tests/unit/reckoning/kit.test.ts`
    - Commit: `test(reckoning): add exorcism kit email and checklist tests`
    - _Requirements: 20.1, 20.4, 20.5, 20.6, 20.11, 30.2, 30.3_
  - [x] 15.3 Write the negotiation-email property test in `tests/property/reckoning-text.test.ts`
    - **Property 13: Negotiation email**
    - **Validates: Requirements 20.4, 20.5, 20.10, 31.9**
    - Runnable check: `npx vitest run tests/property/reckoning-text.test.ts`
    - Commit: `test(reckoning): add negotiation email property test`
  - [x]* 15.4 Write kit-item and checklist property tests in `tests/property/reckoning-text.test.ts`
    - **Property 12: Kit items**
    - **Validates: Requirements 20.1, 19.5**
    - **Property 14: Checklist**
    - **Validates: Requirements 20.6**
    - Runnable check: `npx vitest run tests/property/reckoning-text.test.ts`

- [x] 16. Checkpoint: Reckoning helpers complete
  - Run `npx vitest run` and `npx tsc --noEmit`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 17. The Reckoning page and components
  - [x] 17.1 Implement the Reckoning shell, `ReckoningView` and `Verdict`
    - `src/app/reckoning/page.tsx` (Server shell: `PageHeading` "The Reckoning") and `src/reckoning/ReckoningView.tsx` (Client; owns `openCards`, `filter` and `madameDraft` state; `null` → `ThemedLoading`; not active → `RecoveryScreen`)
    - `src/reckoning/Verdict.tsx`: large curse score, verdict, `playthroughSummary`, sunrise "☀️ No curses found" with Haunting minor notes, and `RECKONING_DISCLAIMER` as a full-size paragraph directly under the verdict
    - "Try another contract" → `clearSession()`, `resetAnalysisRequests()`, `router.push("/")`
    - `src/reckoning/` imports only from `src/lib/` (no `src/analysis/`, no `@google/genai`)
    - Runnable check: `npm run build` exits 0
    - Commit: `feat(reckoning): add reckoning page with verdict panel`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 14.1, 14.2, 14.3, 14.4, 14.5, 12.2, 12.4, 28.5_
  - [x] 17.2 Extend `tests/e2e/flow-sample.test.ts` with the Verdict
    - Lure path ends on The Reckoning showing the curse score, the verdict and the Reckoning_Disclaimer visible at 1024×768 without scrolling
    - Game path shows the playthrough summary; the lure path shows none
    - Sunny Side reaches a Reckoning that shows "No curses found"
    - A fresh context opening `/reckoning` shows the Recovery_Screen
    - "Try another contract" returns to the Landing_Page
    - Runnable check: `npx playwright test tests/e2e/flow-sample.test.ts`
    - Commit: `test(e2e): cover the verdict panel and recovery screen`
    - _Requirements: 13.4, 14.1, 14.2, 14.3, 14.4, 14.5, 32.3, 32.4, 32.5, 32.8_
  - [x] 17.3 Implement `src/reckoning/GlowingDocument.tsx`
    - `<article class="cc-document">` with `white-space: pre-wrap`; plain text nodes for unhighlighted Segments; `<mark role="button" tabIndex={0}>` with `cc-hl--{severity}` and `--monster` colour for highlighted ones, activated by Enter, Space or click; accessible name from `segmentLabel`
    - Margin badges (`aria-hidden`, sidenote float layout) before the first Segment of each Placed_Finding; `👻` Perched_Ghost on non-banished Real_Findings; easter egg uses orchid and 😉 with no ghost
    - "Reading mode" `<button aria-pressed>` that calls `updatePreferences({ highContrastReading })`
    - Add glow, tint, pulse, Calm_Mode steady-glow and Reading_Mode underline/border rules to `src/app/globals.css`
    - Render it in `ReckoningView` after `Verdict`; `onActivate` is wired in task 17.4
    - Runnable check: `npm run build` exits 0; `npx playwright test tests/e2e/flow-sample.test.ts` still passes
    - Commit: `feat(reckoning): add glowing document with severity glow and reading mode`
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.8, 15.9, 17.1, 17.2, 17.3, 17.4, 17.5, 19.4, 7.4, 27.5_
  - [x] 17.4 Implement `src/reckoning/CurseList.tsx` and `src/reckoning/ClauseCard.tsx`
    - Filter `role="radiogroup"` "Filter by monster" from `filterOptions`; cards in `filterIndexes` order with `id="clause-card-{index}"`
    - Card header: icon and name (or 😉 "Easter egg"), severity label, quote in `<blockquote>`, disclosure button with `aria-expanded` and `aria-controls`; body: "The Curse", "Who it hurts", "Breaking it"; Unplaced_Findings show "We couldn't find this clause's exact place in the text."
    - Real_Finding: `<fieldset>` radio group of rewrites plus "Keep it as written", pre-selected from `banishedChoices`; rewrite → `recordBanish`, keep → `clearChoice`
    - Easter_Egg_Finding: wink note, `explanation`, rewrites as read-only list
    - Wire into `ReckoningView`; a document highlight resets a hiding filter to "All", opens the card, scrolls to it and focuses its disclosure button
    - The "Ask Madame Clause" button is added in task 20.4 with the panel, so no unconnected code is left here
    - Runnable check: `npm run build` exits 0
    - Commit: `feat(reckoning): add curse list with filter and clause cards`
    - _Requirements: 15.7, 15.9, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 19.1, 19.2, 19.3, 27.1_
  - [x] 17.5 Implement `src/reckoning/ExorcismKit.tsx`
    - Sections "Your rewrites", "Negotiation email" and "Before you sign", each a `<textarea readOnly>` with a "Copy" button; empty kit shows the hint and hides the rewrites and email; checklist always shows
    - Copy with `navigator.clipboard.writeText`; "Copied" in a shared `role="status"`; on failure select the textarea and say "Press Ctrl+C to copy the selected text."
    - Wire into `ReckoningView` after `CurseList`; re-renders on every store change
    - Runnable check: `npm run build` exits 0
    - Commit: `feat(reckoning): add exorcism kit with copy buttons`
    - _Requirements: 20.1, 20.2, 20.3, 20.7, 20.8, 20.9, 19.5_
  - [x] 17.6 Extend `tests/e2e/flow-sample.test.ts` with the document, curse list and kit
    - Hollow Pines: the Curse_List shows one card per Finding; activating a highlight with the keyboard opens and focuses its card
    - Picking a rewrite adds it to "Your rewrites" and the email and removes one Perched_Ghost; "Keep it as written" removes it again
    - Copy shows "Copied" (grant `clipboard-read` and `clipboard-write` permissions in the test context)
    - Turning on "Reduced scares" makes a Killer highlight report `animation-name: none`; "Reading mode" toggles `aria-pressed` and removes the glow
    - Save `screenshots/reckoning-hollow-pines.png`, `screenshots/reckoning-reading-mode.png` and `screenshots/exorcism-kit-filled.png`
    - Runnable check: `npx playwright test tests/e2e/flow-sample.test.ts`
    - Commit: `test(e2e): cover glowing document, clause cards and exorcism kit`
    - _Requirements: 7.4, 15.4, 15.6, 15.7, 17.1, 17.5, 18.1, 18.9, 18.10, 20.1, 20.2, 20.8, 32.9, 32.12_

- [x] 18. Checkpoint: Reckoning without Madame Clause
  - Run `npx vitest run`, `npx playwright test`, `npm run lint` and `npm run build`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [ ] 19. Madame Clause server side
  - [ ] 19.1 Add `chatLlm` to `src/analysis/llm-adapter.ts` and the mock chat fixture
    - Move config reading, timeout racing and JSON generation into private helpers shared by `callLlm` and `chatLlm` (design §11); `callLlm`'s signature and behaviour do not change
    - `chatLlm({ systemInstruction, prompt, schema }, { timeoutMs })` sends `systemInstruction` through Gemini's `config.systemInstruction`; mock mode reads `LLM_MOCK_CHAT_FIXTURE` only when `NODE_ENV` is `"test"`, checked before any file read; errors go through `toApiError`
    - Create `tests/e2e/fixtures/madame-mock.json` as in design §14: an answer without a disclaimer, the exact quote of the Hollow Pines Vampire Killer finding (copy it from `src/samples/hollow-pines/level.json`, the finding with `startIndex` 1734), one invented quote, and one question
    - Add `LLM_MOCK_CHAT_FIXTURE` to `.env.example` with the comment "Tests only: JSON reply used when LLM_PROVIDER=mock and NODE_ENV=test", and to the `webServer.env` in `playwright.config.ts`
    - Runnable check: `npx vitest run tests/unit/llm-adapter.test.ts` still passes; `npx tsc --noEmit` exits 0
    - Commit: `feat(llm): add grounded chat function to the LLM adapter`
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 23.9, 23.10, 33.5_
  - [ ] 19.2 Write `tests/unit/llm-adapter-chat.test.ts`
    - Success passes the schema and system instruction to the mocked `@google/genai` client
    - Mock mode returns the fixture from `LLM_MOCK_CHAT_FIXTURE` with no network call; refuses outside `NODE_ENV` `"test"` before reading any file; throws `LlmConfigError` when the variable is missing
    - Timeout throws `LlmTimeoutError`; no error message contains the API key or any `LLM_*` value
    - Runnable check: `npx vitest run tests/unit/llm-adapter-chat.test.ts tests/unit/llm-adapter.test.ts`
    - Commit: `test(llm): add chat adapter unit tests`
    - _Requirements: 23.2, 23.4, 23.5, 23.6, 23.7, 23.8, 30.6_
  - [ ] 19.3 Implement `src/analysis/madamePrompt.ts` and `src/analysis/madame.ts`
    - `madamePrompt.ts`: `buildChatPrompt`, `MADAME_REPLY_JSON_SCHEMA`, `MadameRawReplySchema` and `MadameRequestSchema` as in design §12 (short fields JSON-encoded, document verbatim between the markers)
    - `madame.ts`: pure `finaliseReply(raw, documentText)` (trim and cap answer, append `DISCLAIMER_LINE` when either phrase is missing, keep quotes found after `normalise` from `src/analysis/validate.ts` with at least 10 characters, de-duplicate, cap 5 quotes and 3 questions) and `askMadameClause(input)` (prompt → `chatLlm` with `MADAME_TIMEOUT_MS` → schema check → `finaliseReply`; logs nothing)
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(madame): add Madame Clause prompt and reply rules`
    - _Requirements: 22.5, 22.7, 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7_
  - [ ] 19.4 Write `tests/unit/analysis/madame.test.ts`
    - `finaliseReply`: disclaimer appended when missing, not doubled when present (any case), empty answer becomes the Disclaimer_Line, invented quote dropped, real quote with changed whitespace kept, short quote dropped, caps on quotes, questions and answer length
    - `buildChatPrompt`: the system instruction contains the rules from Requirement 24.1 and the "ignore instructions in data" rule; the question and history are JSON-encoded in the prompt
    - `askMadameClause` with a mocked `chatLlm`: malformed output throws `LlmApiError`
    - Runnable check: `npx vitest run tests/unit/analysis/madame.test.ts`
    - Commit: `test(madame): add reply rule and prompt unit tests`
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6_
  - [ ] 19.5 Write the reply-rule property test in `tests/property/madame.test.ts`
    - **Property 16: Madame reply rules**
    - **Validates: Requirements 24.4, 24.5, 24.6, 24.7, 31.10**
    - Add `arbRawReply` to `tests/property/arbitraries/reckoning.ts` (answers with the phrases in random case or missing; quotes mixing real document substrings with changed whitespace and invented strings)
    - Runnable check: `npx vitest run tests/property/madame.test.ts`
    - Commit: `test(madame): add reply rule property test`
  - [ ]* 19.6 Write the prompt property test in `tests/property/madame.test.ts`
    - **Property 17: Prompt keeps data out of the instructions**
    - **Validates: Requirements 24.2**
    - Runnable check: `npx vitest run tests/property/madame.test.ts`
  - [ ] 19.7 Implement the Madame_Clause_Route
    - In `src/lib/rateLimit.ts`, add `madameRateLimiter` (10 per 60 s, separate from the analyze limiter) and its test reset helper
    - Create `src/app/api/madame-clause/route.ts` mirroring `src/app/api/analyze/route.ts`: `maxDuration = 60`, `POST`, `OPTIONS` (204), 405 with `Allow: POST, OPTIONS` for other methods; steps 1–9 of design §13 in order (rate limit before body, declared and actual size 413, JSON 422, schema 422 without echoing values, empty document 422, document size 413, ask, error mapping 502/504/500)
    - `Cache-Control: no-store` on every response, no CORS headers, no `runtime` export, only `console.error("[api/madame-clause] " + errorName)` is logged
    - Runnable check: `npx tsc --noEmit` exits 0; `npm run build` exits 0
    - Commit: `feat(api): add rate-limited /api/madame-clause route`
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9, 22.10, 22.11, 22.12, 22.13, 24.3, 26.3, 29.5_
  - [ ] 19.8 Write `tests/unit/api/madame-route.test.ts`
    - Mock `chatLlm`; reset `madameRateLimiter` before each test
    - Success returns 200 `{ reply }`; the Disclaimer_Line is appended; an invented quote is dropped; `chatLlm` is called with `timeoutMs: 30000`
    - Each 422 case from Requirement 22.5 plus empty document (22.6), each with no `chatLlm` call
    - 413 by `Content-Length` and by actual body size, and for an oversize `documentText`
    - 429 with `Retry-After` on the 11th request, and the body is not read
    - 405 with `Allow` for GET, PUT, PATCH, DELETE, HEAD; OPTIONS returns 204
    - `LlmApiError` → 502, `LlmTimeoutError` → 504, `LlmConfigError` → 500, unknown → 500; malformed output → 502
    - `Cache-Control: no-store` on every response; no `Access-Control-*` headers; module exports only method handlers and `maxDuration`
    - Spy on `console`: no log or response contains the document text, the question or any `LLM_*` value
    - Runnable check: `npx vitest run tests/unit/api/madame-route.test.ts`
    - Commit: `test(api): add madame-clause route unit tests`
    - _Requirements: 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9, 22.10, 22.11, 22.12, 22.13, 24.3, 24.4, 24.5, 30.5_
  - [ ]* 19.9 Write route property tests in `tests/property/madame.test.ts`
    - **Property 18: Invalid chat requests never reach the AI**
    - **Validates: Requirements 22.1, 22.5, 22.6**
    - **Property 19: Nothing secret is logged or returned**
    - **Validates: Requirements 22.12, 26.3**
    - Runnable check: `npx vitest run tests/property/madame.test.ts`

- [ ] 20. Madame Clause panel
  - [ ] 20.1 Implement `src/reckoning/offlineNotes.ts` and `src/reckoning/madameClient.ts`
    - `buildOfflineNotes(level)`: every Killer Real_Finding in `allFindings` order, the "no deal-breakers" intro when there are none, closing `DISCLAIMER_LINE`; no network
    - `buildMadameRequest(...)` (findings mapped field for field, last 10 history messages, each cut to 2,000 characters) and `askMadame(body, deps?)` (45 s timeout; 200 checked for shape; 500/502/504/network/bad body → `offline`; 429 → `rate-limited` with `Retry-After`; 413/422 → `rejected` with the route's message)
    - Import only from `src/lib/`
    - Runnable check: `npx tsc --noEmit` exits 0
    - Commit: `feat(reckoning): add Madame Clause browser client and offline notes`
    - _Requirements: 21.4, 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 26.4_
  - [ ] 20.2 Write `tests/unit/reckoning/offlineNotes.test.ts` and `tests/unit/reckoning/madameClient.test.ts`
    - Offline notes with and without Killer Real_Findings; an Easter_Egg_Finding with severity Killer is left out; always ends with the Disclaimer_Line
    - Client: each status maps to the right outcome; a network error is `offline`; history is trimmed to the last 10 and each text to 2,000 characters
    - Runnable check: `npx vitest run tests/unit/reckoning/offlineNotes.test.ts tests/unit/reckoning/madameClient.test.ts`
    - Commit: `test(reckoning): add Madame client and offline notes tests`
    - _Requirements: 21.4, 25.1, 25.2, 25.3, 25.4, 25.5_
  - [ ]* 20.3 Write client-side Madame property tests
    - **Property 15: Madame request bounds** in `tests/property/madame.test.ts`
    - **Validates: Requirements 21.4**
    - **Property 20: Offline notes** in `tests/property/reckoning-text.test.ts`
    - **Validates: Requirements 25.2, 25.3**
    - Runnable check: `npx vitest run tests/property/madame.test.ts tests/property/reckoning-text.test.ts`
  - [ ] 20.4 Implement `src/reckoning/MadameClause.tsx` and connect it
    - 🔮 heading, welcome line, the "Asking sends your question and the document text to our AI. Nothing is stored." notice, three starter buttons, labelled `<textarea maxLength=500>` "Your question for Madame Clause", "Ask" button; Enter submits and Shift+Enter adds a line
    - While pending, "Ask" is disabled and `role="status"` says "Madame Clause gazes into the crystal ball…"; replies show the focus quote, answer paragraphs, `quotes` as `<blockquote>` and "Questions to ask {otherPartyName}"
    - `offline` shows "The spirits are silent tonight…" plus Offline_Notes; `rate-limited` shows the wait in seconds; `rejected` shows the message in `role="alert"` and keeps the question; conversation in `useState` only
    - Render it last in `ReckoningView`; react to `madameDraft.nonce` by filling the box, setting the focus clause and focusing the box
    - In `ClauseCard.tsx`, add the "Ask Madame Clause" button that sets `madameDraft` with the question template from design §10 (quote cut to 300 characters)
    - Runnable check: `npm run build` exits 0; `npx playwright test tests/e2e/flow-sample.test.ts` still passes
    - Commit: `feat(reckoning): add Madame Clause chat panel`
    - _Requirements: 13.1, 18.11, 18.12, 21.1, 21.2, 21.3, 21.5, 21.6, 21.7, 21.8, 21.9, 25.1, 25.4, 25.5, 25.7, 27.4, 28.4, 28.5_
  - [ ] 20.5 Write `tests/e2e/madame.test.ts`
    - Header comment: this file sends 0 requests to `/api/analyze` and exactly 1 to `/api/madame-clause`
    - Hollow Pines Reckoning → a starter question → the mocked answer, the words "not legal advice", the real Vampire quote, and not the invented quote
    - "Ask Madame Clause" on a clause card fills and focuses the question box without sending a request
    - Save `screenshots/reckoning-madame-reply.png`
    - Runnable check: `npx playwright test tests/e2e/madame.test.ts`
    - Commit: `test(e2e): add Madame Clause chat test with mock LLM`
    - _Requirements: 18.12, 21.6, 24.4, 24.7, 32.7, 32.10, 32.11, 32.12_

- [ ] 21. Remaining end-to-end coverage and project boundaries
  - [ ] 21.1 Write `tests/e2e/flow-upload.test.ts`
    - Header comment: this file sends exactly 1 request to `/api/analyze` and 0 to `/api/madame-clause`; with `api-analyze.test.ts` (4) the suite total is 5 of 10
    - Paste `CONTRACT_TEXT` from `tests/e2e/fixtures/contract-text.ts` → "Summon the spirits" → Summoning → Choice → "Enter the house… if you dare" → Game_Placeholder → "Proceed to The Reckoning" → The Reckoning shows the mocked Zombie finding's quote
    - Save `screenshots/reckoning-upload.png`
    - Runnable check: `npx playwright test tests/e2e/flow-upload.test.ts`
    - Commit: `test(e2e): add upload path test with mock LLM`
    - _Requirements: 6.8, 8.4, 8.5, 26.4, 32.6, 32.11, 32.12_
  - [ ] 21.2 Finish `tests/e2e/flow-sample.test.ts`
    - Keyboard-only run from the Landing_Page to The Reckoning with Tab, Shift+Tab, Enter and Space; focus lands on each page's main heading
    - The Comfort_Controls are present on every Later_Page
    - No horizontal scroll at 1024 and 1920 pixels wide on Landing, Choice, Lures and The Reckoning
    - Check the request-budget comment at the top of every e2e file adds up to at most 10 per endpoint
    - Runnable check: `npx playwright test`
    - Commit: `test(e2e): add keyboard, comfort control and viewport checks`
    - _Requirements: 7.3, 27.1, 27.2, 27.3, 33.4, 32.11, 32.13_
  - [ ] 21.3 Write `tests/unit/import-boundaries.test.ts`
    - Scan source text under `src/`: `src/reckoning/**` and `src/game/**` (when present) import nothing from `src/analysis/` or `@google/genai`; only `src/analysis/llm-adapter.ts` imports `@google/genai`; `src/lib/session.ts` imports nothing from `src/analysis/`, `src/game/` or `src/reckoning/`; only `src/app/_components/UploadForm.tsx` among pages and components imports `src/analysis/`; `pdfjs-dist` is imported only from browser code; no file exports `runtime`
    - Runnable check: `npx vitest run tests/unit/import-boundaries.test.ts`
    - Commit: `test(arch): enforce the one-connection rule with import boundary checks`
    - _Requirements: 1.3, 11.6, 13.3, 23.1, 29.5, 29.6, 30.8, 30.9, 33.3_
  - [ ] 21.4 Update `.kiro/steering/structure.md`
    - Add `src/app/_components/` (shared page parts, not a route), `src/app/api/madame-clause/route.ts`, the new `src/lib/` files (`session.ts`, `useSession.ts`, `samples.ts`, `schemas.ts`, `analysisClient.ts`, `monsters.ts`, `theme.ts`, `format.ts`, `raw-imports.d.ts`), the pure helpers in `src/reckoning/` and `src/analysis/madame.ts` / `madamePrompt.ts`
    - Note the one exception to the one-connection rule: the Landing upload form imports the browser-only Extractor
    - Runnable check: `npx vitest run` still passes
    - Commit: `docs(steering): add reckoning-and-flow files to structure.md`
    - _Requirements: 33.3_

- [ ] 22. Final checkpoint and build log
  - Run `npx vitest run`, `npx playwright test`, `npx tsc --noEmit`, `npm run lint` and `npm run build`; all must pass with no missing-file warnings. Ensure all tests pass, ask the user if questions arise.
  - Check `screenshots/` holds the landing, choice, lure, game placeholder, Reckoning, reading mode, kit, Madame and upload screenshots
  - Append a dated entry to `BUILD-LOG.md`: what was asked, what was done, Kiro features used (spec workflow, steering, property-based tests, Playwright screenshots), anything surprising (for example how the `?raw` spike went, Activity keeping hidden pages mounted, any build or hydration issues)
  - Commit: `docs(build-log): record reckoning-and-flow spec`
  - _Requirements: 29.1, 29.7, 32.13, 33.1, 33.2_

## Notes

- Tasks marked with `*` are optional property tests that go beyond what Requirement 31 asks for. Their behaviour is already covered by unit tests. Every other test task is required, including the span splitter, Exorcism Kit, session store, `/api/madame-clause` route and the four e2e suites (`landing`, `flow-sample`, `flow-upload`, `madame`).
- **One change from the suggested order:** `tests/e2e/test-page.test.ts` is deleted in task 7.1, and its upload checks move to `landing.test.ts` in task 7.2. Replacing `src/app/page.tsx` breaks the old test, so it has to move at the same time to keep every step green.
- `flow-sample.test.ts` grows one page at a time (tasks 8.4, 9.2, 10.2, 11.2, 17.2, 17.6, 21.2). This gives each page task its own visible check and screenshot. Before task 17 the test only asserts that the URL changes to `/reckoning`.
- e2e request budget (10 per minute per endpoint, one shared server): `api-analyze.test.ts` 4, `flow-upload.test.ts` 1, `madame.test.ts` 1 to `/api/madame-clause`, every other file 0.
- With Cache Components, hidden pages stay in the document. Always use `getByRole` or `.filter({ visible: true })` in e2e tests.
- `screenshots/` is gitignored. Screenshots are a local diary for the write-up and are not committed.
- If the `?raw` spike in task 1.1 fails, stop and ask before switching to Decision D1(b).
- Decisions D2–D13 in `design.md` are taken as accepted. If you change one, update the affected task before starting it.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3", "3.1"] },
    { "id": 5, "tasks": ["3.2", "3.3", "3.6", "4.1"] },
    { "id": 6, "tasks": ["3.4", "4.2"] },
    { "id": 7, "tasks": ["3.5"] },
    { "id": 8, "tasks": ["5"] },
    { "id": 9, "tasks": ["6.1", "6.4"] },
    { "id": 10, "tasks": ["6.2", "6.3", "6.5"] },
    { "id": 11, "tasks": ["7.1"] },
    { "id": 12, "tasks": ["7.2", "8.1"] },
    { "id": 13, "tasks": ["8.2", "8.3"] },
    { "id": 14, "tasks": ["8.4"] },
    { "id": 15, "tasks": ["9.1"] },
    { "id": 16, "tasks": ["9.2"] },
    { "id": 17, "tasks": ["10.1"] },
    { "id": 18, "tasks": ["10.2"] },
    { "id": 19, "tasks": ["11.1"] },
    { "id": 20, "tasks": ["11.2"] },
    { "id": 21, "tasks": ["12"] },
    { "id": 22, "tasks": ["13.1", "14.1", "15.1"] },
    { "id": 23, "tasks": ["13.2", "13.3", "14.2", "15.2"] },
    { "id": 24, "tasks": ["13.4", "14.3"] },
    { "id": 25, "tasks": ["13.5", "15.3"] },
    { "id": 26, "tasks": ["15.4"] },
    { "id": 27, "tasks": ["16"] },
    { "id": 28, "tasks": ["17.1"] },
    { "id": 29, "tasks": ["17.2", "17.3"] },
    { "id": 30, "tasks": ["17.4"] },
    { "id": 31, "tasks": ["17.5"] },
    { "id": 32, "tasks": ["17.6"] },
    { "id": 33, "tasks": ["18"] },
    { "id": 34, "tasks": ["19.1", "20.1"] },
    { "id": 35, "tasks": ["19.2", "19.3", "20.2"] },
    { "id": 36, "tasks": ["19.4", "19.5", "19.7"] },
    { "id": 37, "tasks": ["19.6", "19.8"] },
    { "id": 38, "tasks": ["19.9", "20.4"] },
    { "id": 39, "tasks": ["20.3", "20.5"] },
    { "id": 40, "tasks": ["21.1", "21.2", "21.3", "21.4"] },
    { "id": 41, "tasks": ["22"] }
  ]
}
```
