# Requirements Document

## Introduction

This spec replaces the `/game` placeholder with **Fine Print Manor**, the short 3D haunted house the player walks through before The Reckoning. Every bad clause is a ghost. The player reads the fine print by flashlight, faces each room's boss ghost, and chooses to banish the ghost (pick a fairer rewrite) or let the ghost be (the ghost follows the player out). A clean contract plays the sunrise ending instead.

The flow on `/game` is:

```
haunted-house:  Arrival → Hallway ⇄ Room (1 to 4, any order) → Exit → /reckoning
sunrise:        Dim bedroom → open curtains → (coffee, optional) → computer: [YES] / [YES] → /reckoning
```

The game reads only the `LevelDescription` (the "Level") and the comfort Preferences from the existing session, and writes the player's choices back through the existing session actions. The game makes no network calls of its own.

Scope in this spec:

- `src/app/game/page.tsx` and a client island in `src/app/_components/` that replaces `GamePlaceholderClient.tsx`.
- Everything under `src/game/`: the scene root, the guided camera, the hallway, one room shell with five monster costumes, the ghosts and the encounter, the sunrise ending, the effects, the procedural sound, the accessible on-screen controls (HUD), and the pure game logic (playthrough state machine, finding lookup, timing).
- New unit and property-based tests, an extended `tests/unit/import-boundaries.test.ts`, new end-to-end tests, updates to the existing end-to-end tests that click through the placeholder, and screenshots for the visual diary.

Out of scope: voiced ghosts, free WASD walking, mobile support, imported 3D model files, recorded sound files, changes to The Reckoning, changes to the level generator or the analysis pipeline, and changes to the session data shape.

### Assumptions and discrepancies with existing code

1. **Names checked against the code.** Every name in the request matches the code: `level.rooms`, `level.path` (values `"haunted-house"` and `"sunrise"`), `RoomPlan.bossFinding`, `RoomPlan.wallFindings`, `Finding.curseLine`, `level.allFindings`, `level.documentTitle`, `level.otherPartyName`, the session actions `recordBanish(findingIndex, rewriteIndex)`, `recordLetItBe(findingIndex)` and `markGamePlayed()`, and the Preferences fields `muted`, `volume` and `reducedScares`. Three details the request does not spell out:
   - The hallway clauses live in `level.hallwayFindings` (demoted monster types first, then easter eggs).
   - Components reach the session actions through `useSessionActions()` and the state through `useSessionState()` in `src/lib/useSession.ts`. `useSessionState()` returns `null` while the page prerenders and during the first browser render.
   - `recordBanish` takes a **zero-based** rewrite index and silently ignores an index that is out of range. The HUD shows rewrites to the player as "Rewrite 1", "Rewrite 2" and so on.
2. **"Pick rewrite 1–3".** `Finding.rewrites` holds 2 or 3 entries. All five sample levels have exactly 2 rewrites on every boss finding, so samples show 2 options. Only uploaded contracts can show 3.
3. **The 3D packages are not installed yet.** `package.json` has no `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` or `postprocessing`. `tech.md` already names them as the stack, so adding them is allowed. The design phase checks their peer dependencies against the installed React 19.3.0 and Next.js 16.4.6.
4. **drei `<Text>` font loading (to verify in design).** drei's `<Text>` uses the troika text library. When no font file is given, troika is known to download a default font from a public CDN, and newer versions download fallback fonts from a CDN for characters missing from the font (such as the 😉 emoji). Requirement 26 forbids requests to other websites, so the design must either give `<Text>` a self-hosted open-licence font and draw the 😉 marker another way, or draw wall text with a `CanvasTexture` using the fonts the App already loads.
5. **Cache Components keep `/game` mounted.** `next.config.ts` sets `cacheComponents: true`. Next.js then hides the previous page with React `<Activity>` instead of removing the page, so the 3D scene could keep rendering and playing sound after the player reaches The Reckoning. Requirement 24 covers this.
6. **Sample hallways are mostly empty.** No sample level has a demoted fifth monster type. Only SpectreSocial has a hallway finding (the easter egg). The Hollow Pines, Bloodbank Fitness and Graveyard Shift hallways therefore show doors but no clause text.
7. **Sunny Side has no findings.** `src/samples/sunny-side/level.json` has an empty `allFindings` list. The faint ghost silhouettes in the sunrise bedroom are decoration and are not tied to findings. For the sunrise path the level generator copies every finding into `hallwayFindings`, but the sunrise ending has no hallway, so the game shows no clause text on that path. The Reckoning already shows any Haunting notes.
8. **Existing end-to-end tests use the placeholder.** `tests/e2e/flow-sample.test.ts`, `tests/e2e/flow-upload.test.ts` and `tests/e2e/madame.test.ts` click the placeholder's "Proceed to The Reckoning" button, and `flow-upload.test.ts` checks the placeholder's "Rooms waiting for you" list. These tests must move to the new controls. `screenshots/game-placeholder-hollow-pines.png` becomes obsolete. The existing test that opens `/game` with no session and expects the Recovery_Screen stays valid.
9. **The landing page already has the flashing-lights warning.** `src/app/page.tsx` shows a comfort notice about flashing lights and sudden sounds, so this spec does not add another one.

### Decisions for the user to confirm

Each decision below states the choice this spec makes and the main alternative.

- **D1. Skipped rooms record nothing.** "Skip room" leaves the boss ghost's choice untouched. The skipped ghost does not follow the player out, and The Reckoning shows its clause as not banished, so the player can still fix it there. *Alternative:* treat a skip as "Let it be". Recommendation: record nothing, because a skip is not a decision about the clause.
- **D2. Wall clauses have no encounter.** Only the boss ghost in each room asks for a choice. Clauses on the room walls and hallway walls are for reading, and the player can fix them on The Reckoning. This matches `game-design.md` §5.3 and keeps rooms within ~30–35 s.
- **D3. The 3-minute cap is soft.** Every automatic part of the game (intro, camera glides, ghost rising, exit) fits a fixed time budget, and the total budget stays at or under 180 seconds (Requirement 18). Reading time is up to the player. When the play clock reaches 180 s, the HUD shows a gentle nudge and highlights "Leave house early"; the game does not end on its own. *Alternative:* start the Exit automatically at 180 s, which could cut a player off mid-choice. Recommendation: soft cap, because the game must never feel like a trap.
- **D4. The quality setting is not saved.** The High / Low toggle lives in the game's own memory, starts at High on every visit, and is not stored in the session. *Alternative:* add a field to Preferences, which changes the session schema version and its tests. Recommendation: not saved, to keep `src/lib/session.ts` unchanged.
- **D5. The coffee mug is optional.** In the sunrise ending the player must open the curtains first. After that, the coffee mug and the computer are both available, and the player can go to the computer without drinking. *Alternative:* force the order curtains → coffee → computer.
- **D6. Rooms can be visited in any order.** The hallway shows one door per room. The HUD lists the doors in `level.rooms` order (worst room first). After the last room is finished or skipped, the Exit starts automatically.
- **D7. Every visit starts fresh.** Each time the player arrives on `/game`, a new playthrough starts at the Arrival (or the dim bedroom). Choices already in the session stay there until the player makes a new choice for the same ghost. The ghosts that follow the player out are the ones the player let be **in this playthrough**.
- **D8. A text-only house when 3D cannot run.** When the browser cannot create a WebGL context, the same playthrough runs through the HUD alone, with a short notice (Requirement 25). This keeps the game playable on weak machines and makes end-to-end tests reliable.

