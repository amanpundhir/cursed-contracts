---
inclusion: always
---

# Structure — Cursed Contracts

Full brief is at `docs/design-brief.md` — open it only when a task needs detail not covered here.

---

## Folder layout

```
/
├── src/
│   ├── app/                        # Next.js pages and API routes
│   │   ├── layout.tsx              #   Fonts, SiteHeader, PreferencesEffect
│   │   ├── globals.css             #   Theme variables, glow classes, calm/reading modes
│   │   ├── page.tsx                #   Landing
│   │   ├── summoning/page.tsx      #   Loading / analysis screen
│   │   ├── choice/page.tsx         #   Enter the house vs. show results
│   │   ├── lures/page.tsx          #   The two lure screens
│   │   ├── game/page.tsx           #   Fine Print Manor (renders GameClient)
│   │   ├── reckoning/page.tsx      #   The Reckoning
│   │   ├── _components/            #   Shared page parts (underscore = not a route)
│   │   │   ├── SiteHeader.tsx, ComfortControls.tsx, PreferencesEffect.tsx  # header; reduced scares, mute, volume
│   │   │   ├── PageHeading.tsx, ThemedLoading.tsx, RecoveryScreen.tsx      # shared headings, loading, "no session" screen
│   │   │   ├── SampleCards.tsx, UploadForm.tsx                            # Landing: pick a sample / upload a PDF
│   │   │   ├── SummoningClient.tsx, Candle.tsx                            # Summoning scene
│   │   │   ├── ChoiceClient.tsx, LuresClient.tsx                          # Choice and Lures screens
│   │   │   └── GameClient.tsx                                             # /game: session check, loads src/game/ client-only
│   │   └── api/
│   │       ├── analyze/route.ts    #   Upload + AI analysis endpoint
│   │       └── madame-clause/route.ts  # Madame Clause chat endpoint
│   │
│   ├── reckoning/                  # The Reckoning (imports only from src/lib/)
│   │   ├── ReckoningView.tsx       #   Page body: wires the parts below to the session
│   │   ├── Verdict.tsx
│   │   ├── GlowingDocument.tsx
│   │   ├── CurseList.tsx
│   │   ├── ClauseCard.tsx
│   │   ├── MadameClause.tsx
│   │   ├── ExorcismKit.tsx
│   │   ├── spans.ts                #   Pure: document → highlighted segments
│   │   ├── summary.ts              #   Pure: playthrough summary for the Verdict
│   │   ├── filter.ts               #   Pure: curse-list filtering
│   │   ├── kit.ts                  #   Pure: rewrites and negotiation email text
│   │   ├── offlineNotes.ts         #   Pure: Madame's fallback notes when the AI is offline
│   │   ├── madameClient.ts         #   Browser call to /api/madame-clause
│   │   └── madameText.ts           #   Pure: Madame panel and "Ask Madame" wording
│   │
│   ├── game/                       # 3D game — Fine Print Manor (imports only src/game/ and src/lib/)
│   │   ├── GameRoot.tsx            #   One playthrough: reducer, HUD, sound host; lazy-loads Scene
│   │   ├── Scene.tsx               #   Root R3F <Canvas>: picks what to draw per beat and room
│   │   ├── useReducedMotion.ts     #   Live `prefers-reduced-motion` hook
│   │   ├── state/                  #   Pure game flow (no React, no Three.js)
│   │   │   ├── playthrough.ts      #     Playthrough_State type and initial state
│   │   │   ├── actions.ts          #     Game_Action: every event the HUD and Scene send
│   │   │   ├── reducer.ts          #     playthroughReducer: the only flow transitions
│   │   │   ├── encounter.ts        #     Ghost encounter phases, timings, choice menu
│   │   │   ├── sessionWrites.ts    #     Boss choice → recordBanish / recordLetItBe
│   │   │   └── frameKey.ts         #     Names the place being drawn (scene-ready signal)
│   │   ├── logic/                  #   Pure helpers (no React, no Three.js)
│   │   │   ├── openingLine.ts, exitLine.ts   # Front-door and leaving subtitles
│   │   │   ├── rewrite.ts          #     "Rewrite n" button → rewrite index
│   │   │   ├── severityGlow.ts     #     Glow strength per severity
│   │   │   ├── flicker.ts          #     Room-light flicker on arrival
│   │   │   ├── findFinding.ts      #     findFindingIndex: match a finding after the session round trip
│   │   │   ├── scriptedTime.ts     #     Scripted-time budget (3-minute cap)
│   │   │   ├── layoutClause.ts     #     Wall-clause word wrap and 240-char truncation
│   │   │   └── doorSwing.ts        #     Front-door swing timing
│   │   ├── hud/                    #   HTML overlay (no Three.js)
│   │   │   ├── Hud.tsx             #     Full-screen overlay (or text-only page): subtitles, crosshair, a button for every action
│   │   │   ├── hudTheme.ts         #     HUD colours from DARK_THEME
│   │   │   ├── ReadTheWalls.tsx    #     Full text of the wall clauses in this place
│   │   │   └── QualityToggle.tsx   #     High / Low quality switch
│   │   ├── camera/
│   │   │   ├── viewpoints.ts       #     Pure: spawn viewpoints per space and glide plans
│   │   │   ├── mouseLook.ts        #     Pure: hover look (pointer free) and the shared LookState type
│   │   │   ├── walk.ts             #     Pure: walkable box per space, WASD / arrow movement, heading maths
│   │   │   ├── aim.ts              #     Pure: ccInteraction tags, reach, crosshair hit picking
│   │   │   ├── pointerLock.ts      #     Browser helpers: Pointer Lock, "focus owns the keys"
│   │   │   ├── GuidedCamera.tsx    #     Glides to each spawn, then first-person walking and look
│   │   │   └── AimProbe.tsx        #     Crosshair raycast: HUD prompt and the E key
│   │   ├── hallway/
│   │   │   ├── FrontDoor.tsx       #     Stone house front with the castle double door (Arrival and Exit)
│   │   │   ├── Door.tsx            #     One room's dark oak door, brass nameplate, light leaking from the gap
│   │   │   ├── doorMist.ts         #     Floor-mist and light-sliver shaders for waiting doors
│   │   │   ├── Hallway.tsx         #     Corridor, doors, wall clauses, following ghosts
│   │   │   ├── hallwayPlaces.ts    #     Pure: corridor layout and wall places
│   │   │   ├── ExitScene.tsx       #     Leaving the house with the following ghosts
│   │   │   └── exitGhosts.ts       #     Pure: exit ghost paths and timing
│   │   ├── rooms/                  #   One room shell + per-type costumes
│   │   │   ├── costume.ts          #     The RoomCostume contract (props, lights, surfaces, walk obstacles)
│   │   │   ├── costumes.ts         #     Monster type → costume registry, shared room layout
│   │   │   ├── RoomShell.tsx       #     Shared room: PBR walls, wainscot, door, ghost spot, wall clauses
│   │   │   ├── roomGeometry.ts     #     Pure: shared room sizes (parchment, wainscot, walkway, prop triangle budget)
│   │   │   ├── Candlestick.tsx     #     Low-poly lathe candlestick (stands in for the 213k-triangle model)
│   │   │   ├── wallPlaces.ts       #     Pure: room wall places and clause assignment
│   │   │   ├── VampireRoom.tsx, ZombieRoom.tsx, PhantomRoom.tsx, MummyRoom.tsx, WerewolfRoom.tsx  # costumes
│   │   │   └── werewolfWords.ts    #     Pure: the library's shifting words
│   │   ├── ghost/
│   │   │   ├── Ghost.tsx           #     Boss wraith: gothic_statue, dissolve shader, face void, eye glints, monster feature
│   │   │   ├── wraithMaterial.ts   #     Wraith shader patch: hem dissolve, Fresnel rim, pull to black
│   │   │   ├── WraithMist.tsx      #     Ash and smoke points around the boss (fewer on Low, still under reduced motion)
│   │   │   ├── WraithSilhouette.tsx #    Light lathe wraith for the Following_Ghosts (hallway and Exit)
│   │   │   ├── Encounter.tsx       #     Rise, curse line, slate plaques and parchment in the room
│   │   │   ├── encounterLayout.ts  #     Pure: where the plaques and the parchment stand
│   │   │   └── shape.ts            #     Pure: wraith dimensions, outline, face void and eye placement
│   │   ├── sunrise/
│   │   │   ├── SunriseEnding.tsx   #     Clean-contract bedroom at dawn
│   │   │   ├── bedroomLayout.ts    #     Pure: bedroom layout
│   │   │   └── sunriseLight.ts     #     Pure: curtains, light and fading ghosts over time
│   │   ├── effects/
│   │   │   ├── manorAssets.ts      #     The ONLY loader of public/models + public/textures (useGLTF, PBR maps, preload, dispose)
│   │   │   ├── assetIds.ts         #     Pure: model and texture ids, tile sizes, model triangle counts
│   │   │   ├── ModelInstances.tsx  #     Instanced copies of one manor model (chairs, barrels)
│   │   │   ├── PbrMaterial.tsx     #     meshStandardMaterial in one CC0 PBR texture set
│   │   │   ├── ManorEnvironment.tsx #    Very dim procedural environment map (PMREM, no HDR file)
│   │   │   ├── Fog.tsx             #     Distance fog
│   │   │   ├── Flashlight.tsx      #     Hand-held vintage_flashlight model, spotlight + light cone from its lens
│   │   │   ├── DustMotes.tsx       #     Dust in the air that lights up in the beam (High, no reduced motion)
│   │   │   ├── Effects.tsx         #     High-quality bloom, ACES tone mapping, vignette, film grain
│   │   │   ├── NoBloom.tsx         #     Keeps readable surfaces out of the bloom
│   │   │   ├── quality.ts          #     Pure: what High / Low changes
│   │   │   ├── atmosphere.ts       #     Pure: fog, night colour and flashlight per beat
│   │   │   ├── toneMapping.ts      #     Pure: ACES maths and exposure (ink contrast checks)
│   │   │   ├── handRig.ts          #     Pure: head bob, wall distance, hand pull-back
│   │   │   ├── flashlightAim.ts    #     Pure: where the flashlight points
│   │   │   └── triangleCount.ts    #     Pure: triangle budget probe for the e2e check
│   │   ├── text/
│   │   │   ├── drawClause.ts       #     Paints a clause on a 2D canvas (page font, no font files)
│   │   │   └── ClausePlane.tsx     #     Clause plane with a CanvasTexture
│   │   ├── sound/                  #   Procedural Web Audio, no sound files, no Three.js
│   │   │   ├── SoundEngine.ts      #     Sound_Engine: loops, stingers, volume, mute
│   │   │   ├── voices.ts           #     Oscillator and noise recipes
│   │   │   ├── GameSound.ts        #     Type-only interface the components see
│   │   │   └── soundHost.ts        #     Owns the engine for one GameRoot
│   │   └── webgl/
│   │       └── probe.ts            #     hasWebGL(): else the Text_Only_House
│   │
│   ├── analysis/                   # Contract analysis and Madame Clause (server side, except extract.ts)
│   │   ├── extract.ts              #   pdf.js text extraction (browser only)
│   │   ├── errors.ts               #   Error types shared by browser and server
│   │   ├── analyze.ts              #   Orchestrator: prompt → LLM → validator
│   │   ├── prompt.ts               #   LLM prompt and structured output schema
│   │   ├── validate.ts             #   Trust-rule enforcement (quote lookup, type checks)
│   │   ├── llm-adapter.ts          #   The only file that talks to an LLM provider (callLlm, chatLlm)
│   │   ├── madamePrompt.ts         #   Madame Clause prompt, reply schema, request schema
│   │   └── madame.ts               #   askMadameClause() and reply checks (quotes, disclaimer)
│   │
│   ├── level/                      # Level generator
│   │   ├── generate.ts             #   findings → LevelDescription (rooms, path, score)
│   │   └── score.ts                #   Curse score and verdict
│   │
│   ├── samples/                    # Sample contracts and their pre-built levels
│   │   ├── hollow-pines/
│   │   │   ├── contract.txt
│   │   │   └── level.json          #   Pre-computed LevelDescription (no AI call needed)
│   │   ├── bloodbank-fitness/
│   │   ├── spectresocial/
│   │   ├── graveyard-shift/
│   │   └── sunny-side/
│   │
│   ├── assets/                     # Imported assets (empty .gitkeep folders; sound and wall text are procedural)
│   │   ├── models/
│   │   ├── textures/
│   │   ├── sounds/
│   │   └── fonts/
│   │
│   └── lib/                        # Shared utilities, hooks, constants
│       ├── types.ts                #   Shared types (Finding, AnalysisResult, LevelDescription, …)
│       ├── schemas.ts              #   zod schemas for Finding, LevelDescription, analyze response
│       ├── constants.ts            #   Size limits, notices, disclaimer lines, Madame limits
│       ├── session.ts              #   Session store (sessionStorage), no React
│       ├── useSession.ts           #   React hooks over the session store
│       ├── samples.ts              #   Loads the 5 sample contracts + level.json
│       ├── analysisClient.ts       #   Browser call to /api/analyze → LevelDescription
│       ├── monsters.ts             #   Display data per monster (name, icon, meaning)
│       ├── theme.ts                #   Colour and glow tokens, contrastRatio()
│       ├── format.ts               #   formatPlayTime()
│       ├── rateLimit.ts            #   In-memory rate limiters for both API routes
│       └── raw-imports.d.ts        #   Types for `*.txt?raw` imports
│
├── public/
│   ├── models/<id>/                # CC0 Poly Haven glTF models (1K): <id>_1k.gltf, *.bin, textures/
│   └── textures/<id>/              # CC0 Poly Haven PBR textures (1K): diff, nor_gl, rough .jpg
├── scripts/
│   └── fetch-polyhaven-assets.mjs  # Downloads (MD5-checked) the Poly Haven assets above
│
├── tests/
│   ├── unit/                       # Vitest unit tests
│   ├── property/                   # fast-check property-based tests (shared generators in arbitraries/)
│   └── e2e/                        # Playwright end-to-end tests
│       └── fixtures/               #   analyze-mock.json, madame-mock.json (mock LLM replies)
│
├── screenshots/                    # Playwright visual build diary (not committed)
├── ASSETS-LICENSES.md
├── BUILD-LOG.md
├── .env.example
└── .kiro/
    ├── steering/
    ├── specs/
    └── hooks/
```

