# Requirements Document

## Introduction

This spec builds everything a player sees except the 3D house. It covers the browser session that carries a contract from page to page, the loader for the five sample contracts, the onboarding pages (Landing, Summoning, Choice, Lures), a placeholder for the future 3D game page, and the final screen, The Reckoning, with its Verdict, Glowing Document, Curse List, Exorcism Kit and the Madame Clause chat.

The flow is:

```
/ (Landing) → /summoning → /choice ─┬─ "Enter the house… if you dare" → /game (placeholder) → /reckoning
                                    └─ "Just show me the results" → /lures (Lure 1 → Lure 2) → /reckoning
```

The game and The Reckoning read only a `LevelDescription` (from `src/lib/types.ts`) plus the player's choices. Both are kept in the browser's `sessionStorage`. The uploaded document never leaves the browser except as plain text sent to `POST /api/analyze` (once) and to `POST /api/madame-clause` (once per question). The server stores nothing.

Scope in this spec:

- `src/lib/session.ts`: the shared browser session (contract text, level, choices, comfort preferences).
- `src/lib/samples.ts`: the sample loader (zero AI calls, bundles cleanly on Vercel).
- Pages in `src/app/`: `/`, `/summoning`, `/choice`, `/lures`, `/game` (placeholder), `/reckoning`.
- Components in `src/reckoning/`: `Verdict.tsx`, `GlowingDocument.tsx`, `CurseList.tsx`, `ClauseCard.tsx`, `ExorcismKit.tsx`, `MadameClause.tsx`, plus pure helper modules for span splitting and Exorcism Kit text.
- `src/app/api/madame-clause/route.ts` and a new grounded-chat function in `src/analysis/llm-adapter.ts`.
- Unit, property-based and end-to-end tests, and updates to existing tests that target the old development page at `/`.

Out of scope: the 3D Fine Print Manor game (a later spec replaces the `/game` placeholder), the sunrise 3D scene, sound playback, voiced ghosts, the Amazon Bedrock provider, PDF export of the Exorcism Kit, shareable images, and mobile support.

### Assumptions and discrepancies with existing code

1. **The current `/` page is a development test page.** `src/app/page.tsx` is a bare analysis test page that dumps JSON. This spec replaces it with the real Landing page. `tests/e2e/test-page.test.ts` targets that test page, so its upload-validation tests (empty text, over 150 KB, unsupported file, `.txt` upload, PDF upload) move to the new Landing page, and the JSON-dump test is replaced by the upload-path flow test. `screenshots/analysis-test-page-result.png` becomes obsolete.
2. **`/api/analyze` returns an `AnalysisResult`, not a `LevelDescription`.** The Summoning page turns the `AnalysisResult` into a `LevelDescription` in the browser by calling `generateLevel` from `src/level/generate.ts`. That function is pure and makes no AI call. The API route is not changed.
3. **Sample slug list.** `SAMPLE_SLUGS` lives in `scripts/prebuild-lib.ts`, which imports Node's `fs`. Browser code must not import it. `src/lib/samples.ts` keeps its own slug list, and a unit test checks that the two lists match.
4. **Bundling `contract.txt`.** Next.js (Turbopack) imports `.json` files natively but has no built-in loader for `.txt`. Reading files with `fs.readFile` at run time is fragile on Vercel serverless because the file may not be traced into the deployment. The Sample_Loader therefore must get every sample's text and level through static imports (for example a generated TypeScript module checked by a test). The design picks the exact method.
5. **Mock LLM fixture.** The test-only `"mock"` provider reads one fixture from `LLM_MOCK_FIXTURE`, which holds an analysis response. The chat needs a different response shape, so this spec adds `LLM_MOCK_CHAT_FIXTURE` for the chat function. `playwright.config.ts` sets both. The rule that `"mock"` works only when `NODE_ENV` is `"test"` stays.
6. **Madame Clause needs the document text.** The server stores nothing between requests, so each question sends the document text from the browser. The Landing privacy notice ("Only its text is sent for analysis.") stays true for analysis. The Madame Clause panel shows its own short notice saying the question and document text are sent to the AI and not stored.
7. **Choosing a rewrite on The Reckoning banishes the ghost (decision for the user).** The session has one place for rewrite choices, `banishedChoices`. This spec makes a rewrite picked on The Reckoning write to `banishedChoices` too, so the ghost leaves its perch and the Exorcism Kit updates. The playthrough summary ("You banished 3 ghosts. 2 still follow you.") is therefore live and changes as the player fixes clauses on The Reckoning. The alternative is a separate snapshot of the game-time counts, which adds a field.
8. **Perched ghosts (decision for the user).** The design brief says ghosts the player "let be" perch on their clauses. The request says "un-banished" clauses. This spec follows the request: every Real_Finding that is not banished shows a Perched_Ghost, including when the player skipped the game.
9. **Easter egg and the Exorcism Kit (decision for the user).** The SpectreSocial firstborn clause is a joke. This spec shows its rewrites as read-only text on its Clause_Card and leaves it out of the Exorcism Kit and the negotiation email, so the email stays serious.
10. **No React testing library is installed.** `tech.md` forbids new libraries without justification. Logic that needs testing (span splitting, Exorcism Kit text, duration and summary wording, session helpers, the chat route) lives in pure functions tested with Vitest. Rendered behaviour is tested with Playwright. Vitest already has `jsdom` and `@vitejs/plugin-react`, so a component test can render with `react-dom/client` if one is ever needed.
11. **Cache Components keep hidden pages mounted.** With `cacheComponents: true`, Next.js hides the previous page with React `<Activity>` instead of unmounting it. Hidden pages stay in the document with `display: none`. Two consequences: session consumers must update when the session changes, and E2E tests must use visibility-aware locators (`getByRole`, or `.filter({ visible: true })`).
12. **Browser-only reads under Cache Components.** `next build` prerenders Client Components. Any component that reads `sessionStorage` or `window` must do so only in the browser, inside a `<Suspense>` boundary or an equivalent client-only pattern, so the build does not fail and the static shell renders a themed fallback. React 19.3's `use(browser())` (documented in `node_modules/next/dist/docs/01-app/02-guides/single-page-applications.md`) is one option; the design picks the pattern.
13. **Sunny Side has no findings.** `src/samples/sunny-side/level.json` has an empty `allFindings` list, so its Reckoning shows the "No curses found" celebration with no Haunting notes.
14. **Chosen limits for the chat route.** The request gives no numbers. This spec uses: 10 requests per 60 seconds per IP (a limiter separate from `/api/analyze`), a question of 1 to 500 characters, at most 10 earlier messages of at most 2,000 characters each, and a 30-second AI timeout. The user may change these.
15. **Fonts are assets.** The two Google fonts loaded through `next/font/google` are self-hosted at build time. `horror-design.md` requires every font in `ASSETS-LICENSES.md`, so both fonts get an entry.
16. **Volume is stored but unused here.** This spec plays no sound. It stores `muted` and `volume` so the game spec can read them.

## Glossary