## Glossary

- **App**: The Cursed Contracts Next.js application.
- **Game_Page**: The route `/game`, made of `src/app/game/page.tsx` (a Server Component shell) and the Game_Client.
- **Game_Client**: The client island in `src/app/_components/` that replaces `GamePlaceholderClient.tsx`. It checks the session and loads the Game in the browser only.
- **Game**: All code under `src/game/`.
- **Scene**: The root React Three Fiber canvas, `src/game/Scene.tsx`, and everything drawn inside the canvas.
- **HUD**: The on-screen layer of normal HTML controls and text drawn on top of the Scene: subtitles, the clause text, the choice buttons, the skip controls, the quality toggle and the list of readable wall clauses. Keyboard and screen reader users play the whole game through the HUD.
- **Session_Store**: The existing module `src/lib/session.ts`.
- **Session_Actions**: The object returned by `useSessionActions()` in `src/lib/useSession.ts`, including `recordBanish`, `recordLetItBe` and `markGamePlayed`.
- **Active_Session**: A session whose status from `sessionStatus()` is `"active"` (it has both `contractText` and a `level`).
- **Level**: The `LevelDescription` object stored in the session (`src/lib/types.ts`).
- **Finding**: The `Finding` type from `src/lib/types.ts`.
- **Finding_Index**: The position (starting at 0) of a Finding in `level.allFindings`.
- **Finding_Key**: The three Finding fields `startIndex`, `endIndex` and `quote`, used together to identify a Finding after the session has been saved and read back as JSON.
- **Finding_Matcher**: The pure function `findFindingIndex(allFindings, finding)` in `src/game/`. It returns the Finding_Index of the first entry of `allFindings` whose Finding_Key equals the Finding_Key of `finding`, or `-1` when no entry matches.
- **Room**: One `RoomPlan` from `level.rooms`, shown as one room of the house.
- **Boss_Ghost**: The ghost made from a Room's `bossFinding`.
- **Wall_Clause**: A Finding shown as text on a wall: a Room's `wallFindings`, or `level.hallwayFindings` on the hallway walls.
- **Easter_Egg_Finding**: A Finding whose `monsterType` is `"easter-egg"`.
- **Wink_Marker**: The 😉 symbol shown next to an Easter_Egg_Finding.
- **Playthrough**: One run through the game, from the first beat to the move to The Reckoning.
- **Playthrough_State**: The in-memory data of a Playthrough: the current Beat, the current Room, the status of each Room (not visited, finished, skipped), the choice made for each Boss_Ghost in this Playthrough, and the sunrise progress.
- **Playthrough_Reducer**: The pure function in `src/game/` that takes a Playthrough_State and a Game_Action and returns the next Playthrough_State. It contains no React, Three.js, timer or browser code.
- **Game_Action**: One player or timer event given to the Playthrough_Reducer, for example "enter room", "banish with rewrite r", "let it be", "skip room", "leave house early", "skip intro", "open curtains", "drink coffee", "go to computer", "approve".
- **Beat**: One part of the Playthrough. Haunted-house beats: Arrival, Hallway, Room, Exit. Sunrise beats: Bedroom_Dim, Bedroom_Lit, Computer.
- **Arrival**: The first haunted-house beat: the front door opens and the house name and Opening_Line appear.
- **Opening_Line**: The sentence shown at the Arrival, built from `level.otherPartyName` and `level.documentType`, for example "Hollow Pines Property Holdings, LLC has left you a lease… and a few guests."
- **Hallway**: The dark corridor beat with one glowing door per Room and the hallway Wall_Clauses.
- **Exit**: The last haunted-house beat: the player leaves through the front door, followed by the Following_Ghosts.
- **Encounter**: The Boss_Ghost sequence inside a Room: the ghost rises, the curse line appears, the clause appears on parchment, and the player chooses.
- **Following_Ghost**: A Boss_Ghost the player chose "Let it be" for in the current Playthrough.
- **Room_Shell**: The single shared room layout, `src/game/rooms/RoomShell.tsx`.
- **Room_Costume**: One of the five components that dress the Room_Shell for one monster type: `VampireRoom.tsx`, `ZombieRoom.tsx`, `PhantomRoom.tsx`, `MummyRoom.tsx`, `WerewolfRoom.tsx`.
- **Monster_Colour**: The colour for each monster type in `DARK_THEME.monsters` in `src/lib/theme.ts` (Vampire blood red, Zombie sickly green, Phantom cold blue, Mummy bone white, Werewolf moon silver, easter egg purple).
- **Sunrise_Colour**: `DARK_THEME.sunrise` in `src/lib/theme.ts` (warm gold).
- **Severity_Glow**: The glow strength of a ghost, door or Wall_Clause, set by Finding severity: Haunting faint, Curse medium, Killer bright and pulsing.
- **Guided_Camera**: The camera system that moves the camera along fixed paths between fixed viewpoints, with no free walking.
- **Mouse_Look**: The small turn of the camera that follows the mouse pointer around the current viewpoint.
- **Flashlight**: The spotlight that points where the mouse pointer is.
- **Quality_Setting**: The game's High / Low toggle (Decision D4).
- **Postprocessing_Pass**: An image effect applied after the Scene is drawn: bloom, vignette or film grain.
- **Sound_Engine**: The game module that makes every sound with the Web Audio API at run time, with no audio files.
- **Stinger**: A short, sudden, loud sound used for a scare, such as the ghost rising.
- **Reduced_Scares**: The state in which `preferences.reducedScares` is true.
- **Reduced_Motion**: The state in which the browser reports `prefers-reduced-motion: reduce`.
- **Play_Clock**: The time in seconds since the current Playthrough started, not counting time while the browser tab is hidden.
- **Scripted_Time**: The total length of all automatic, non-reading parts of a Playthrough (intro, camera glides, ghost rise, ghost dissolve or attach, exit), computed by a pure function from the Level.
- **Time_Cap**: 180 seconds.
- **Sunrise_Ending**: The sunrise path of the Game, played when `level.path` is `"sunrise"`.
- **Approve_Screen**: The computer monitor in the Sunrise_Ending that shows "Approve this contract?" with two buttons, both labelled "[YES]".
- **Reckoning_Page**: The page at `/reckoning`.
- **Recovery_Screen**: The existing component `src/app/_components/RecoveryScreen.tsx`.
- **Themed_Loading**: The existing component `src/app/_components/ThemedLoading.tsx`.
- **Comfort_Controls**: The existing "Reduced scares", "Mute" and "Volume" controls in the site header.
- **Text_Only_House**: The HUD-only version of the Playthrough used when WebGL is not available (Decision D8).
- **Scene_Ready_Signal**: A data attribute on the Game's container element that becomes `"true"` after the Scene has drawn its first frame for the current Beat, so tests know when to take a screenshot.
- **Import_Boundary_Test**: The existing test file `tests/unit/import-boundaries.test.ts`.
- **Visual_Diary**: The PNG screenshots saved in `screenshots/` by the end-to-end tests.

