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
│   │   ├── game/page.tsx           #   Fine Print Manor (placeholder until the 3D game spec)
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
│   ├── game/                       # 3D game — Fine Print Manor
│   │   ├── Scene.tsx               #   Root R3F canvas
│   │   ├── camera/                 #   Guided camera paths
│   │   ├── hallway/                #   Hallway mesh and wall text
│   │   ├── rooms/                  #   Room shell + per-type costumes
│   │   │   ├── RoomShell.tsx
│   │   │   ├── VampireRoom.tsx
│   │   │   ├── ZombieRoom.tsx
│   │   │   ├── PhantomRoom.tsx
│   │   │   ├── MummyRoom.tsx
│   │   │   └── WerewolfRoom.tsx
│   │   ├── ghost/                  #   Ghost encounter (rise, curse line, choice)
│   │   ├── sunrise/                #   Sunrise ending
│   │   └── effects/                #   Flashlight, fog, grain, vignette, bloom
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
│   ├── assets/                     # Static assets (models, textures, sounds, fonts)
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
- `/game` renders `GameClient.tsx`, the only `src/app/` file that reaches `src/game/`, and only through `next/dynamic(() => import("@/game/GameRoot"), { ssr: false })`. Its other imports come from `src/lib/` and sibling components.
- After the sessionStorage round trip, findings are copies. The game must find a room's boss in `allFindings` by `startIndex`/`endIndex`/`quote`, never by object identity.

---

## E2E request budget

All e2e files share one dev server, and each API route allows 10 requests per minute. Keep each endpoint at **≤ 10 requests** across the whole suite, and state each file's share in its header comment. Mock LLM replies live in `tests/e2e/fixtures/` (`analyze-mock.json`, `madame-mock.json`).

---

## Keeping game-design.md in sync

`game-design.md` has `inclusion: fileMatch` with `fileMatchPattern: "src/game/**"`. If the 3D game folder is ever moved or renamed, that pattern must be updated in `.kiro/steering/game-design.md` at the same time, or the steering file will stop loading when working on game code.