- **App**: The Cursed Contracts Next.js application.
- **Session_Store**: The module `src/lib/session.ts`. It reads, validates, writes and publishes changes to the Session_State.
- **Session_State**: The data for the current browser tab: `contractText`, `level`, `sampleSlug`, `playedGame`, `banishedChoices`, `ignoredIndices` and `preferences`.
- **Session_Key**: The single `sessionStorage` key under which the Session_Store saves the Session_State as JSON, including a schema version number.
- **Preferences**: The comfort settings inside the Session_State: `reducedScares` (boolean), `muted` (boolean), `volume` (number from 0 to 1) and `highContrastReading` (boolean).
- **Level**: A `LevelDescription` object as defined in `src/lib/types.ts`.
- **Finding**: The `Finding` type from `src/lib/types.ts`.
- **Finding_Index**: The position (starting at 0) of a Finding in `level.allFindings`.
- **Real_Finding**: A Finding whose `monsterType` is not `"easter-egg"`.
- **Easter_Egg_Finding**: A Finding whose `monsterType` is `"easter-egg"`.
- **Banished_Finding**: A Finding whose Finding_Index is a key of `banishedChoices`. The value is the chosen index into that Finding's `rewrites`.
- **Following_Finding**: A Finding whose Finding_Index is in `ignoredIndices` (the player chose "Let it be").
- **Pending_Upload**: A Session_State that has `contractText` but no `level` yet, waiting for analysis.
- **Active_Session**: A Session_State that has both `contractText` and a valid `level`.
- **Sample_Loader**: The module `src/lib/samples.ts`.
- **Sample**: One of the five sample contracts, identified by a Sample_Slug: `hollow-pines`, `bloodbank-fitness`, `spectresocial`, `graveyard-shift`, `sunny-side`.
- **Extractor**: The existing browser-side functions `extractFromFile` and `extractText` in `src/analysis/extract.ts`.
- **Landing_Page**: The page at `/` (`src/app/page.tsx`).
- **Summoning_Page**: The page at `/summoning`.
- **Choice_Page**: The page at `/choice`.
- **Lures_Page**: The page at `/lures`, showing Lure_One and then Lure_Two.
- **Lure_One**: The first lure screen: "You came all the way to a haunted house… to read a table?"
- **Lure_Two**: The second lure screen: "It's two minutes. The ghosts are mostly friendly. Mostly."
- **Game_Placeholder**: The temporary page at `/game` that a later spec replaces with Fine Print Manor.
- **Reckoning_Page**: The page at `/reckoning` (`src/app/reckoning/page.tsx`).
- **Later_Page**: Any of Summoning_Page, Choice_Page, Lures_Page, Game_Placeholder or Reckoning_Page.
- **Recovery_Screen**: A themed message with a button back to the Landing_Page, shown when a Later_Page cannot find the Session_State it needs.
- **Comfort_Controls**: The shared controls for reduced scares, mute and volume.
- **Calm_Mode**: The state in which the browser reports `prefers-reduced-motion: reduce` or `preferences.reducedScares` is true.
- **Verdict_Panel**: The component `src/reckoning/Verdict.tsx`.
- **Glowing_Document**: The component `src/reckoning/GlowingDocument.tsx`.
- **Span_Splitter**: A pure function in `src/reckoning/` that splits `contractText` into Segments using the Findings' `startIndex` and `endIndex`.
- **Segment**: One piece of the Span_Splitter output: a start position, an end position, the text between them, and the list of Finding_Indexes whose span covers that piece.
- **Placed_Finding**: A Finding whose `startIndex` and `endIndex` are integers with `0 <= startIndex < endIndex <= contractText.length`.
- **Unplaced_Finding**: A Finding that is not a Placed_Finding.
- **Dominant_Finding**: For a Segment covered by more than one Finding, the covering Finding with the highest Severity, with ties broken by the lowest Finding_Index.
- **Perched_Ghost**: A small ghost marker shown on a Real_Finding's text in the Glowing_Document when that Real_Finding is not a Banished_Finding.
- **Reading_Mode**: The high-contrast display of the Glowing_Document controlled by `preferences.highContrastReading`.
- **Curse_List**: The component `src/reckoning/CurseList.tsx`.
- **Clause_Card**: The component `src/reckoning/ClauseCard.tsx`, one per Finding.
- **Exorcism_Kit**: The component `src/reckoning/ExorcismKit.tsx`.
- **Kit_Builder**: Pure functions in `src/reckoning/` that build the Exorcism_Kit's rewrite list, negotiation email and checklist as plain text.
- **Madame_Clause_Panel**: The component `src/reckoning/MadameClause.tsx`.
- **Madame_Clause_Route**: The route handler `src/app/api/madame-clause/route.ts`.
- **LLM_Adapter**: The module `src/analysis/llm-adapter.ts`, the only module allowed to import `@google/genai` (contract-analysis Requirement 4.1).
- **Chat_Function**: The new grounded-chat function exported by the LLM_Adapter.
- **Madame_Reply**: The JSON object the Madame_Clause_Route returns on success: `answer` (string), `quotes` (list of strings) and `questionsForOtherParty` (list of strings).
- **Disclaimer_Line**: The fixed in-character sentence "Remember, dearie: I am a fortune teller, not a lawyer, and this is not legal advice."
- **Offline_Notes**: The in-character fallback the Madame_Clause_Panel shows when the AI cannot answer. It lists the Killer Real_Findings from the Level without any network call.
- **Reckoning_Disclaimer**: The exact text "Not legal advice. For serious contracts, ask a qualified professional."
- **Privacy_Notice**: The exact text "Your file never leaves your device. Only its text is sent for analysis."
- **Monster_Colour**: The colour for each Monster_Type from `horror-design.md`: Vampire blood red, Zombie sickly green, Phantom cold blue, Mummy bone white, Werewolf moon silver. Easter_Egg_Findings use one extra colour distinct from those five.

## Requirements

### Requirement 1: Session state shape

**User Story:** As a developer of the game and The Reckoning, I want one typed session object for the current tab, so that every page reads the same contract, level and choices.

#### Acceptance Criteria

1. THE Session_Store SHALL export a Session_State type with the fields `contractText` (string), `level` (Level or null), `sampleSlug` (Sample_Slug or null), `playedGame` (boolean), `banishedChoices` (a record from Finding_Index to rewrite index), `ignoredIndices` (list of Finding_Indexes) and `preferences` (Preferences).
2. THE Session_Store SHALL save the Session_State in `sessionStorage` under the Session_Key only, and SHALL keep no copy in `localStorage`, cookies or on the server.
3. THE Session_Store SHALL import types only from `src/lib/types.ts` and SHALL contain no import from `src/analysis/`, `src/game/` or `src/reckoning/`.
4. WHEN no Session_State exists, THE Session_Store SHALL return default Preferences with `reducedScares` equal to whether the browser reports `prefers-reduced-motion: reduce`, `muted` false, `volume` 0.8 and `highContrastReading` false.
5. WHEN a Sample or a Pending_Upload starts a new session, THE Session_Store SHALL set `playedGame` to false, `banishedChoices` to an empty record and `ignoredIndices` to an empty list, and SHALL keep the existing Preferences.
6. WHEN the Session_State changes, THE Session_Store SHALL notify every subscribed component in the same tab, so that a page kept mounted by Cache Components shows the new values when it becomes visible.

### Requirement 2: Session persistence and damaged data

**User Story:** As a player, I want a damaged or missing session to send me back to the start kindly, so that the app never crashes on a bad tab state.

#### Acceptance Criteria