## Requirements

### Requirement 1: The game page and session checks

**User Story:** As a player who chose "Enter the house… if you dare", I want `/game` to open Fine Print Manor for my contract, so that I play my own haunted house instead of a placeholder.

#### Acceptance Criteria

1. THE Game_Page SHALL replace the placeholder: `src/app/game/page.tsx` SHALL render the Game_Client, and `src/app/_components/GamePlaceholderClient.tsx` SHALL be removed.
2. WHILE `useSessionState()` returns `null`, THE Game_Client SHALL render Themed_Loading and SHALL load no Scene code.
3. IF the session is not an Active_Session, THEN THE Game_Client SHALL render the Recovery_Screen and SHALL load no Scene code.
4. WHEN the session is an Active_Session and `level.path` is `"haunted-house"`, THE Game SHALL start a Playthrough at the Arrival.
5. WHEN the session is an Active_Session and `level.path` is `"sunrise"`, THE Game SHALL start a Playthrough at the Sunrise_Ending's Bedroom_Dim beat.
6. WHILE the Game_Page is shown, THE App SHALL keep the Comfort_Controls in the site header visible and usable.

### Requirement 2: 3D code runs only in the browser

**User Story:** As the builder, I want the 3D scene to load only in the browser, so that `next build` and server prerendering never run Three.js code and never fail because of it.

#### Acceptance Criteria

1. THE Game_Client SHALL load the Scene only in the browser, through a client-only boundary (for example `next/dynamic` with `ssr: false` inside a `"use client"` file), so that no Three.js or React Three Fiber code runs during server rendering or `next build` prerendering.
2. THE Game_Page SHALL produce a static shell during `next build` that contains the page heading and Themed_Loading and no canvas element.
3. WHEN `npm run build` runs, THE App SHALL complete the build with exit code 0 and with no error that names `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`, `window` or `document`.
4. WHILE the Scene code is downloading in the browser, THE Game_Client SHALL show Themed_Loading.
5. THE App SHALL import `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` and `postprocessing` only from files under `src/game/`.

### Requirement 3: Import boundaries for the game

**User Story:** As the builder, I want the game to depend only on the shared `src/lib/` code, so that the game, the analysis and The Reckoning stay independently testable (the one-connection rule).

#### Acceptance Criteria

1. THE Game SHALL import, among files under `src/`, only files under `src/lib/` and `src/game/`.
2. THE Game SHALL contain no import, direct or through other modules, of `src/analysis/`, `src/level/`, `src/reckoning/`, `src/app/`, `src/samples/`, `@google/genai` or `pdfjs-dist`.
3. THE Game_Client SHALL import from `src/game/` only through the client-only boundary of Requirement 2.1.
4. THE Import_Boundary_Test SHALL check criteria 3.1, 3.2 and 3.3 and Requirement 2.5, and SHALL fail when any of them is broken.
5. THE Import_Boundary_Test SHALL confirm that at least one file exists under `src/game/`, so that the game rules cannot pass with no files to check.

### Requirement 4: Finding lookup that survives the session round trip

**User Story:** As the builder, I want each room's ghost matched to its place in `allFindings` by its content, so that choices are saved against the right clause even though the session turns findings into copies.

#### Acceptance Criteria

1. THE Finding_Matcher SHALL be a pure function in its own module under `src/game/`, with no import of React, Three.js or browser APIs.
2. WHEN given `allFindings` and a Finding, THE Finding_Matcher SHALL return the smallest Finding_Index whose entry has the same `startIndex`, the same `endIndex` and the same `quote` as the given Finding.
3. IF no entry of `allFindings` has the same Finding_Key as the given Finding, THEN THE Finding_Matcher SHALL return `-1`.
4. FOR ALL Levels and FOR ALL Findings in `level.allFindings`, serialising the Level with `JSON.stringify`, parsing the result with `JSON.parse` and calling the Finding_Matcher on the parsed copy SHALL return the same Finding_Index as calling the Finding_Matcher on the original Level (round-trip property).
5. FOR ALL Levels, the Finding_Matcher SHALL return a Finding_Index that is not `-1` for every Room's `bossFinding` (every boss finding is present in `allFindings`).
6. THE Game SHALL find Finding_Indexes only through the Finding_Matcher, and the Game source SHALL contain no call of `indexOf`, `includes`, `findIndex` with an object-identity comparison, or `===` between two Finding objects for this purpose.
7. IF the Finding_Matcher returns `-1` for a Boss_Ghost, THEN THE Game SHALL still complete the Encounter, SHALL make no Session_Actions call for that Boss_Ghost, and SHALL write one console warning that contains no contract text.

### Requirement 5: Saving the player's choices

**User Story:** As a player, I want my banish and let-it-be choices carried to The Reckoning, so that the rewrites I picked are preselected and the ghosts I let be perch on their clauses.

#### Acceptance Criteria