---

## Naming conventions

- **Components:** PascalCase (`GlowingDocument.tsx`).
- **Utilities, hooks, plain functions:** camelCase (`generate.ts`, `useGhostState.ts`).
- **Sample contracts:** one folder per contract, slug-cased (`hollow-pines/`), always with both `contract.txt` and `level.json`.
- **Tests:** mirror the `src/` path under `tests/unit/` or `tests/property/`.

---

## Room-ranking rule (level generator)

When a document has findings from more than four monster types, the level generator picks the four types that become rooms and demotes the rest to hallway walls. The ranking is:

1. **Most-severe finding** in the type — Killer beats Curse beats Haunting.
2. **Tie-break 1:** number of findings in the type (more wins).
3. **Tie-break 2:** fixed priority order — Vampire, Zombie, Mummy, Phantom, Werewolf.

Demoted types still appear in full on The Reckoning and their clauses are scrawled on the hallway walls.

**Property-based tests must verify** that for any set of findings: the room count never exceeds 4, every finding appears on The Reckoning regardless of demotion, and the ranking algorithm always produces a deterministic result.

---

## SpectreSocial easter egg

The SpectreSocial sample contract (`src/samples/spectresocial/`) always has exactly **3 rooms** (Phantom, Werewolf, Mummy). It contains a single "easter egg" finding — a clause about giving away your firstborn — which is:

- **not** a monster type and **never** gets a room.
- shown on a hallway wall with a 😉 wink marker.
- shown on The Reckoning with the same wink marker and a lighthearted explanation.

The easter egg finding has its own type value `"easter-egg"` in the `LevelDescription` schema so the game and Reckoning can render it differently from real monster findings.

---

## The one-connection rule

The **`LevelDescription`** type (defined in `src/lib/types.ts`) is the **only data structure** that connects:

1. the contract analysis (`src/analysis/`)
2. the 3D game (`src/game/`)
3. The Reckoning (`src/reckoning/`)

Neither the game nor The Reckoning imports from `src/analysis/` directly. Everything they need comes from a `LevelDescription` object. This keeps the three areas independently testable and replaceable.

`tests/unit/import-boundaries.test.ts` checks these rules. Details:

- **One exception:** the Landing upload form (`src/app/_components/UploadForm.tsx`) imports the browser-only Extractor (`src/analysis/extract.ts`, plus its error type) so PDFs are read in the browser. No other page or component imports `src/analysis/`.
- `src/reckoning/` imports only from `src/lib/`. It never imports `src/app/`: `ThemedLoading` and `RecoveryScreen` are passed to `ReckoningView` as props by `src/app/reckoning/page.tsx`.
- `/game` renders `GameClient.tsx`, the only `src/app/` file that reaches `src/game/`, and only through `next/dynamic(() => import("@/game/GameRoot"), { ssr: false })`. Its other imports come from `src/lib/` and sibling components. `GameRoot` in turn lazy-loads `Scene` with `React.lazy`, so the 3D chunk loads last.
- Models and textures load only through `src/game/effects/manorAssets.ts`: no other file names an asset loader (`useGLTF`, `useLoader`, `TextureLoader`, …), and `hud/`, `state/`, `logic/`, `sound/` and the pure helpers never reach it.
- `src/game/` imports only from `src/lib/` and `src/game/`, and never `next` or `next/*` (navigation stays in `GameClient`). Three.js packages (`three`, `@react-three/*`, `postprocessing`) are imported only under `src/game/`, and never reached from `hud/`, `state/`, `logic/`, `sound/` or the pure helpers (the `PURE_HELPERS` list in the test). `src/game/` imports no audio or font files.
- After the sessionStorage round trip, findings are copies. The game finds a room's boss in `allFindings` with `findFindingIndex` (`src/game/logic/findFinding.ts`), matching `startIndex` + `endIndex` + `quote`, never with `indexOf` or object identity.

The same test enforces these game rules. It tracks `import type` separately: the pure helpers may not import React or Three.js even as types, and `sound/GameSound.ts` must be type-only.

---

## E2E request budget

All e2e files share one dev server, and each API route allows 10 requests per minute. Keep each endpoint at **≤ 10 requests** across the whole suite, and state each file's share in its header comment. Mock LLM replies live in `tests/e2e/fixtures/` (`analyze-mock.json`, `madame-mock.json`).

- Game e2e files use `guardNetwork` from `tests/e2e/helpers/game.ts` (it fails the test on any request to `/api/analyze`, `/api/madame-clause` or another origin) and state "0 requests" in their header.
- The files that draw the real 3D scene run in the `chromium-webgl` project (SwiftShader, 2 workers), after the main `chromium` project finishes. Add new WebGL files to `WEBGL_TESTS` in `playwright.config.ts`.

---

## Keeping game-design.md in sync

`game-design.md` has `inclusion: fileMatch` with `fileMatchPattern: "src/game/**"`. If the 3D game folder is ever moved or renamed, that pattern must be updated in `.kiro/steering/game-design.md` at the same time, or the steering file will stop loading when working on game code.
