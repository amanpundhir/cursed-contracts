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
│   │   ├── page.tsx                #   Landing
│   │   ├── summoning/page.tsx      #   Loading / analysis screen
│   │   ├── choice/page.tsx         #   Enter the house vs. show results
│   │   ├── lures/page.tsx          #   The two lure screens
│   │   ├── game/page.tsx           #   Fine Print Manor (3D)
│   │   ├── reckoning/page.tsx      #   The Reckoning
│   │   └── api/
│   │       └── analyze/route.ts    #   Upload + AI analysis endpoint
│   │
│   ├── reckoning/                  # The Reckoning UI components
│   │   ├── Verdict.tsx
│   │   ├── GlowingDocument.tsx
│   │   ├── CurseList.tsx
│   │   ├── ClauseCard.tsx
│   │   ├── MadameClause.tsx
│   │   └── ExorcismKit.tsx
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
│   ├── analysis/                   # Contract analysis
│   │   ├── extract.ts              #   pdf.js text extraction
│   │   ├── prompt.ts               #   LLM prompt and structured output schema
│   │   ├── validate.ts             #   Trust-rule enforcement (quote lookup, type checks)
│   │   └── types.ts                #   Shared TypeScript types (Finding, LevelDescription, …)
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
│
├── tests/
│   ├── unit/                       # Vitest unit tests
│   ├── property/                   # fast-check property-based tests
│   └── e2e/                        # Playwright end-to-end tests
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

The **`LevelDescription`** type (defined in `src/analysis/types.ts`) is the **only data structure** that connects:

1. the contract analysis (`src/analysis/`)
2. the 3D game (`src/game/`)
3. The Reckoning (`src/reckoning/`)

Neither the game nor The Reckoning imports from `src/analysis/` directly. Everything they need comes from a `LevelDescription` object. This keeps the three areas independently testable and replaceable.

---

## Keeping game-design.md in sync

`game-design.md` has `inclusion: fileMatch` with `fileMatchPattern: "src/game/**"`. If the 3D game folder is ever moved or renamed, that pattern must be updated in `.kiro/steering/game-design.md` at the same time, or the steering file will stop loading when working on game code.