1. WHEN the player banishes a Boss_Ghost with the rewrite shown as "Rewrite n", THE Game SHALL call `recordBanish(i, n - 1)`, where `i` is the Finding_Index returned by the Finding_Matcher for the Room's `bossFinding`.
2. WHEN the player chooses "Let it be" for a Boss_Ghost, THE Game SHALL call `recordLetItBe(i)`, where `i` is the Finding_Index returned by the Finding_Matcher for the Room's `bossFinding`.
3. WHEN the player skips a Room or leaves the house early, THE Game SHALL make no `recordBanish` or `recordLetItBe` call for the Boss_Ghosts that have no choice in the current Playthrough (Decision D1).
4. THE Game SHALL make no `recordBanish` or `recordLetItBe` call for a Wall_Clause (Decision D2).
5. WHEN a Playthrough ends by any route (end of the Exit, "Skip to The Reckoning", an "[YES]" button, or the end of the Text_Only_House), THE Game SHALL call `markGamePlayed()` once and then call `router.push("/reckoning")`.
6. IF the player activates a control that ends the Playthrough more than once, THEN THE Game SHALL call `markGamePlayed()` and `router.push("/reckoning")` only for the first activation.
7. THE Game SHALL read the Level and Preferences only from `useSessionState()` and SHALL write to the session only through Session_Actions.

### Requirement 6: The playthrough state machine

**User Story:** As the builder, I want the whole game flow in one pure state machine, so that the flow can be tested without a browser and the 3D scene and the HUD always agree.

#### Acceptance Criteria

1. THE Playthrough_Reducer SHALL be a pure function under `src/game/` that returns a new Playthrough_State for each Game_Action and returns the same Playthrough_State object when a Game_Action does not apply to the current Beat.
2. THE Game SHALL send every player input from the Scene and every player input from the HUD to the Playthrough_Reducer as the same Game_Action, so that a click in the Scene and the matching HUD button give the same next Playthrough_State.
3. FOR ALL Levels and FOR ALL sequences of Game_Actions, THE Playthrough_State SHALL record at most one choice per Boss_Ghost, SHALL record choices only for Rooms in `level.rooms`, and SHALL record each banish with a rewrite index from 0 to `rewrites.length - 1`.
4. FOR ALL Levels and FOR ALL Playthrough_States reachable from the first Beat, at most 5 further Game_Actions taken only from "skip intro", "leave house early", "skip to The Reckoning" and the end-of-timer actions SHALL reach the end of the Playthrough (the player can never get stuck).
5. FOR ALL Levels with path `"haunted-house"`, a Playthrough_State SHALL mark a Room as finished only after a banish or let-it-be choice for that Room, and as skipped only after a skip-room action for that Room.
6. WHEN every Room in `level.rooms` is finished or skipped, THE Playthrough_Reducer SHALL move the Playthrough to the Exit (Decision D6).
7. IF `level.path` is `"haunted-house"` and `level.rooms` is empty, THEN THE Playthrough_Reducer SHALL move from the Hallway to the Exit when the Hallway beat ends.
8. FOR ALL Levels with path `"sunrise"`, THE Playthrough_Reducer SHALL accept "go to computer" only after "open curtains", and SHALL accept "approve" only at the Computer beat (Decision D5).

### Requirement 7: Arrival

**User Story:** As a player, I want a short, spooky arrival that names my contract, so that the house feels made from my document.

#### Acceptance Criteria

1. WHEN the Arrival starts, THE Scene SHALL show the front door of the house opening, and THE HUD SHALL show the house name "Fine Print Manor", `level.documentTitle` and the Opening_Line.
2. THE Opening_Line builder SHALL be a pure function that returns "{otherPartyName} has left you {document noun}… and a few guests.", where the document noun is "a lease" for `"lease"`, "a membership agreement" for `"membership"`, "some terms of service" for `"terms-of-service"`, "a contract" for `"employment"` and "a contract" for `"other"`.
3. IF `level.otherPartyName` is empty or only whitespace, THEN THE Opening_Line builder SHALL use "Someone" in place of the other party's name.
4. WHEN 15 seconds have passed since the Arrival started, THE Playthrough_Reducer SHALL move the Playthrough to the Hallway.
5. WHILE the Arrival is playing, THE HUD SHALL show a "Skip intro" button, and WHEN the player activates "Skip intro", THE Playthrough_Reducer SHALL move the Playthrough to the Hallway.

### Requirement 8: Hallway

**User Story:** As a player, I want a dark corridor with one glowing door per monster, so that I can see which ghosts my contract holds and choose where to go.

#### Acceptance Criteria

1. WHILE the Playthrough is at the Hallway, THE Scene SHALL show one door for each Room in `level.rooms`, each door glowing in the Room's Monster_Colour with the Severity_Glow of the Room's `bossFinding`.
2. WHILE the Playthrough is at the Hallway, THE HUD SHALL list one "Enter the {monster name} room" button per Room that is not finished or skipped, in `level.rooms` order, each with the monster's icon from `src/lib/monsters.ts`.
3. WHEN the player clicks a glowing door in the Scene or activates its HUD button, THE Playthrough_Reducer SHALL move the Playthrough into that Room.
4. WHEN a Room is finished or skipped, THE Scene SHALL show that Room's door closed and unlit, and THE HUD SHALL remove that Room's enter button.
5. WHILE the Playthrough is at the Hallway, THE Scene SHALL show every entry of `level.hallwayFindings` as a Wall_Clause on the hallway walls (Requirement 15).
6. WHILE the Playthrough is at the Hallway, THE Scene SHALL show each Following_Ghost floating behind the camera.

### Requirement 9: Guided camera and mouse look

**User Story:** As a player who is new to 3D games, I want the camera to move for me, so that I can never get lost or stuck.

#### Acceptance Criteria

1. THE Guided_Camera SHALL move the camera only along fixed paths between fixed viewpoints for the Arrival, the Hallway, each Room, the Exit and the three Sunrise_Ending beats.
2. THE Game SHALL provide no keyboard walking, no physics and no collision.
3. WHEN the Playthrough moves to a new Beat or a new Room, THE Guided_Camera SHALL glide to the new viewpoint in at most 3 seconds.
4. WHILE the camera is at a viewpoint, THE Mouse_Look SHALL turn the camera towards the mouse pointer by at most 20 degrees left or right and at most 10 degrees up or down from the viewpoint's direction.
5. WHILE the mouse pointer is outside the Scene or has not moved since the Beat started, THE Mouse_Look SHALL keep the camera facing the viewpoint's direction.
6. WHILE the camera is gliding, THE Game SHALL ignore Game_Actions that move the Playthrough to another Room, so that two glides never overlap.

### Requirement 10: Darkness does the art

**User Story:** As a player, I want a dark house lit by my flashlight, so that the game looks spooky without heavy 3D models.

#### Acceptance Criteria