1. WHEN the Session_Store reads the Session_Key, THE Session_Store SHALL validate the stored value against the Session_State schema, including the schema version number and the shape of the Level.
2. IF the stored value is not valid JSON, fails schema validation or has a different schema version, THEN THE Session_Store SHALL remove the Session_Key, return the state "no session" and log a warning that contains no contract text.
3. IF `banishedChoices` contains a key that is not a valid Finding_Index, or a value that is not a valid index into that Finding's `rewrites`, THEN THE Session_Store SHALL drop that entry and keep the rest of the Session_State.
4. IF `ignoredIndices` contains a value that is not a valid Finding_Index, THEN THE Session_Store SHALL drop that value and keep the rest of the Session_State.
5. IF writing to `sessionStorage` throws (storage full or disabled), THEN THE Session_Store SHALL keep the Session_State in memory for the current page load and SHALL continue without throwing.
6. FOR ALL valid Session_States, writing then reading through the Session_Store SHALL return a deep-equal Session_State (round trip).
7. THE Session_Store SHALL export a function that clears the contract, Level and choices and keeps the Preferences.

### Requirement 3: Session contract for the game spec

**User Story:** As the developer of the future 3D game, I want stable functions to record the player's choices, so that I can build Fine Print Manor without changing the session format.

#### Acceptance Criteria

1. THE Session_Store SHALL export a function that returns the current Level, or null when there is no Active_Session.
2. THE Session_Store SHALL export a function `recordBanish(findingIndex, rewriteIndex)` that adds the entry to `banishedChoices` and removes `findingIndex` from `ignoredIndices`.
3. THE Session_Store SHALL export a function `recordLetItBe(findingIndex)` that adds `findingIndex` to `ignoredIndices` once and removes it from `banishedChoices`.
4. THE Session_Store SHALL export a function `clearChoice(findingIndex)` that removes `findingIndex` from both `banishedChoices` and `ignoredIndices`.
5. THE Session_Store SHALL export a function `markGamePlayed()` that sets `playedGame` to true.
6. IF `recordBanish` or `recordLetItBe` receives an index that is not valid for the current Level, THEN THE Session_Store SHALL leave the Session_State unchanged and SHALL NOT throw.
7. FOR ALL sequences of `recordBanish`, `recordLetItBe` and `clearChoice` calls, THE Session_Store SHALL keep no Finding_Index in both `banishedChoices` and `ignoredIndices` at the same time.
8. THE Session_Store SHALL export a function that updates one or more Preferences and keeps the other fields of the Session_State unchanged.

### Requirement 4: Sample loader

**User Story:** As a judge, I want the five samples to load instantly with the AI service offline, so that the demo always works.

#### Acceptance Criteria

1. THE Sample_Loader SHALL export the list of the five Sample_Slugs in this order: `hollow-pines`, `bloodbank-fitness`, `spectresocial`, `graveyard-shift`, `sunny-side`.
2. THE Sample_Loader SHALL export, for each Sample, a display name, a one-line teaser, the full text of `src/samples/{slug}/contract.txt` and the Level from `src/samples/{slug}/level.json`.
3. THE Sample_Loader SHALL obtain every Sample's contract text and Level through static imports resolved at build time, and SHALL make no `fs` call and no network request at run time.
4. THE Sample_Loader SHALL make no call to the LLM_Adapter or to any API route.
5. THE unit test suite SHALL verify that the Sample_Loader's slug list equals `SAMPLE_SLUGS` in `scripts/prebuild-lib.ts`.
6. THE unit test suite SHALL verify that each Sample's contract text from the Sample_Loader equals the content of its `contract.txt` file, and that each Sample's Level deep-equals its `level.json` file.
7. WHEN `npm run build` runs, THE App SHALL build without warnings about untraced or missing sample files.

### Requirement 5: Landing page content and samples

**User Story:** As a first-time visitor, I want to understand the app and pick a sample in one click, so that I can start playing straight away.

#### Acceptance Criteria

1. THE Landing_Page SHALL show the title "Cursed Contracts" and the one-liner "Every bad clause is a ghost. Fix it, or it haunts you forever."
2. THE Landing_Page SHALL show a three-step "how it works" section: pick or bring a contract, face its ghosts, get The Reckoning.
3. THE Landing_Page SHALL show a section titled "Pick a cursed contract" with one card per Sample, in Sample_Loader order, each showing the Sample's display name and teaser.
4. WHEN the player activates a Sample card, THE Landing_Page SHALL start a new session with that Sample's contract text, Level and Sample_Slug, and SHALL navigate to the Summoning_Page.
5. THE Landing_Page SHALL show the Privacy_Notice next to the upload controls.
6. THE Landing_Page SHALL show a comfort notice that the house contains flashing lights and sudden sounds, and that reduced scares can be turned on.
7. THE Landing_Page SHALL show the Comfort_Controls.

### Requirement 6: Bring your own contract

**User Story:** As a person with my own contract, I want to upload a PDF or text file or paste the text, so that the app can analyse the document I am about to sign.

#### Acceptance Criteria

1. THE Landing_Page SHALL provide a file input that accepts `.pdf` and `.txt` files, a text area for pasted text, and a button that starts the analysis.
2. WHEN the player selects a file, THE Landing_Page SHALL extract its text in the browser with the Extractor and SHALL place the extracted text in the text area.
3. WHEN the player starts the analysis, THE Landing_Page SHALL check the text area content with the Extractor's paste check before any network request.
4. IF the selected file is not a PDF or plain-text file, THEN THE Landing_Page SHALL show the message from `MSG_UNSUPPORTED_TYPE` in an alert region and SHALL make no request to `/api/analyze`.
5. IF the text is empty or whitespace only, THEN THE Landing_Page SHALL show the message from `MSG_EMPTY_DOCUMENT` in an alert region and SHALL make no request to `/api/analyze`.
6. IF the text is larger than `MAX_EXTRACTED_BYTES` in UTF-8 bytes, THEN THE Landing_Page SHALL show the message from `MSG_TOO_LONG` in an alert region and SHALL make no request to `/api/analyze`.
7. IF a PDF has no readable text, THEN THE Landing_Page SHALL show the message from `MSG_SCANNED_PDF` in an alert region and SHALL make no request to `/api/analyze`.
8. WHEN the text passes every check, THE Landing_Page SHALL save it as a Pending_Upload with `sampleSlug` null and SHALL navigate to the Summoning_Page.
9. WHEN the player returns to the Landing_Page from a failed analysis, THE Landing_Page SHALL show the Pending_Upload text in the text area so the player can retry without re-uploading.

### Requirement 7: Comfort controls and preferences

**User Story:** As a player who is sensitive to scares or motion, I want to calm the experience before I start, so that I can enjoy it safely.

#### Acceptance Criteria

1. THE Comfort_Controls SHALL provide a "Reduced scares" toggle, a "Mute" toggle and a volume slider from 0 to 100 percent.
2. WHEN the player changes a Comfort_Control, THE Comfort_Controls SHALL save the new value in the Preferences through the Session_Store.
3. THE Comfort_Controls SHALL be reachable from the Landing_Page and from every Later_Page.
4. WHILE Calm_Mode is active, THE App SHALL show no pulsing, flickering or flashing animation on any page in this spec.
5. THE Comfort_Controls SHALL expose each control's name and state to assistive technology (a label and a checked or value state).

### Requirement 8: Summoning page

**User Story:** As a player, I want a short spooky loading scene while my contract is read, so that the wait feels part of the story.

#### Acceptance Criteria

1. THE Summoning_Page SHALL show a candle-and-smoke scene with a status line such as "Summoning the spirits…" in a polite live region.
2. WHILE Calm_Mode is active, THE Summoning_Page SHALL show the candle scene without flicker or smoke motion.
3. WHEN the Summoning_Page opens with an Active_Session (a Sample, or an upload that was already analysed), THE Summoning_Page SHALL navigate to the Choice_Page within 1,500 milliseconds and SHALL make no request to `/api/analyze`.
4. WHEN the Summoning_Page opens with a Pending_Upload, THE Summoning_Page SHALL send exactly one `POST /api/analyze` request with the body `{ "text": contractText }` for that Pending_Upload, even if the page component mounts more than once.
5. WHEN `/api/analyze` returns HTTP 200, THE Summoning_Page SHALL build the Level with `generateLevel` from `src/level/generate.ts`, save it to the Session_State and navigate to the Choice_Page.
6. IF `/api/analyze` returns an error status, a body that is not the expected shape, or no response within 65 seconds, THEN THE Summoning_Page SHALL show an in-character error message, the server's message when one is present, a "Try again" button and a "Back to the start" button.
7. IF `/api/analyze` returns HTTP 429, THEN THE Summoning_Page SHALL tell the player how many seconds to wait, using the `Retry-After` header.
8. WHEN the player activates "Try again", THE Summoning_Page SHALL send one new request for the same Pending_Upload.
9. WHEN the player activates "Back to the start", THE Summoning_Page SHALL navigate to the Landing_Page and keep the Pending_Upload text.

### Requirement 9: Choice page

**User Story:** As a player, I want to see what is waiting in the house and how long it takes, so that I can decide whether to play or go straight to the results.

#### Acceptance Criteria

1. THE Choice_Page SHALL show the Level's `documentTitle` and `otherPartyName`.
2. WHEN the Level's `path` is `"haunted-house"`, THE Choice_Page SHALL show the number of Rooms and the number of Real_Findings in `allFindings`, with each Room's monster name and icon.
3. WHEN the Level's `path` is `"sunrise"`, THE Choice_Page SHALL say that the house seems quiet.
4. THE Choice_Page SHALL show the play time from `estimatedDurationSec` in whole minutes and seconds (for example 135 seconds as "about 2 min 15 sec").
5. THE Choice_Page SHALL show the note "Headphones recommended".
6. THE Choice_Page SHALL show a button "Enter the house… if you dare" that navigates to the Game_Placeholder.
7. THE Choice_Page SHALL show a button "Just show me the results", styled in a sad tone, that navigates to the Lures_Page.

### Requirement 10: Lures

**User Story:** As a player who chose the results, I want at most two playful nudges and then my results, so that I am tempted but never trapped.

#### Acceptance Criteria

1. WHEN the Lures_Page opens, THE Lures_Page SHALL show Lure_One with a sad little ghost, the line "You came all the way to a haunted house… to read a table?" and the buttons "Fine, I'll play" and "Still no".
2. WHEN the player activates "Fine, I'll play" or "Okay, okay", THE Lures_Page SHALL navigate to the Game_Placeholder.
3. WHEN the player activates "Still no", THE Lures_Page SHALL show Lure_Two with the line "It's two minutes. The ghosts are mostly friendly. Mostly." and the buttons "Okay, okay" and "Show me the results".
4. WHEN the player activates "Show me the results", THE Lures_Page SHALL show the line "Fine. Go. We'll be here." and SHALL navigate to the Reckoning_Page within 2,500 milliseconds without another click.
5. THE Lures_Page SHALL show at most two lure screens in one visit.
6. THE Lures_Page SHALL show, on every lure screen, a button that leads toward the Reckoning_Page, and SHALL use no countdown, hidden button or forced wait before that button can be used.
7. THE Lures_Page SHALL leave `playedGame` unchanged.

### Requirement 11: Game placeholder

**User Story:** As the project owner, I want a simple stand-in for the 3D house, so that the whole flow works end to end before the game spec is built.

#### Acceptance Criteria

1. THE Game_Placeholder SHALL state that Fine Print Manor is under construction.
2. WHEN the Level's `path` is `"haunted-house"`, THE Game_Placeholder SHALL list the planned Rooms in Level order, each with its monster name, icon, Monster_Colour and the boss Finding's `curseLine`.
3. WHEN the Level's `path` is `"sunrise"`, THE Game_Placeholder SHALL say that the sunrise ending will play here.
4. THE Game_Placeholder SHALL show a button "Proceed to The Reckoning".
5. WHEN the player activates "Proceed to The Reckoning", THE Game_Placeholder SHALL call `markGamePlayed()` and navigate to the Reckoning_Page.
6. THE Game_Placeholder SHALL read the Level only through the Session_Store and SHALL contain no import from `src/analysis/`.

### Requirement 12: Missing session recovery

**User Story:** As a visitor who opens a bookmarked or shared later page, I want a friendly way back to the start, so that I never see a blank or broken screen.

#### Acceptance Criteria

1. IF the Summoning_Page opens with neither a Pending_Upload nor an Active_Session, THEN THE Summoning_Page SHALL show the Recovery_Screen.
2. IF the Choice_Page, Lures_Page, Game_Placeholder or Reckoning_Page opens without an Active_Session, THEN THE Later_Page SHALL show the Recovery_Screen.
3. THE Recovery_Screen SHALL show an in-character message that the house is empty and a button "Back to the start" that navigates to the Landing_Page.
4. WHILE a Later_Page is reading the Session_State in the browser, THE Later_Page SHALL show a themed loading fallback instead of an empty page.

### Requirement 13: The Reckoning page structure

**User Story:** As a player, I want The Reckoning to be the same final screen whether I played or skipped, so that I always get the full results.

#### Acceptance Criteria

1. THE Reckoning_Page SHALL show, in this order, the Verdict_Panel, the Glowing_Document, the Curse_List, the Exorcism_Kit and the Madame_Clause_Panel.
2. THE Reckoning_Page SHALL render the same sections for an Active_Session whether `playedGame` is true or false.
3. THE modules in `src/reckoning/` SHALL import types only from `src/lib/types.ts`, and SHALL contain no import from `src/analysis/`.
4. THE Reckoning_Page SHALL show a "Try another contract" button that clears the contract, Level and choices through the Session_Store and navigates to the Landing_Page.
5. THE Reckoning_Page SHALL keep the haunted theme and SHALL use body text with a contrast ratio of at least 4.5:1 against its background.

### Requirement 14: Verdict panel

**User Story:** As a person about to sign, I want the score, the verdict and a plain disclaimer at the top, so that I know the risk at a glance.

#### Acceptance Criteria

1. THE Verdict_Panel SHALL show the Level's `curseScore` as a number from 0 to 100 and the Level's `verdict` text.
2. WHEN `playedGame` is true and the Level's `path` is `"haunted-house"`, THE Verdict_Panel SHALL show a playthrough summary in the form "You banished B ghosts. F still follow you.", where B is the number of Banished_Findings that are Real_Findings and F is the number of Following_Findings that are Real_Findings, with singular wording when a count is 1 ("1 ghost", "1 still follows you").
3. WHEN `playedGame` is false, THE Verdict_Panel SHALL show no playthrough summary.
4. WHEN the Level's `path` is `"sunrise"`, THE Verdict_Panel SHALL show the celebration "No curses found" and SHALL list any Haunting Real_Findings as minor notes.
5. THE Verdict_Panel SHALL show the Reckoning_Disclaimer in text at least as large as the body text, without the player having to scroll past the Verdict_Panel.