1. THE Scene SHALL use distance fog in every haunted-house Beat.
2. THE Flashlight SHALL point at the spot under the mouse pointer and SHALL point at the centre of the Scene while the pointer is outside the Scene or has not moved.
3. THE Scene SHALL keep the general light level low enough that Wall_Clause text is readable inside the Flashlight beam, while the HUD list of Requirement 15.4 gives the same text to every player.
4. WHILE the Quality_Setting is High, THE Scene SHALL apply bloom, a vignette and film grain as Postprocessing_Passes.
5. THE Scene SHALL build every model from Three.js geometry in code (boxes, planes, cylinders, spheres, extruded shapes and similar), with no imported 3D model files.

### Requirement 11: Quality setting

**User Story:** As a player on a slow laptop, I want a Low quality option, so that the game stays smooth.

#### Acceptance Criteria

1. THE HUD SHALL show a quality toggle with the two options "High" and "Low", with "High" selected when a Playthrough starts (Decision D4).
2. WHILE the Quality_Setting is Low, THE Scene SHALL apply no Postprocessing_Pass, SHALL limit the device pixel ratio to 1 and SHALL turn off real-time shadows.
3. WHEN the player changes the Quality_Setting, THE Scene SHALL apply the new setting within 1 second without restarting the Playthrough.

### Requirement 12: One room shell, five costumes

**User Story:** As the builder, I want one shared room layout dressed five ways, so that five rooms are possible in the time I have.

#### Acceptance Criteria

1. THE Room_Shell SHALL provide the shared room layout: the entrance, the floor, the walls, the ceiling, the place where the Boss_Ghost rises, the parchment for the clause, and at least six wall places for Wall_Clauses.
2. THE Game SHALL draw every Room with the Room_Shell and exactly one Room_Costume chosen by the Room's `monsterType`.
3. THE Room_Costume SHALL change only the props, the light colour, the ambient sound and the ghost's symbolic feature.
4. WHERE the Room's `monsterType` is `"Vampire"`, THE VampireRoom costume SHALL show a dining hall with a long table and red candlelight in the Vampire Monster_Colour.
5. WHERE the Room's `monsterType` is `"Zombie"`, THE ZombieRoom costume SHALL show a cellar lit in the Zombie Monster_Colour with a door that keeps creaking open.
6. WHERE the Room's `monsterType` is `"Phantom"`, THE PhantomRoom costume SHALL show a portrait gallery lit in the Phantom Monster_Colour where the portraits' eyes turn to follow the camera or the mouse pointer.
7. WHERE the Room's `monsterType` is `"Mummy"`, THE MummyRoom costume SHALL show a sealed crypt lit in the Mummy Monster_Colour with bandages and drifting dust.
8. WHERE the Room's `monsterType` is `"Werewolf"`, THE WerewolfRoom costume SHALL show a moonlit library lit in the Werewolf Monster_Colour where decorative words on open books rearrange.
9. THE WerewolfRoom costume SHALL rearrange only decorative words and SHALL show every Wall_Clause and the boss clause exactly as quoted.
10. WHILE the Playthrough is in a Room, THE Scene SHALL mount the Hallway and that one Room only, and SHALL mount no other Room.

### Requirement 13: Ghost appearance and glow

**User Story:** As a player, I want each ghost to look like its monster and glow by how bad its clause is, so that the game teaches the legend used on The Reckoning.

#### Acceptance Criteria

1. THE Game SHALL draw each Boss_Ghost as a translucent shape with an emissive material in its Monster_Colour and a slow floating or swaying idle motion, with no rigged character model.
2. THE Game SHALL give each Boss_Ghost the symbolic feature of its type: fangs for Vampire, dragging limbs for Zombie, many watching eyes for Phantom, bandages and chains for Mummy, and a wolf silhouette for Werewolf.
3. THE Severity_Glow function SHALL be a pure function that maps Haunting, Curse and Killer to glow strengths that strictly increase in that order.
4. WHERE the severity is Killer, THE Severity_Glow SHALL pulse at a rate of at most 1 pulse per second.
5. THE Game SHALL use the Severity_Glow function for Boss_Ghosts, Room doors and Wall_Clauses.
6. THE Game SHALL keep every ghost PG-13: no gore, no blood, no wounds and no graphic violence.

### Requirement 14: The ghost encounter

**User Story:** As a player, I want to face each room's worst clause as a ghost and decide its fate, so that I understand the clause and remember my choice.

#### Acceptance Criteria

1. WHEN the camera arrives in a Room, THE Scene SHALL flicker the Room's lights for at most 1 second and raise the Boss_Ghost within 3 seconds.
2. WHEN the Boss_Ghost has risen, THE HUD SHALL show the Room's `bossFinding.curseLine` as a subtitle.
3. WHEN the Boss_Ghost has risen, THE Scene SHALL show the Room's `bossFinding.quote` on aged parchment, and THE HUD SHALL show the same quote as text equal to `bossFinding.quote` character for character.
4. WHEN the Boss_Ghost has risen, THE HUD SHALL show the buttons "Banish it" and "Let it be", and THE Scene SHALL show matching clickable objects.
5. WHEN the player chooses "Banish it", THE HUD SHALL show one button per entry of `bossFinding.rewrites`, labelled "Rewrite 1", "Rewrite 2" and, when present, "Rewrite 3", each showing that rewrite's full text, plus a "Back" button that returns to the "Banish it" / "Let it be" choice.
6. WHEN the player picks a rewrite, THE Scene SHALL dissolve the Boss_Ghost into light within 2 seconds, and THE Playthrough_Reducer SHALL mark the Room as finished.
7. WHEN the player chooses "Let it be", THE Scene SHALL show the Boss_Ghost grinning and moving to float behind the camera within 2 seconds, THE Playthrough_Reducer SHALL mark the Room as finished, and the Boss_Ghost SHALL become a Following_Ghost.
8. WHEN a Room becomes finished, THE Guided_Camera SHALL return to the Hallway, unless every Room is now finished or skipped, in which case THE Playthrough SHALL move to the Exit.
9. THE Encounter SHALL use only text from the Level for the curse line, the quote and the rewrites, and SHALL add no invented clause text.

### Requirement 15: Wall text

**User Story:** As a player, I want the room's other clauses scrawled on the walls, so that I can read all the fine print, not only the worst clause.

#### Acceptance Criteria

1. WHILE the Playthrough is in a Room, THE Scene SHALL show the Room's `wallFindings` as Wall_Clauses on the Room_Shell's wall places, in `wallFindings` order.
2. THE Scene SHALL draw each Wall_Clause from its Finding's `quote`, in the colour of its Finding's `monsterType` with its Finding's Severity_Glow.
3. IF a Wall_Clause quote is longer than 240 characters, THEN THE Scene SHALL show the first 240 characters followed by "…" on the wall, while THE HUD list of criterion 15.4 SHALL show the full quote.
4. WHILE the Playthrough is at the Hallway or in a Room, THE HUD SHALL offer a "Read the walls" list that shows the full `quote` of every Wall_Clause of the current place, each with its monster icon and severity label.
5. IF a place has more Wall_Clauses than wall places, THEN THE Scene SHALL show as many Wall_Clauses as there are wall places, followed by a wall note "+{k} more in Read the walls", where k is the number not shown.
6. WHERE a Wall_Clause is an Easter_Egg_Finding, THE Scene and THE HUD SHALL show the Wink_Marker next to the clause text.
7. THE Scene SHALL draw Wall_Clause text with flat text (drei `<Text>` or a `CanvasTexture`), not with extruded `<Text3D>` geometry.

### Requirement 16: Skip room and leave early

**User Story:** As a player short on time, I want to skip a room or leave the house at any moment, so that the game stays short and never traps me.

#### Acceptance Criteria

1. WHILE the Playthrough is in a Room, THE HUD SHALL show a "Skip room" button.
2. WHEN the player activates "Skip room", THE Playthrough_Reducer SHALL mark the current Room as skipped and move the Playthrough back to the Hallway, or to the Exit when every Room is finished or skipped.
3. WHILE the Playthrough is at the Hallway or in a Room, THE HUD SHALL show a "Leave house early" button.
4. WHEN the player activates "Leave house early", THE Playthrough_Reducer SHALL move the Playthrough to the Exit.
5. WHILE the Playthrough is at the Exit or in the Sunrise_Ending, THE HUD SHALL show a "Skip to The Reckoning" button that ends the Playthrough (Requirement 5.5).

### Requirement 17: Exit and the move to The Reckoning

**User Story:** As a player, I want the ghosts I let be to follow me out of the house, so that I feel what ignoring a clause means before I see the results.

#### Acceptance Criteria

1. WHEN the Exit starts, THE Scene SHALL show the camera leaving through the open front door with every Following_Ghost drifting out behind the camera, and with no banished Boss_Ghost.
2. WHEN the Exit starts, THE HUD SHALL show the subtitle "{n} ghost follows you out…" when n is 1, "{n} ghosts follow you out…" when n is greater than 1, and "No ghosts follow you. The house lets you go." when n is 0, where n is the number of Following_Ghosts.
3. WHEN 15 seconds have passed since the Exit started, THE Game SHALL end the Playthrough (Requirement 5.5).
4. WHEN the Playthrough ends from the Exit, THE App SHALL show the Reckoning_Page.

### Requirement 18: Time budget and the 3-minute cap

**User Story:** As a player, I want the house to take about 2½ minutes and never more than 3 minutes of automatic sequences, so that the game respects my time.

#### Acceptance Criteria

1. THE Scripted_Time function SHALL be a pure function under `src/game/` that computes the Scripted_Time of a Level from fixed per-part budgets: Arrival 15 s, each camera glide at most 3 s, each ghost rise at most 3 s, each dissolve or attach at most 2 s, and Exit 15 s.
2. FOR ALL Levels with at most 4 Rooms, THE Scripted_Time function SHALL return a value of at most the Time_Cap (180 seconds).
3. FOR ALL Levels built by `generateLevel` from `src/level/generate.ts` (called from the tests only, never from the Game), THE Scripted_Time function SHALL return a value of at most `level.estimatedDurationSec`.
4. WHEN the Play_Clock reaches the Time_Cap while the Playthrough is at the Hallway or in a Room, THE HUD SHALL show the subtitle "The sun is nearly up. You may leave whenever you like." and SHALL highlight the "Leave house early" button (Decision D3).
5. THE Game SHALL leave every Encounter choice and every reading pause under the player's control, with no automatic choice made for the player.

### Requirement 19: Sunrise ending

**User Story:** As a player with a clean contract, I want a calm sunrise scene, so that I feel relief and still finish on The Reckoning.

#### Acceptance Criteria

1. WHEN the Sunrise_Ending starts, THE Scene SHALL show a dim small bedroom with a curtained window, a coffee mug and a computer, and THE Sound_Engine SHALL play a ticking alarm.
2. WHEN the Sunrise_Ending starts, THE HUD SHALL show the subtitle "Morning. Your alarm is ticking." and an "Open the curtains" button.
3. WHEN the player clicks the curtains in the Scene or activates "Open the curtains", THE Scene SHALL open the curtains, fill the room with light in the Sunrise_Colour within 3 seconds, and dissolve the faint decorative ghost silhouettes in that light.
4. WHILE the curtains are open, THE HUD SHALL show a "Drink the coffee" button and a "Go to the computer" button.
5. WHEN the player clicks the coffee mug in the Scene or activates "Drink the coffee", THE Sound_Engine SHALL play a sip sound and THE HUD SHALL show the subtitle "*sip* Much better."
6. WHEN the player clicks the computer in the Scene or activates "Go to the computer", THE Guided_Camera SHALL glide to the computer, and THE Scene and THE HUD SHALL show the Approve_Screen with the text "Approve this contract?" and two buttons both labelled "[YES]".
7. WHEN the player activates either "[YES]" button in the Scene or in the HUD, THE Game SHALL end the Playthrough (Requirement 5.5).
8. THE Sunrise_Ending SHALL show no ghost encounter, no Stinger and no light flicker.

### Requirement 20: Two ways to do everything

**User Story:** As a keyboard or screen reader user, I want every action in the 3D scene to have an HTML button, so that I can play the whole game with Tab and Enter.

#### Acceptance Criteria

1. THE HUD SHALL provide a native `<button>` for every Game_Action a player can take in the Scene: enter each Room, "Banish it", each "Rewrite n", "Let it be", "Back", "Skip room", "Leave house early", "Skip intro", "Skip to The Reckoning", "Open the curtains", "Drink the coffee", "Go to the computer" and both "[YES]" buttons.
2. THE HUD SHALL let the player reach every button with the Tab key and activate the focused button with the Enter key or the Space key.
3. WHEN the HUD shows a new set of choices (a new Beat, the Encounter choice, the rewrite list or the Approve_Screen), THE HUD SHALL move keyboard focus to the first new choice button.
4. THE HUD SHALL show a visible focus outline in the `DARK_THEME.focus` colour on the focused button.
5. WHEN the mouse pointer is over a clickable object in the Scene, THE Scene SHALL highlight the object and show a pointer cursor.
6. THE HUD SHALL show the clickable objects' names as text, so that colour is never the only cue.