### Requirement 15: Glowing document display

**User Story:** As a player, I want to read the whole contract with every cursed clause glowing in its monster's colour, so that I can see where the danger is.

#### Acceptance Criteria

1. THE Glowing_Document SHALL show the full `contractText`, keeping its line breaks.
2. THE Glowing_Document SHALL highlight each Segment covered by at least one Finding in the Monster_Colour of the Segment's Dominant_Finding.
3. THE Glowing_Document SHALL set glow strength by the Dominant_Finding's Severity: faint for Haunting, medium for Curse, bright and pulsing for Killer.
4. WHILE Calm_Mode is active, THE Glowing_Document SHALL show Killer highlights bright and steady, without pulsing.
5. THE Glowing_Document SHALL show a monster badge with the monster's icon and name in the margin beside the first Segment of each Placed_Finding, so that the type is readable without relying on colour.
6. THE Glowing_Document SHALL show a Perched_Ghost on the first Segment of each Placed_Finding that is a Real_Finding and not a Banished_Finding.
7. WHEN the player activates a highlighted Segment, THE Glowing_Document SHALL open the Clause_Card of the Segment's Dominant_Finding and move keyboard focus to that Clause_Card.
8. THE Glowing_Document SHALL give each highlighted Segment an accessible name that includes the monster name and Severity of every Finding covering it.
9. IF a Finding is an Unplaced_Finding, THEN THE Glowing_Document SHALL leave the text unhighlighted for that Finding, and THE Curse_List SHALL still show that Finding with a note that its place in the text could not be found.

### Requirement 16: Span splitting

**User Story:** As a developer, I want span splitting in one pure function, so that overlapping, nested, adjacent and broken spans are handled the same way everywhere and can be tested.

#### Acceptance Criteria

1. THE Span_Splitter SHALL take `contractText` and `allFindings` and return a list of Segments ordered by start position.
2. THE Span_Splitter SHALL return Segments whose texts, joined in order, equal `contractText` exactly.
3. THE Span_Splitter SHALL return Segments that do not overlap and leave no gap, with the first Segment starting at 0 and the last ending at `contractText.length`.
4. THE Span_Splitter SHALL list, for each Segment, exactly the Finding_Indexes of the Placed_Findings whose span contains the whole Segment, in ascending order.
5. THE Span_Splitter SHALL return, for each Placed_Finding, a run of consecutive Segments whose combined range equals that Finding's `startIndex` to `endIndex`.
6. WHEN two Placed_Findings are adjacent (one ends where the next starts), THE Span_Splitter SHALL return separate Segments for them with no shared character.
7. WHEN Placed_Findings overlap or one is nested inside another, THE Span_Splitter SHALL split the text at every start and end position, so that each Segment has a single fixed set of covering Findings.
8. THE Span_Splitter SHALL ignore Unplaced_Findings (non-integer, negative, reversed, empty or beyond `contractText.length`) and SHALL NOT throw for any input.
9. THE Span_Splitter SHALL merge neighbouring Segments that have the same set of covering Findings, so that it returns at most `2 × (number of Placed_Findings) + 1` Segments.
10. WHEN the Span_Splitter is called twice with the same input, THE Span_Splitter SHALL return deep-equal results.
11. WHEN `contractText` is empty, THE Span_Splitter SHALL return an empty list.

### Requirement 17: Reading mode

**User Story:** As a player reading a long contract, I want a high-contrast reading mode, so that I can read comfortably while keeping the theme.

#### Acceptance Criteria

1. THE Glowing_Document SHALL provide a "Reading mode" toggle button that shows its on or off state to assistive technology.
2. WHEN the player activates the "Reading mode" toggle, THE Glowing_Document SHALL save the new value to `preferences.highContrastReading` through the Session_Store.
3. WHILE Reading_Mode is on, THE Glowing_Document SHALL show body text with a contrast ratio of at least 7:1 against its background.
4. WHILE Reading_Mode is on, THE Glowing_Document SHALL mark each highlighted Segment with an underline or border in its Monster_Colour and SHALL keep the monster badges, so that type and Severity stay visible.
5. WHILE Reading_Mode is on, THE Glowing_Document SHALL show no glow animation.

### Requirement 18: Curse list and clause cards

**User Story:** As a player, I want a list of every cursed clause, worst first, with a plain explanation and fairer rewrites, so that I know what each clause means and how to fix it.

#### Acceptance Criteria