### Requirement 21: Subtitles and announcements

**User Story:** As a player who cannot hear the sound or see the 3D scene well, I want every line as text, so that I miss nothing.

#### Acceptance Criteria

1. THE HUD SHALL show as a subtitle every line the Game presents: the Opening_Line, every curse line, the Exit line, the time-cap nudge and every Sunrise_Ending line.
2. THE HUD SHALL place subtitles in an element with `aria-live="polite"`, so that screen readers announce each new subtitle.
3. THE HUD SHALL show subtitles in the body font with a contrast ratio of at least 4.5:1 against the subtitle background, checked with `contrastRatio()` from `src/lib/theme.ts`.
4. WHEN the Playthrough moves to a new Beat or a new Room, THE HUD SHALL announce the new place by name, for example "Hallway" or "The Vampire room".

### Requirement 22: Reduced scares and reduced motion

**User Story:** As a player who is sensitive to scares or motion, I want calmer settings, so that I can enjoy the house safely.

#### Acceptance Criteria

1. WHILE Reduced_Scares is on, THE Scene SHALL show no light flicker and no sudden flash, and THE Sound_Engine SHALL play no Stinger.
2. WHILE Reduced_Scares is on, THE Scene SHALL raise each Boss_Ghost with a gentle fade of at least 1 second.
3. WHILE Reduced_Motion is on, THE Guided_Camera SHALL replace each glide with a cut or a fade of at most 0.5 seconds.
4. WHILE Reduced_Motion is on, THE Scene SHALL show the Killer Severity_Glow as steady with no pulse, SHALL stop ghost idle motion and SHALL turn off Mouse_Look.
5. THE Scene SHALL flash or flicker at most 3 times in any one second in every setting.
6. WHEN the player changes "Reduced scares" in the Comfort_Controls during a Playthrough, THE Game SHALL apply the new setting within 1 second without restarting the Playthrough.

### Requirement 23: Procedural sound

**User Story:** As a player, I want creaks, drones and sips that follow my mute and volume settings, so that the house sounds spooky and never surprises me against my wishes.

#### Acceptance Criteria

1. THE Sound_Engine SHALL make every sound at run time with the Web Audio API, with no audio file and no copyrighted music.
2. THE Sound_Engine SHALL provide at least these sounds: a door creak, an ambient drone for the Hallway, an ambient drone per Room_Costume, a ghost-rise Stinger, a dissolve chime, an alarm tick and a coffee sip.
3. THE Sound_Engine SHALL set its master gain to `preferences.volume` while `preferences.muted` is false, and to 0 while `preferences.muted` is true.
4. WHEN the player changes "Mute" or "Volume" in the Comfort_Controls, THE Sound_Engine SHALL apply the new value within 200 milliseconds.
5. WHEN the browser blocks audio until a user gesture, THE Sound_Engine SHALL start on the player's next click or key press on the Game_Page, and THE Playthrough SHALL continue without waiting for sound.
6. IF the Web Audio API is not available, THEN THE Game SHALL play the Playthrough silently with all subtitles shown.

### Requirement 24: Leaving the page and coming back

**User Story:** As a player, I want the house to go quiet when I leave it, so that sound and 3D work do not keep running behind The Reckoning.

#### Acceptance Criteria

1. WHEN the Game_Page is hidden or removed (including when Cache Components hides the page with React `<Activity>`), THE Sound_Engine SHALL stop every sound within 500 milliseconds.
2. WHEN the Game_Page is hidden or removed, THE Scene SHALL stop drawing frames and SHALL release its WebGL context.
3. WHEN the player navigates to `/game` again, THE Game SHALL start a new Playthrough at its first Beat (Decision D7).
4. WHEN a new Playthrough starts, THE Game SHALL keep every choice already stored in the session until the player makes a new choice for the same Boss_Ghost.

### Requirement 25: When 3D cannot run

**User Story:** As a player on a browser without WebGL, I want a text version of the house, so that I can still make my choices and reach The Reckoning.

#### Acceptance Criteria

1. IF the browser cannot create a WebGL context when the Scene loads, THEN THE Game SHALL run the Text_Only_House: the same Playthrough_Reducer, HUD, subtitles, quotes and choices, with no Scene.
2. IF the WebGL context is lost during a Playthrough, THEN THE Game SHALL switch to the Text_Only_House and keep the current Playthrough_State.
3. WHILE the Text_Only_House is running, THE HUD SHALL show the notice "Your browser can't show the 3D house, so here is the text version."
4. IF the Scene code fails to download, THEN THE Game_Client SHALL show the Text_Only_House.

### Requirement 26: No network calls and no unlisted assets

**User Story:** As the builder, I want the game to work offline from the AI and to use only licensed assets, so that judges can always play and the repo stays clean.

#### Acceptance Criteria

1. WHILE a Playthrough is running, THE Game SHALL send no request to `/api/analyze`, to `/api/madame-clause`, or to any origin other than the App's own origin.
2. THE Game SHALL draw the Wink_Marker and all wall text without downloading any font or glyph file from another origin (Assumption 4).
3. WHEN a font, texture or other asset file is added for the Game, THE App SHALL list that file in `ASSETS-LICENSES.md` with its path, source URL and licence.
4. THE Game SHALL use only fonts under the SIL Open Font License or CC0, preferring the Creepster and Atkinson Hyperlegible Next fonts already listed in `ASSETS-LICENSES.md`.

### Requirement 27: Dependencies

**User Story:** As the builder, I want only the agreed 3D libraries added, in versions that work with React 19, so that installs are clean and nothing breaks.

#### Acceptance Criteria

1. THE App SHALL add only `three`, `@types/three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` and `postprocessing` as new packages for this spec.
2. THE App SHALL use versions of the packages in criterion 27.1 whose published peer dependencies accept the installed `react` and `react-dom` 19.3.0, installed without `--force` and without `--legacy-peer-deps`.
3. IF the design needs any package outside criterion 27.1, THEN THE design document SHALL state why the existing stack cannot do the job before the package is added.
4. THE Game SHALL compile under TypeScript strict mode, and every use of `any` in the Game SHALL carry a comment explaining why.

### Requirement 28: Performance

**User Story:** As a player on a 2021 mid-range laptop, I want the house to run smoothly, so that the scares land.

#### Acceptance Criteria

1. THE Scene SHALL draw at most 100,000 triangles per frame, as reported by the renderer's `info.render.triangles`.
2. WHILE the Quality_Setting is Low, THE Scene SHALL keep at least 30 frames per second on a mid-range 2021 laptop in Chrome (checked by hand during playtests and noted in `BUILD-LOG.md`).
3. THE Game SHALL create each Room's meshes and sounds only when the Playthrough enters that Room, and SHALL dispose of them when the Playthrough leaves that Room.