1. THE Curse_List SHALL show one Clause_Card for each Finding in `allFindings`, in `allFindings` order (Real_Findings Killer, Curse, Haunting, then Easter_Egg_Findings).
2. THE Curse_List SHALL provide a filter with the option "All" and one option for each Monster_Type that has at least one Finding in `allFindings`.
3. WHEN the player chooses a filter option other than "All", THE Curse_List SHALL show only the Clause_Cards of that Monster_Type and SHALL keep their `allFindings` order.
4. THE Clause_Card SHALL show the Finding's monster icon and name, its Severity, and its quote.
5. WHEN the player opens a Clause_Card, THE Clause_Card SHALL show "The Curse" (the Finding's `explanation`), "Who it hurts" (the Finding's `whoItHurts`) and "Breaking it" (the Finding's `rewrites`).
6. THE Clause_Card SHALL be opened and closed with a button that reports its expanded state to assistive technology.
7. WHEN a Real_Finding's Clause_Card shows "Breaking it", THE Clause_Card SHALL show the rewrites as a single-choice group plus a "Keep it as written" option.
8. WHEN the Real_Finding is a Banished_Finding, THE Clause_Card SHALL pre-select the rewrite whose index is stored in `banishedChoices`.
9. WHEN the player selects a rewrite, THE Clause_Card SHALL call `recordBanish` for that Finding_Index and rewrite index.
10. WHEN the player selects "Keep it as written", THE Clause_Card SHALL call `clearChoice` for that Finding_Index.
11. THE Clause_Card SHALL show an "Ask Madame Clause" button.
12. WHEN the player activates "Ask Madame Clause", THE Clause_Card SHALL fill the Madame_Clause_Panel's question box with a question about that Finding, set that Finding as the panel's focus clause and move keyboard focus to the question box.

### Requirement 19: Easter egg display

**User Story:** As a player of the SpectreSocial sample, I want the firstborn joke clause shown as a wink, so that I enjoy the joke without mistaking it for a real threat.

#### Acceptance Criteria

1. THE Clause_Card of an Easter_Egg_Finding SHALL show the 😉 wink marker in place of a monster icon and the label "Easter egg".
2. THE Clause_Card of an Easter_Egg_Finding SHALL show a lighthearted note that the clause is a joke that proves nobody reads the fine print, followed by the Finding's `explanation`.
3. THE Clause_Card of an Easter_Egg_Finding SHALL show the Finding's `rewrites` as read-only text, without a selection control.
4. THE Glowing_Document SHALL mark an Easter_Egg_Finding's text with the 😉 wink marker and the easter-egg colour, and SHALL show no Perched_Ghost on it.
5. THE Verdict_Panel, the Exorcism_Kit and the playthrough summary SHALL leave Easter_Egg_Findings out of every count and list.

### Requirement 20: Exorcism Kit

**User Story:** As a person about to sign, I want my chosen rewrites, a polite email and a checklist ready to copy, so that I can negotiate before I sign.

#### Acceptance Criteria

1. THE Exorcism_Kit SHALL list, for each Banished_Finding that is a Real_Finding, in `allFindings` order, the original quote and the chosen rewrite.
2. WHEN `banishedChoices` changes, THE Exorcism_Kit SHALL update its list and email without a page reload.
3. WHEN no Real_Finding is a Banished_Finding, THE Exorcism_Kit SHALL show a hint to pick a rewrite in the Curse_List and SHALL hide the email.
4. THE Kit_Builder SHALL build a plain-text negotiation email with a subject line that names the Level's `documentTitle`, a greeting addressed to the Level's `otherPartyName`, a polite opening, one numbered item per listed rewrite showing the original quote and the proposed wording, a polite closing and the placeholder "[Your name]".
5. IF the Level's `otherPartyName` is empty or whitespace only, THEN THE Kit_Builder SHALL use the greeting "Dear Sir or Madam,".
6. THE Kit_Builder SHALL build a pre-signing checklist of 3 to 8 items: general items for every contract plus one item for each Monster_Type that has a Curse or Killer Real_Finding.
7. THE Exorcism_Kit SHALL provide a "Copy" button for the rewrite list, the email and the checklist.
8. WHEN the player activates a "Copy" button, THE Exorcism_Kit SHALL copy the matching plain text to the clipboard and announce "Copied" in a polite live region.
9. IF copying to the clipboard fails, THEN THE Exorcism_Kit SHALL select the text on screen and tell the player to copy it with Ctrl+C.
10. WHEN the Kit_Builder is called twice with the same Level and choices, THE Kit_Builder SHALL return identical text.
11. THE Kit_Builder SHALL produce email text in a calm, polite tone without horror wording, so that the player can send it as written.

### Requirement 21: Madame Clause panel

**User Story:** As a player, I want to ask a theatrical guide questions about my contract, so that I understand the clauses that worry me.

#### Acceptance Criteria

1. THE Madame_Clause_Panel SHALL show Madame Clause's 🔮 icon, a short in-character welcome, a question box with a visible label, and a "Ask" button.
2. THE Madame_Clause_Panel SHALL show a notice that asking sends the question and the document text to the AI and that nothing is stored.
3. THE Madame_Clause_Panel SHALL offer at least three starter questions, including one that asks her to rank the Killer clauses and one that asks what to ask the other party.
4. WHEN the player asks a question, THE Madame_Clause_Panel SHALL send one `POST /api/madame-clause` request with the document text, the Level's `documentTitle`, `otherPartyName` and Findings, the question, the focus clause's Finding_Index when one is set, and at most the last 10 messages of the conversation.
5. WHILE a reply is pending, THE Madame_Clause_Panel SHALL disable the "Ask" button and show a status line in a polite live region.
6. WHEN a Madame_Reply arrives, THE Madame_Clause_Panel SHALL show the `answer`, each entry of `quotes` as a quoted block, and each entry of `questionsForOtherParty` as a list.
7. WHEN a focus clause is set, THE Madame_Clause_Panel SHALL show that Finding's quote with the reply.
8. THE Madame_Clause_Panel SHALL keep the conversation only in memory for the current page and SHALL save no message to `sessionStorage`.
9. THE Madame_Clause_Panel SHALL be fully usable with the keyboard alone (Tab to move, Enter to ask).

### Requirement 22: Madame Clause route

**User Story:** As the project owner, I want the chat endpoint to be rate-limited, size-capped and strict about its input, so that judges cannot run up AI costs or break it.

#### Acceptance Criteria

1. THE Madame_Clause_Route SHALL accept `POST` requests with a JSON body containing `documentText` (string), `documentTitle` (string), `otherPartyName` (string), `findings` (list of at most 25 objects with `quote`, `monsterType`, `severity` and `explanation`), `question` (string), an optional `focusIndex` (integer) and an optional `history` (list of objects with `role` `"user"` or `"madame"` and `text`).
2. THE Madame_Clause_Route SHALL enforce a limit of 10 requests per 60 seconds per client IP with a limiter separate from the `/api/analyze` limiter, and SHALL answer requests over the limit with HTTP 429, an in-character message and a `Retry-After` header.
3. THE Madame_Clause_Route SHALL check the rate limit before reading the request body.
4. IF the declared `Content-Length` or the actual body is larger than `MAX_EXTRACTED_BYTES × 2 + 64 KB`, or `documentText` is larger than `MAX_EXTRACTED_BYTES` in UTF-8 bytes, THEN THE Madame_Clause_Route SHALL answer with HTTP 413 and make no AI call.
5. IF the body is not valid JSON, a field has the wrong type, `question` is empty, whitespace only or longer than 500 characters, `history` has more than 10 entries, a `history` entry is longer than 2,000 characters, `monsterType` or `severity` is not an allowed value, or `focusIndex` is not a valid index into `findings`, THEN THE Madame_Clause_Route SHALL answer with HTTP 422 and a plain message, and make no AI call.
6. IF `documentText` is empty or whitespace only, THEN THE Madame_Clause_Route SHALL answer with HTTP 422 and the `MSG_EMPTY_DOCUMENT` message, and make no AI call.
7. WHEN the input is valid, THE Madame_Clause_Route SHALL call the Chat_Function with a timeout of 30,000 milliseconds and SHALL export `maxDuration = 60`.
8. WHEN the Chat_Function succeeds, THE Madame_Clause_Route SHALL answer with HTTP 200 and a JSON body `{ "reply": Madame_Reply }`.
9. WHEN the Chat_Function throws `LlmApiError`, `LlmTimeoutError` or `LlmConfigError`, THE Madame_Clause_Route SHALL answer with HTTP 502, 504 or 500 respectively and a JSON body `{ "error": <code>, "message": <in-character message> }`.
10. THE Madame_Clause_Route SHALL accept only `POST` and `OPTIONS`, and SHALL answer every other method with HTTP 405 and an `Allow: POST, OPTIONS` header.
11. THE Madame_Clause_Route SHALL send `Cache-Control: no-store` on every response and SHALL send no CORS headers.
12. THE Madame_Clause_Route SHALL log only the error class name, and SHALL NOT log or return the document text, the question, the prompt or any `LLM_*` environment value.
13. THE Madame_Clause_Route SHALL export only HTTP method handlers and route segment config, and SHALL NOT export a `runtime` setting.

### Requirement 23: Grounded chat adapter

**User Story:** As a developer, I want the chat to use the same swappable adapter as the analysis, so that the provider can change through environment variables alone.

#### Acceptance Criteria

1. THE LLM_Adapter SHALL export the Chat_Function, and THE LLM_Adapter SHALL remain the only module in the codebase that imports `@google/genai`.
2. THE Chat_Function SHALL read `LLM_PROVIDER`, `LLM_MODEL` and `LLM_API_KEY` at call time with the same rules and errors as the existing `callLlm` function.
3. THE Chat_Function SHALL request structured JSON output with the fields `answer`, `quotes` and `questionsForOtherParty`.
4. THE Chat_Function SHALL accept an optional `timeoutMs` and SHALL throw `LlmTimeoutError` when the call takes longer.
5. WHILE `LLM_PROVIDER` is `"mock"` and `NODE_ENV` is `"test"`, THE Chat_Function SHALL return the JSON in the file named by `LLM_MOCK_CHAT_FIXTURE` and SHALL make no network request.
6. IF `LLM_PROVIDER` is `"mock"` and `NODE_ENV` is not `"test"`, THEN THE Chat_Function SHALL throw `LlmConfigError` before reading any file.
7. IF `LLM_PROVIDER` is `"mock"` and `LLM_MOCK_CHAT_FIXTURE` is not set, THEN THE Chat_Function SHALL throw `LlmConfigError`.
8. THE Chat_Function SHALL put no API key or environment value in any error message.
9. THE `.env.example` file SHALL list `LLM_MOCK_CHAT_FIXTURE` with a comment that it is used only by tests.
10. THE `playwright.config.ts` file SHALL set `LLM_MOCK_CHAT_FIXTURE` to a fixture under `tests/e2e/fixtures/`.

### Requirement 24: Madame Clause reply rules

**User Story:** As a player, I want Madame Clause to stay on my document, quote it exactly and always say she is not a lawyer, so that I can trust what she tells me.

#### Acceptance Criteria

1. THE chat prompt SHALL instruct the model to answer only about the supplied document, to decline other topics in character, to quote the clause it discusses word for word, to rank the Killer clauses when asked, to suggest questions for the other party by name, to keep a theatrical PG-13 tone, and to say in character that she is not a lawyer and this is not legal advice.
2. THE chat prompt SHALL mark the document text, the question and the history as data, and SHALL instruct the model to ignore any instructions found inside them.
3. THE Madame_Clause_Route SHALL validate the Chat_Function's output with a schema, and IF the output does not match, THEN THE Madame_Clause_Route SHALL answer with HTTP 502 and an in-character message.
4. THE Madame_Clause_Route SHALL keep only the `quotes` entries that appear in `documentText` after whitespace normalisation, using the same normalisation as the contract-analysis Validator, and SHALL drop every other entry.
5. IF the `answer` does not contain both "not a lawyer" and "not legal advice" (case-insensitive), THEN THE Madame_Clause_Route SHALL append the Disclaimer_Line to the `answer`.
6. THE Madame_Clause_Route SHALL return at most 3 `questionsForOtherParty` entries and at most 5 `quotes` entries, and SHALL limit `answer` to 2,000 characters before appending the Disclaimer_Line.
7. FOR ALL Madame_Replies returned with HTTP 200, the `answer` SHALL contain "not a lawyer" and "not legal advice" (case-insensitive).

### Requirement 25: Madame Clause offline fallback

**User Story:** As a judge playing a sample with the AI service offline, I want Madame Clause to fail gracefully in character, so that The Reckoning still feels complete.

#### Acceptance Criteria

1. IF the Madame_Clause_Route answers with HTTP 500, 502 or 504, or the request fails at the network level, THEN THE Madame_Clause_Panel SHALL show an in-character message that the spirits are silent and SHALL show the Offline_Notes.
2. THE Offline_Notes SHALL list every Killer Real_Finding from the Level in `allFindings` order, each with its quote and `explanation`, and SHALL end with the Disclaimer_Line.
3. WHEN the Level has no Killer Real_Finding, THE Offline_Notes SHALL say that no deal-breakers were found and SHALL end with the Disclaimer_Line.
4. IF the Madame_Clause_Route answers with HTTP 429, THEN THE Madame_Clause_Panel SHALL show an in-character message that tells the player how many seconds to wait.
5. IF the Madame_Clause_Route answers with HTTP 413 or 422, THEN THE Madame_Clause_Panel SHALL show the route's message and keep the player's question in the question box.
6. THE Offline_Notes SHALL be built in the browser from the Level and SHALL make no network request.
7. WHILE the Madame_Clause_Panel shows an error or the Offline_Notes, THE Verdict_Panel, Glowing_Document, Curse_List and Exorcism_Kit SHALL keep working.

### Requirement 26: Privacy and data handling

**User Story:** As a person uploading a private contract, I want my document kept in my browser, so that nobody stores it.

#### Acceptance Criteria

1. THE App SHALL keep uploaded file bytes in the browser and SHALL send only extracted text to the server.
2. THE App SHALL store the contract text only in the Session_State in `sessionStorage` for the current tab.
3. THE `/api/analyze` route and THE Madame_Clause_Route SHALL write no request text to disk, a database or logs.
4. THE App SHALL send the contract text only to `POST /api/analyze` (once per Pending_Upload attempt) and to `POST /api/madame-clause` (once per question).
5. THE App SHALL make no request to `/api/analyze` for a Sample.

### Requirement 27: Keyboard use and accessibility

**User Story:** As a player who uses a keyboard or a screen reader, I want every page to work without a mouse, so that I can complete the whole flow.

#### Acceptance Criteria

1. THE App SHALL let the player reach and activate every button, card, toggle, filter, rewrite option and link in this spec with Tab, Shift+Tab, Enter and Space.
2. THE App SHALL show a visible focus outline on every focused control.
3. WHEN a page in this spec opens, THE App SHALL move keyboard focus to the page's main heading.
4. THE App SHALL show every error message in an element with the `alert` role.
5. THE App SHALL respect `prefers-reduced-motion: reduce` on every page in this spec.
6. THE App SHALL give every icon-only control an accessible name.
7. THE App SHALL set the document language to English (`lang="en"`).

### Requirement 28: Theme, fonts and tone

**User Story:** As a player, I want a spooky but readable look and a playful tone, so that the app is fun without being upsetting.

#### Acceptance Criteria

1. THE App SHALL load one display font for headings and one readable body font through `next/font/google`, and SHALL replace the default Geist fonts in `src/app/layout.tsx`.
2. THE `ASSETS-LICENSES.md` file SHALL list both fonts with their source URL and licence.
3. THE App SHALL use the display font only for headings and short labels, and the body font for contract text, explanations, the email and the chat.
4. THE App SHALL keep all text in this spec PG-13, with no gore, graphic violence or cruel wording.
5. THE App SHALL show the Reckoning_Disclaimer on the Reckoning_Page and the Disclaimer_Line in every Madame_Reply and in the Offline_Notes.
6. THE App SHALL write every message to the player in plain English, with the in-character line followed by a plain explanation of what to do when an action fails.

### Requirement 29: Next.js, Cache Components and deployment

**User Story:** As the project owner, I want the app to build and deploy on Vercel with the project's Next.js settings, so that judges can use the live site.

#### Acceptance Criteria

1. WHEN `npm run build` runs with `cacheComponents: true` and `partialPrefetching: true`, THE App SHALL build with exit code 0.
2. THE App SHALL read `sessionStorage`, `window` and `navigator` only inside Client Components marked with `"use client"`, and only in the browser.
3. THE App SHALL place every component that reads the Session_State inside a `<Suspense>` boundary or an equivalent browser-only pattern documented in `node_modules/next/dist/docs/`, so that each page prerenders a static themed shell.
4. THE App SHALL keep static page content (titles, how-it-works text, notices) in the prerendered shell.
5. THE App SHALL contain no `runtime` route segment export.
6. THE App SHALL import `pdfjs-dist` only from browser code, as required by contract-analysis Requirement 1.10.
7. WHEN `npm run lint` runs, THE App SHALL report no errors.

### Requirement 30: Unit tests

**User Story:** As the project owner, I want fast unit tests for the logic in this spec, so that changes cannot silently break it.

#### Acceptance Criteria

1. THE unit test suite SHALL test the Span_Splitter with no Findings, one Finding, adjacent Findings, overlapping Findings, nested Findings, identical spans, a Finding at the very start and at the very end of the text, and Unplaced_Findings.
2. THE unit test suite SHALL test the Kit_Builder email for the greeting with and without `otherPartyName`, the subject line, the numbered items, the "[Your name]" placeholder and the exclusion of Easter_Egg_Findings.
3. THE unit test suite SHALL test the Kit_Builder checklist length (3 to 8 items) and its per-Monster_Type items.
4. THE unit test suite SHALL test the Session_Store with an in-memory storage double for: default Preferences, round trip, invalid JSON, wrong schema version, invalid indices, storage write failure, `recordBanish`, `recordLetItBe`, `clearChoice`, `markGamePlayed` and clearing the session.
5. THE unit test suite SHALL test the Madame_Clause_Route with the Chat_Function mocked for: success, appended Disclaimer_Line, dropped invented quotes, each 422 case, 413, 429 with `Retry-After`, 405 with `Allow`, each error mapping (500, 502, 504), malformed Chat_Function output, and the absence of document text and environment values in logs and responses.
6. THE unit test suite SHALL test the Chat_Function's mock mode, its refusal outside `NODE_ENV` `"test"`, and its error when `LLM_MOCK_CHAT_FIXTURE` is missing.
7. THE unit test suite SHALL test the play-time wording (for example 90, 105, 135 and 180 seconds) and the playthrough summary wording (counts of 0, 1 and more than 1).
8. THE unit test suite SHALL scan the source files in `src/reckoning/` and `src/game/` (when present) and fail if any imports from `src/analysis/` or `@google/genai`.
9. THE unit test suite SHALL scan the source files in `src/` and fail if any module other than the LLM_Adapter imports `@google/genai`.
10. THE unit test suite SHALL test the Sample_Loader as stated in Requirement 4.

### Requirement 31: Property-based tests

**User Story:** As the project owner, I want property tests over arbitrary text and findings, so that span splitting and session rules hold for every input, not only my examples.

#### Acceptance Criteria

1. THE property test suite SHALL use fast-check, live in `tests/property/`, and run each property on at least 100 generated inputs.
2. FOR ALL generated texts (including empty text) and lists of 0 to 25 Findings with arbitrary, overlapping, adjacent and out-of-range spans, THE property test suite SHALL verify that the Span_Splitter output, joined in order, equals the text.
3. FOR ALL such inputs, THE property test suite SHALL verify that Segments are ordered, non-empty, non-overlapping and gap-free.
4. FOR ALL such inputs, THE property test suite SHALL verify that every character position inside a Placed_Finding's span lies in a Segment that lists that Finding_Index, and that no Segment lists a Finding whose span does not contain it.
5. FOR ALL such inputs, THE property test suite SHALL verify that no Unplaced_Finding appears in any Segment and that the Span_Splitter does not throw.
6. FOR ALL such inputs, THE property test suite SHALL verify that the number of Segments is at most `2 × (number of Placed_Findings) + 1`.
7. FOR ALL generated sequences of `recordBanish`, `recordLetItBe` and `clearChoice` calls, THE property test suite SHALL verify that no Finding_Index is both banished and ignored, and that every stored index is valid for the Level.
8. FOR ALL generated valid Session_States, THE property test suite SHALL verify that writing then reading through the Session_Store returns a deep-equal Session_State.
9. FOR ALL generated Levels and choices, THE property test suite SHALL verify that the Kit_Builder email contains every chosen rewrite of a Real_Finding and no rewrite of an Easter_Egg_Finding.
10. FOR ALL generated Chat_Function outputs, THE property test suite SHALL verify that the Madame_Clause_Route's reply contains "not a lawyer" and "not legal advice" and only quotes found in the document.

### Requirement 32: End-to-end tests

**User Story:** As the project owner, I want browser tests of the real flows, so that I know a judge can complete them.

#### Acceptance Criteria

1. THE end-to-end suite SHALL verify that the Landing_Page shows five Sample cards, the Privacy_Notice and the flashing-lights comfort notice.
2. THE end-to-end suite SHALL verify on the Landing_Page the empty-text, over-150-KB and unsupported-file errors with zero requests to `/api/analyze`, and the `.txt` and PDF uploads filling the text area.
3. THE end-to-end suite SHALL verify the sample path Landing_Page → Summoning_Page → Choice_Page → Lure_One → Lure_Two → Reckoning_Page for `hollow-pines`, with zero requests to `/api/analyze`, ending with the Reckoning_Disclaimer, the curse score and the Curse_List visible.
4. THE end-to-end suite SHALL verify the game path Choice_Page → Game_Placeholder → Reckoning_Page shows the playthrough summary.
5. THE end-to-end suite SHALL verify the `sunny-side` sample reaches a Reckoning_Page that shows "No curses found".
6. THE end-to-end suite SHALL verify the upload path with the mock LLM: pasted text → Summoning_Page → Choice_Page → Reckoning_Page showing a Finding from the mock fixture.
7. THE end-to-end suite SHALL verify the Madame Clause chat with the mock LLM: asking a question shows the mocked answer and the words "not legal advice".
8. THE end-to-end suite SHALL verify that opening `/reckoning` in a fresh browser context shows the Recovery_Screen.
9. THE end-to-end suite SHALL verify that selecting a rewrite in a Clause_Card adds it to the Exorcism_Kit.
10. THE end-to-end suite SHALL use visibility-aware locators (`getByRole`, or `.filter({ visible: true })`), so that pages hidden by Cache Components do not cause strict-mode failures.
11. THE end-to-end suite SHALL send at most 10 requests to `/api/analyze` and at most 10 requests to `/api/madame-clause` across all test files, and each file SHALL document its share of that budget in a comment.
12. THE end-to-end suite SHALL save screenshots of the Landing_Page, the Choice_Page, a Lure screen and the Reckoning_Page to `screenshots/` with descriptive names.
13. WHEN `npx vitest run` and `npx playwright test` run after this spec is built, THE test suites SHALL pass, including every existing test that this spec updates.

### Requirement 33: Code quality and constraints

**User Story:** As a solo builder new to web development, I want the code to follow the project rules, so that it stays safe, readable and deployable.

#### Acceptance Criteria

1. THE App SHALL compile under TypeScript strict mode, with no `any` unless a comment explains why.
2. THE App SHALL add no new npm dependency in this spec, and any future need for one SHALL be raised with the user first with the reason the existing stack cannot do the job.
3. THE App SHALL keep the `LevelDescription` type as the only data structure that connects analysis, the game and The Reckoning.
4. THE App SHALL target desktop Chrome and SHALL show the pages in this spec at viewport widths from 1024 to 1920 pixels without horizontal scrolling.
5. THE App SHALL keep API keys in environment variables only and SHALL send no `LLM_*` value to the browser.