### Requirement 29: Unit and property-based tests

**User Story:** As the builder, I want the game logic covered by fast tests, so that I can change the 3D scene without breaking the flow.

#### Acceptance Criteria

1. THE test suite SHALL include fast-check property tests under `tests/property/` for the Finding_Matcher (criteria 4.2–4.5), the Playthrough_Reducer (criteria 6.3–6.8) and the Scripted_Time function (criteria 18.2 and 18.3), using Level generators that cover 0 to 4 Rooms, 2 and 3 rewrites, Wall_Clauses, Easter_Egg_Findings and Findings with the same quote at different positions.
2. THE test suite SHALL include Vitest unit tests under `tests/unit/` for the Opening_Line builder (criteria 7.2 and 7.3), the Severity_Glow function (criteria 13.3 and 13.4), the Exit subtitle wording (criterion 17.2) and the rewrite-number to rewrite-index mapping (criterion 5.1).
3. THE Import_Boundary_Test SHALL include the game checks in Requirement 3.4 and Requirement 3.5.
4. WHEN `npx vitest run` runs, THE test suite SHALL pass with no failing test.

### Requirement 30: End-to-end tests and the visual diary

**User Story:** As the builder, I want automated play-throughs with screenshots, so that I can see what was built and catch broken rooms.

#### Acceptance Criteria

1. THE end-to-end suite SHALL run the Scene in Playwright's Chromium with a software WebGL renderer (for example SwiftShader launch flags) set in `playwright.config.ts`.
2. THE Game SHALL set the Scene_Ready_Signal after the Scene has drawn the first frame of each Beat, and THE end-to-end tests SHALL wait for the Scene_Ready_Signal before each screenshot.
3. THE end-to-end suite SHALL include a Hollow Pines play-through that skips the intro, banishes the Vampire Boss_Ghost with "Rewrite 1", lets the Werewolf Boss_Ghost be, skips the Zombie Room, reaches the Reckoning_Page, and checks that the Verdict shows "You banished 1 ghost. 1 still follows you."
4. THE Hollow Pines play-through SHALL check that `sessionStorage` holds `banishedChoices` with the Vampire boss's Finding_Index mapped to 0, and `ignoredIndices` containing the Werewolf boss's Finding_Index.
5. THE end-to-end suite SHALL include a Sunny Side play-through that opens the curtains, drinks the coffee, goes to the computer, activates one "[YES]" button, and checks that the Reckoning_Page shows "No curses found".
6. THE end-to-end suite SHALL include a SpectreSocial check that the Hallway shows 3 doors (Phantom, Mummy, Werewolf) and that the "Read the walls" list shows the easter egg clause with the Wink_Marker.
7. THE end-to-end suite SHALL include a keyboard-only play-through of at least one Room that uses only the Tab, Enter and Space keys.
8. THE end-to-end tests SHALL record every network request made during a Playthrough and SHALL fail when any request goes to `/api/analyze`, `/api/madame-clause` or another origin (criterion 26.1).
9. THE end-to-end tests SHALL save at least these Visual_Diary screenshots in `screenshots/`: `game-arrival-hollow-pines.png`, `game-hallway-hollow-pines.png`, `game-vampire-room-hollow-pines.png`, `game-ghost-encounter-vampire.png`, `game-exit-following-ghosts.png`, `game-hallway-spectresocial-easter-egg.png`, `sunrise-bedroom-dim.png`, `sunrise-curtains-open.png` and `sunrise-approve-screen.png`.
10. THE existing end-to-end tests in `tests/e2e/flow-sample.test.ts`, `tests/e2e/flow-upload.test.ts` and `tests/e2e/madame.test.ts` SHALL reach the Reckoning_Page through the new Game controls (for example "Skip intro" then "Leave house early" then "Skip to The Reckoning") instead of the removed "Proceed to The Reckoning" button.
11. THE end-to-end tests for this spec SHALL use only Sample contracts and SHALL make 0 requests to each API route, and each new test file's header comment SHALL state its request share as 0 (the e2e request budget in `structure.md`).
12. WHEN `npx playwright test` runs, THE end-to-end suite SHALL pass with no failing test.

### Requirement 31: First-person upgrade (Pass 1)

This requirement was added after the first release and supersedes Requirement 9.1, 9.2, 9.4 and 9.5 and the "no free WASD walking" line in the Introduction where they conflict. Requirements 9.3 and 9.6 (glides of at most 3 s, room changes ignored mid-glide) still hold for the glide into each space.

**User Story:** As a player, I want to walk through Fine Print Manor in first person on a full screen, so that the house feels like a real place to explore.

#### Acceptance Criteria
1. WHILE the 3D Scene runs, THE Game_Page SHALL show the game as a full-viewport layer (100vw × 100dvh) that covers the site header, with the HUD drawn over the canvas. THE Text_Only_House SHALL stay a normal, scrollable page with TEXT_ONLY_NOTICE.
2. THE Comfort_Controls SHALL appear exactly once on screen while the game runs, inside the game's top bar.
3. WHEN the Playthrough enters a new Beat or Room, THE Guided_Camera SHALL glide to that space's spawn viewpoint (or cut under Reduced_Motion) and then hand control to the player.
4. AFTER the glide, THE player SHALL be able to walk with W, A, S, D or the arrow keys at about 3.2 m/s, clamped to one axis-aligned walkable box per space (Hallway, Room, Bedroom). THE Game SHALL not walk during a glide, the Arrival or the Exit, or while focus is in the "Read the walls" drawer, the rewrite menu or a form field.
5. WHEN the player clicks empty scene, THE Game SHALL request Pointer Lock for 360° look with pitch clamped; Esc SHALL release it. WHEN Pointer Lock is refused, THE Game SHALL keep hover look and add drag look.
6. WHILE the crosshair or pointer rests on an interactive object within reach, THE HUD SHALL show a prompt naming the action, and E (or a click while locked) SHALL send the same Game_Action as the matching HUD button. Aiming at a wall clause and pressing E SHALL open "Read the walls" at that clause.
7. WHILE Pointer Lock is active, THE Flashlight SHALL point along the view direction; otherwise it SHALL follow the pointer (Requirement 10.2).
8. Every HUD button SHALL keep its accessible name, so keyboard-only play (Requirement 20) and the existing end-to-end selectors keep working. Walking SHALL add no scripted time (Requirement 18).
