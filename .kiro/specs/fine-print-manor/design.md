# Design Document

## Overview

This design replaces the `/game` placeholder with **Fine Print Manor**: a short, guided 3D haunted house the player walks through before The Reckoning. Every bad clause in the contract becomes a ghost. The player reads the fine print by flashlight, meets each room's boss ghost, and chooses to **banish** it (pick a fairer rewrite) or **let it be** (the ghost follows them out). A clean contract plays a calm **sunrise** ending instead. Either way the run ends on The Reckoning.

The guiding idea is a hard split between **pure logic** and **the 3D scene**:

- **Pure logic** (plain TypeScript, no React, no Three.js, no browser APIs) holds the whole game flow: the playthrough state machine, the finding lookup, the time budget, the opening-line text, the severity-to-glow mapping, the rewrite-number mapping, and the wall-text line layout. This code is fast to unit- and property-test, and it is the single source of truth both the 3D scene and the on-screen HTML controls read from.
- **The 3D scene** (React Three Fiber) only *draws* the current state and *reports* player clicks back as actions. It never decides anything on its own.

Why this split matters for a solo builder: the 3D parts are the slowest and flakiest to test. By keeping every real decision in pure functions, you can prove the game "can never get the player stuck", "never shows more than 4 rooms", and "always finishes under the time cap" with fast tests that run in milliseconds, long before you look at a single screenshot.

The game reads **only** the `LevelDescription` (the "Level") and the comfort `Preferences` from the existing session, and writes the player's choices back through the existing session actions. It makes **no network calls of its own** (Requirement 26.1), uses **no imported 3D model, audio or font files** (Requirements 10.5, 23.1, 26.2), and renders a **text-only fallback** when WebGL is unavailable (Requirement 25).

### How this fits the existing code

- `src/app/game/page.tsx` stays a Server Component (a static shell with the heading and loading text). It renders a new `"use client"` wrapper that loads the 3D code in the browser only. This is the only way `next/dynamic(..., { ssr: false })` is allowed to work in Next.js 16 (it errors inside a Server Component).
- The game lives entirely under `src/game/`, which may import only from `src/lib/` and `src/game/` (the one-connection rule, Requirement 3). The client wrapper in `src/app/_components/` is the single bridge from the app into `src/game/`.
- Choices are saved through the existing `recordBanish`, `recordLetItBe` and `markGamePlayed` session actions, so The Reckoning already understands them. Nothing in the session schema changes.

### Build order (vertical slice first, then parallel costumes)

This order lets you prove the hardest parts early and build the five rooms without stepping on each other:

1. **Pure logic + text-only house.** The reducer, finding matcher, scripted-time, opening line, severity glow, rewrite mapping and line-layout functions, plus the HUD and the `Text_Only_House`. The whole game is playable (as text) and fully tested before any 3D code exists.
2. **Scene shell + `RoomShell` + one complete `VampireRoom` + the ghost encounter.** A single working room end to end through the 3D scene, proving the camera, flashlight, fog, parchment, wall text, ghost, effects and sound.
3. **The other four costumes** (`ZombieRoom`, `PhantomRoom`, `MummyRoom`, `WerewolfRoom`) built independently against the stable `RoomCostume` interface. These can be built in parallel (the Kiro Crew experiment in the brief) because they only fill in slots and never touch each other or the shell.
4. **Sunrise ending and Exit.**
5. **Playwright WebGL verification, screenshots, and the import-boundary test additions.**

Each step ends in a runnable check: `npx tsc --noEmit`, `npx vitest run`, `npm run build`, or a Playwright screenshot run.

## Architecture

### The two-layer picture

```mermaid
flowchart TD
  subgraph app["src/app (the bridge)"]
    page["game/page.tsx (Server Component shell)"]
    client["_components/GameClient.tsx ('use client')"]
  end

  subgraph session["src/lib (shared, existing)"]
    useSession["useSessionState() / useSessionActions()"]
    level["LevelDescription + Preferences"]
  end

  subgraph logic["src/game logic (pure, no React/Three)"]
    reducer["playthrough reducer"]
    matcher["findFindingIndex"]
    timing["scriptedTime / timeCap"]
    text["openingLine, severityGlow, rewriteIndex, layoutLines"]
  end

  subgraph view["src/game view"]
    hud["HUD (HTML buttons, subtitles)"]
    scene["Scene (React Three Fiber canvas)"]
    sound["Sound engine (Web Audio)"]
  end

  page --> client
  client --> useSession
  useSession --> level
  client --> reducer
  client -->|dispatch action| reducer
  reducer --> hud
  reducer --> scene
  hud -->|same action| reducer
  scene -->|same action| reducer
  reducer --> matcher --> useSession
  scene --> timing
  scene --> text
  scene --> sound
```

The key rule the diagram shows: **both the HUD and the Scene send the same `Game_Action` into the same reducer.** A click on a 3D door and a press of the matching HUD button are the exact same code path. This is what makes keyboard play (Requirement 20) and the text-only house (Requirement 25) possible without duplicating logic.

### The playthrough state, held in React

The current `Playthrough_State` lives in a single React `useReducer` hook inside `GameRoot` (in its inner `GameRun` component, see D7 below). `GameClient` only checks the session and loads `GameRoot` with `next/dynamic(..., { ssr: false })`. The reducer function itself is the pure `playthroughReducer` from `src/game/state/reducer.ts`. React holds the *value*; the pure function computes *transitions*. This is the standard React pattern and keeps all the logic testable.

`GameRoot` wraps the reducer's `dispatch` in one dispatcher, `act`, and passes that same `act` to both the Scene and the HUD. `act` adds the timing rules the reducer deliberately does not know about:

- **banish / let-it-be** are accepted only while the encounter phase is `"choosing"` in the current room, and only when the reducer would accept them (for example a valid "Rewrite n"). `act` then starts the outro (`"dissolving"` or `"attaching"`), and the action reaches the reducer only when the outro ends. Picks while rising or during the outro are ignored.
- **enter-room** and **skip-room** are dropped while the camera glides (Requirement 9.6), so two glides never overlap. **skip-room** is also dropped during an outro (the choice is already made).
- **leave-early** and **end** always go straight through, never a trap. Leaving during an outro drops the pending choice, so nothing is written for that room.

Timers (the 15 s Arrival auto-advance, the 15 s Exit, the 1 s Play_Clock tick, and the encounter's rise and outro timers) are pausable: they stop while the page or tab is hidden and resume where they left off. The Arrival, Exit and tick timers call `dispatch`, so time-based transitions go through the same reducer.

**Session writes** are driven by the reducer's *output*, not the dispatched action. An effect watches `state.choices`; when a room's entry first appears (the reducer accepted a banish or let-it-be), it calls `sessionWriteFor(level, roomIndex, choice)` from `src/game/state/sessionWrites.ts` and turns the result into `recordBanish`, `recordLetItBe` or one console warning. A set of already-written rooms makes each room write at most once per run, even under StrictMode's double effects. This effect sits above the ending effect, so a choice is always saved before `markGamePlayed()`.

**Reduced motion** is read live by `useReducedMotion()` (`src/game/useReducedMotion.ts`), a `useSyncExternalStore` hook over `matchMedia("(prefers-reduced-motion: reduce)")`. It is `false` on the server and where `matchMedia` is missing. The session Preferences have no reduced-motion field, so the media query is the only source.

### Server shell → client wrapper → dynamic scene

```mermaid
sequenceDiagram
  participant Build as next build / SSR
  participant Shell as game/page.tsx (Server)
  participant Client as GameClient ('use client')
  participant Root as GameRoot (dynamic, ssr:false)
  participant Scene as Scene (React.lazy chunk)

  Build->>Shell: prerender
  Shell-->>Build: heading + ThemedLoading, NO canvas, NO three import
  Note over Client: runs only in the browser
  Client->>Client: useSessionState() === null? show ThemedLoading
  Client->>Client: not active session? show RecoveryScreen
  Client->>Root: dynamic import("@/game/GameRoot")
  Root->>Root: HUD on screen; WebGL probe after mount
  alt WebGL ok
    Root->>Scene: lazy import("./Scene")
    Scene-->>Root: canvas draws current beat
  else no WebGL / chunk fails / context lost
    Root->>Root: Text_Only_House (HUD only)
  end
```

`GameRoot.tsx` itself imports no Three.js; `Scene.tsx` is the only Three.js entry point and arrives in its own chunk. If that chunk fails, the HUD is already on screen and runs the text-only house.

Why a Server Component shell plus a client wrapper (verified against the Next.js 16 docs bundled in `node_modules/next/dist/docs`):

- `dynamic(() => import(...), { ssr: false })` is **only** allowed inside a `"use client"` module. Using `ssr: false` in a Server Component is a build error in this Next.js version.
- Three.js, React Three Fiber and the postprocessing libraries touch `window`/`document` on import, so they must **never** be imported by any module that runs during SSR or `next build` prerendering. Keeping every `three`-touching import under `src/game/Scene` and loading it with `ssr: false` guarantees the static shell has no canvas and no `three` in it (Requirements 2.1–2.3).

**Trade-off named:** the dynamic import adds a brief "loading the scene" moment in the browser. We cover it with `ThemedLoading` (Requirement 2.4). The alternative, importing the Scene statically, would break `next build`. Dynamic import is the only correct choice here.

### Cache Components (`<Activity>`) and leaving the page

`next.config.ts` sets `cacheComponents: true`. When the player navigates from `/game` to `/reckoning`, Next.js does **not** unmount `/game`; it hides it with React `<Activity mode="hidden">` (effectively `display: none`), keeping its React state alive. Without care, the 3D loop and the Web Audio drones would keep running behind The Reckoning (Requirement 24).

The design handles this with three guards, all in `useEffect`/`useLayoutEffect` cleanups and a visibility listener:

1. **Frame loop off when hidden.** The R3F `<Canvas>` uses `frameloop="demand"` by default behaviour driven by a `running` flag; when the page is hidden we set the loop to not render (and stop driving animations). React runs effect cleanups when `<Activity>` hides a tree, so a cleanup that flips `running = false` fires on hide.
2. **Audio suspended/closed.** The sound engine's `AudioContext` is `suspend()`ed (and its master gain zeroed) on hide, and `close()`d on unmount. All oscillators/intervals/`requestAnimationFrame` handles are cleared in the same cleanup.
3. **`document.visibilityState`.** A `visibilitychange` listener covers the tab-hidden case (which is also what the `Play_Clock` uses to not count hidden time, Requirement 18 / glossary `Play_Clock`).

**Fresh playthrough on every visit (Decision D7, Requirement 24.3).** Because `<Activity>` can preserve old React state, `GameRoot` is a thin remount boundary around an inner `GameRun` component that holds the reducer, timers, encounter, guards and fallback state. `GameRoot` keeps a `visit` counter and renders `<GameRun key={visit} />`:

- A `useLayoutEffect` cleanup bumps `visit` when `<Activity>` hides the page. The inner run remounts with a fresh `initialState(level)` while the page is still hidden, so the next visit starts at the first beat with no flash of the old run.
- A different Level (a new contract picked while `/game` was hidden) also bumps `visit`, using React's "reset state when a prop changes" pattern (a guarded `setState` during render).

Choices already in the session are untouched until the player makes a new choice for the same ghost (Requirement 24.4): a remounted run starts with empty `state.choices`, so the session-write effect has nothing to write.

### Dual input: one dispatcher, two faces

```mermaid
flowchart LR
  click["3D click handler (onPointerDown)"] --> act
  key["HUD <button> onClick (Tab/Enter/Space)"] --> act
  act["act(action) in GameRoot: phase and glide gates, outro first"] --> dispatch
  timer["timers (Arrival 15s, Exit 15s, tick, outro end)"] --> dispatch
  dispatch["dispatch(action: Game_Action)"] --> reducer["playthroughReducer(state, action)"]
  reducer --> state["new Playthrough_State"]
  state --> scene["Scene re-renders"]
  state --> hud["HUD re-renders"]
```

Every player-reachable action in the Scene has a matching native `<button>` in the HUD (Requirement 20.1). Both call the same `act` with the identical `Game_Action`. This is why a keyboard-only player and the text-only house get exactly the same flow and the same session writes.

### Text-only house (Requirement 25)

Before mounting the `<Canvas>`, `GameRoot` probes WebGL once per page load (after mount, never during render) by trying to get a context from a throwaway `<canvas>`. If that fails (or the lazy Scene chunk fails, or the live context is lost), `GameRoot` renders the HUD alone with the notice from Requirement 25.3. The HUD already drives the whole game through the reducer, so the text-only house needs no extra logic: it is the normal HUD with no Scene mounted.

### Why these packages (against tech.md's "no new libraries" rule)

`tech.md` already names React Three Fiber, drei, postprocessing, and Three.js positional audio as the chosen stack, so these are not "new" libraries; this spec is where they finally get installed. Each is justified:

- **`three`** — the WebGL engine. There is no way to draw the 3D house without it.
- **`@react-three/fiber`** — lets us build the scene as React components (the same mental model as the rest of the app) instead of hand-writing imperative WebGL. Without it the scene would be a large, hard-to-test imperative blob.
- **`@react-three/drei`** — a few small helpers. **Kept minimal on purpose.** We will use at most its camera/controls helpers if they save real work. We will **not** use drei `<Text>`/`<Text3D>` for clause text (see the wall-text decision below), so the troika font-download risk never arises. If a given drei helper is not needed, we write the plain Three.js instead and note it.
- **`@react-three/postprocessing`** + **`postprocessing`** — the bloom, vignette and film grain that make a low-poly dark scene look good (Requirement 10.4). Writing these passes by hand is not realistic in the time available.
- **`@types/three`** — TypeScript types for strict mode (Requirement 27.4).

No other package is added (Requirement 27.1). No `--force` or `--legacy-peer-deps` is needed (Requirement 27.2); see the Dependency versions section.

### Wall and parchment text: `CanvasTexture`, not drei `<Text>`

**Decision:** draw every clause (wall clauses, the boss parchment, the 😉 wink marker) by painting onto a 2D `<canvas>` with the normal Canvas 2D API, then wrapping that canvas in a `THREE.CanvasTexture` applied to a plane mesh.

Why, and the trade-off:

- drei's `<Text>` uses the troika text engine, which is known to **download a default font from a public CDN** when no font file is given, and newer versions fetch **fallback fonts for missing glyphs** (such as the 😉 emoji) from a CDN. Requirement 26.2 forbids any request to another origin, so troika is a liability here.
- `<Text3D>` is explicitly banned for clause text by Requirement 15.7 (extruded geometry is unreadable and heavy).
- The Canvas 2D approach uses the fonts the page already loads via `next/font` (Atkinson Hyperlegible Next for body, with a `system-ui` fallback), and draws the 😉 with the local system emoji font. **Zero network requests, zero new asset files** (Requirement 26.2, 26.3).
- The text layout (word wrap, line breaking, the 240-character truncation, the "+k more" note) is a **pure function** (`layoutClauseLines`) separate from the canvas drawing, so it is unit-testable without a canvas.

**Font-readiness caveat:** the canvas must `await document.fonts.ready` before drawing, or the first paint can use the fallback font and look wrong. The texture is (re)drawn once fonts are ready. **Trade-off:** canvas text is a bit more code than `<Text>` and we manage texture disposal ourselves, but it removes the single biggest licence/offline risk in the whole game.

### Procedural sound (Web Audio, no files)

All sound is generated at runtime with the Web Audio API (oscillators, filtered noise buffers, gain envelopes): door creak, a hallway drone, one drone per room costume, the ghost-rise stinger, a dissolve chime, the alarm tick and the coffee sip (Requirement 23.2). No audio files means **no new entries in `ASSETS-LICENSES.md`** and no copyrighted-music risk (Requirements 23.1, 26.3). The master gain follows `preferences.volume`, drops to 0 on `preferences.muted`, and stingers are suppressed under `Reduced_Scares` (Requirements 23.3, 22.1). Browsers block audio until a user gesture, so the engine starts on the player's first click/keypress and the playthrough never waits for it (Requirement 23.5); if Web Audio is missing, the game plays silently with all subtitles (Requirement 23.6).

### Assets: procedural means nothing to list

Every mesh is built from Three.js geometry in code (Requirement 10.5), every sound is synthesised, and all text is drawn with already-loaded fonts. Therefore **this spec adds no files to `src/assets/` and no rows to `ASSETS-LICENSES.md`.** The design states this explicitly so the assets hook (which checks new asset files are listed) has nothing to flag. The only fonts used are Creepster and Atkinson Hyperlegible Next, already listed (Requirement 26.4).

## Components and Interfaces

### Folder layout under `src/game/` (and the one app bridge)

These entries will be needed in `structure.md` (the game folder already has a planned layout there; this is the concrete version this spec builds):

```
src/app/game/page.tsx                 # Server Component shell (heading + ThemedLoading, no canvas)
src/app/_components/GameClient.tsx     # "use client" bridge: session check, next/dynamic(() => import("@/game/GameRoot"), { ssr: false })

src/game/
  Scene.tsx                            # root R3F <Canvas>; React.lazy chunk loaded by GameRoot (the only Three.js entry)
  GameRoot.tsx                         # D7 remount boundary + GameRun: useReducer, the `act` dispatcher, encounter phase, timers, session writes
  useReducedMotion.ts                  # live prefers-reduced-motion via matchMedia (no Three.js)
  state/
    actions.ts                         # Game_Action union (pure)
    reducer.ts                         # playthroughReducer (pure)
    playthrough.ts                     # Playthrough_State types + initial state builders (pure)
    encounter.ts                       # EncounterPhase, rise/outro durations, encounterMenu, EncounterView (pure)
    sessionWrites.ts                   # sessionWriteFor(level, roomIndex, choice) (pure)
    frameKey.ts                        # sceneFrameKey(state) for the Scene_Ready_Signal (pure)
  logic/
    findFinding.ts                     # findFindingIndex(allFindings, finding) (pure)
    scriptedTime.ts                    # scriptedTime(level), TIME_CAP, per-part budgets (pure)
    openingLine.ts                     # buildOpeningLine(otherPartyName, documentType) (pure)
    severityGlow.ts                    # severityGlow(severity), isPulsing(severity) (pure)
    rewrite.ts                         # rewriteNumberToIndex(n) => n - 1 (pure)
    layoutClause.ts                    # layoutClauseLines(quote, opts) -> wrapped lines + truncation (pure)
    exitLine.ts                        # buildExitLine(followingCount) (pure)
    flicker.ts                         # flickerSchedule({ reducedScares }) for the ghost rise (pure)
  hud/
    Hud.tsx                            # subtitles (aria-live), choice buttons, skip controls, quality toggle, "Read the walls"
    ReadTheWalls.tsx                   # full-quote list for the current place
    QualityToggle.tsx                  # High/Low (not persisted)
  camera/
    GuidedCamera.tsx                   # applies glide plans and mouse look in useFrame
    viewpoints.ts                      # viewpoints per beat/room, spaces, entry paths, planGlide (pure)
    mouseLook.ts                       # ±20° / ±10° clamp, pointer idle, eased follow (pure)
  hallway/
    Hallway.tsx                        # doors per room + hallway wall clauses + following ghosts
    Door.tsx                           # one glowing door (colour + severity glow)
  rooms/
    RoomShell.tsx                      # shared layout; mounts the costume's Props and Lighting
    costume.ts                         # RoomCostume, RoomCostumeContext, RoomLayout (pure types)
    costumes.ts                        # COSTUMES registry, costumeFor, ROOM_LAYOUT, buildCostumeContext
    wallPlaces.ts                      # roomWallPlaces (6 places) + assignWallPlaces (overflow note) (pure)
    VampireRoom.tsx                    # dining hall, red candlelight
    ZombieRoom.tsx                     # cellar, creaking door
    PhantomRoom.tsx                    # portrait gallery, following eyes
    MummyRoom.tsx                      # sealed crypt, bandages, dust
    WerewolfRoom.tsx                   # moonlit library, rearranging decorative words
  ghost/
    Ghost.tsx                          # translucent emissive body + idle motion; mounts the costume's GhostFeature in its group
    Encounter.tsx                      # ghost light + flicker, the Ghost, and the 3D choice plaques
    shape.ts                           # GHOST_SHAPE: the ghost's local frame (hem, head, eyes, mouth, shoulders) (pure data)
  sunrise/
    SunriseEnding.tsx                  # bedroom dim -> curtains -> coffee(optional) -> computer -> [YES]
  effects/
    Effects.tsx                        # EffectComposer: Bloom + Vignette + Noise (High only)
    Flashlight.tsx                     # spotlight following the cursor
    Fog.tsx                            # distance fog
  text/
    ClausePlane.tsx                    # mesh + CanvasTexture; calls layoutClauseLines; awaits document.fonts.ready
    drawClause.ts                      # canvas drawing (aged paper / wall styling, glow by severity)
  sound/
    SoundEngine.ts                     # Web Audio graph; master gain from preferences; suspend/close on hide
    voices.ts                          # oscillator/noise recipes per sound
  webgl/
    probe.ts                           # hasWebGL(): boolean (pure-ish; takes a canvas factory for tests)
  theme/
    monsterColour.ts                   # maps monster type -> DARK_THEME.monsters[type] (re-export helper)
```

Everything under `src/game/` imports only from `src/lib/` and `src/game/` (Requirement 3.1, 3.2). `GameClient.tsx` is the only `src/app/` file that imports `src/game/`, and only through the dynamic boundary (Requirement 3.3).

### Pure logic interfaces (the heart of the design)

```ts
// src/game/logic/openingLine.ts  (Requirement 7.2, 7.3)
export function buildOpeningLine(otherPartyName: string, documentType: DocumentType): string;
// "{name} has left you {noun}… and a few guests."
// noun: lease->"a lease", membership->"a membership agreement",
//       terms-of-service->"some terms of service", employment->"a contract", other->"a contract"
// empty/whitespace name -> "Someone"

// src/game/logic/severityGlow.ts  (Requirement 13.3, 13.4)
export function severityGlow(severity: Severity): number;  // strictly increasing Haunting<Curse<Killer
export function isPulsing(severity: Severity): boolean;    // true only for Killer

// src/game/logic/rewrite.ts  (Requirement 5.1, 14.5)
export function rewriteNumberToIndex(buttonNumber: number): number; // 1 -> 0, 2 -> 1, 3 -> 2

// src/game/logic/exitLine.ts  (Requirement 17.2)
export function buildExitLine(followingCount: number): string;
// 0 -> "No ghosts follow you. The house lets you go."
// 1 -> "1 ghost follows you out…"
// n>1 -> "{n} ghosts follow you out…"

// src/game/logic/findFinding.ts  (Requirement 4)
export function findFindingIndex(allFindings: Finding[], finding: Finding): number;
// smallest index whose entry has the same startIndex, endIndex AND quote; else -1

// src/game/logic/scriptedTime.ts  (Requirement 18.1, 18.2, 18.3)
export const TIME_CAP_SEC = 180;
export const PART_BUDGET = { arrival: 15, glide: 3, rise: 3, resolve: 2, exit: 15 } as const;
export function scriptedTime(level: LevelDescription): number;

// src/game/logic/layoutClause.ts  (Requirement 15.1, 15.3, 15.5)
export interface ClauseLayout { lines: string[]; truncated: boolean; }
export function layoutClauseLines(
  quote: string,
  opts: { maxChars: number; maxCharsPerLine: number; maxLines: number },
): ClauseLayout;
// Pure word-wrap + 240-char truncation with a trailing "…". No canvas, no DOM.
```

### The playthrough state machine

```ts
// src/game/state/playthrough.ts
export type Beat =
  | "arrival" | "hallway" | "room" | "exit"            // haunted-house
  | "bedroomDim" | "bedroomLit" | "computer";          // sunrise

export type RoomStatus = "not-visited" | "finished" | "skipped";

export interface BossChoice {
  kind: "banish" | "let-it-be";
  rewriteIndex?: number; // present only for "banish"
}

export interface PlaythroughState {
  path: LevelPath;
  beat: Beat;
  currentRoomIndex: number | null;       // index into level.rooms while beat === "room"
  roomStatus: RoomStatus[];              // one per level.rooms entry
  choices: Record<number, BossChoice>;   // keyed by room index, at most one per room
  curtainsOpen: boolean;                 // sunrise
  coffeeDrunk: boolean;                  // sunrise (optional)
  ended: boolean;                        // true once the run is over (idempotent end, Req 5.6)
}

export function initialState(level: LevelDescription): PlaythroughState;
```

```ts
// src/game/state/actions.ts
export type GameAction =
  | { type: "tick"; seconds: number }          // Play_Clock advance (for soft cap only)
  | { type: "arrival-timeout" } | { type: "skip-intro" }
  | { type: "enter-room"; roomIndex: number }
  | { type: "banish"; rewriteNumber: number }  // 1-based from the HUD/Scene
  | { type: "let-it-be" }
  | { type: "skip-room" }
  | { type: "leave-early" }
  | { type: "exit-timeout" }
  | { type: "open-curtains" } | { type: "drink-coffee" } | { type: "go-to-computer" }
  | { type: "approve" }
  | { type: "end" };                           // "Skip to The Reckoning"
```

```ts
// src/game/state/reducer.ts  (Requirement 6)
export function playthroughReducer(state: PlaythroughState, action: GameAction): PlaythroughState;
// Pure. Returns the SAME object when the action does not apply to the current beat (Req 6.1).
// Enforces: at most one choice per room; choices only for real rooms; banish rewriteIndex in range;
// finished only after a choice; skipped only after skip-room; move to exit when all rooms done;
// empty-rooms hallway->exit; sunrise ordering curtains before computer, approve only at computer.
```

The reducer is the only place that decides transitions. `GameRoot` interprets `banish`/`let-it-be`/`end` side effects (session writes, navigation) *after* the reducer returns, keyed on whether the state actually changed.

### `RoomShell` and the `RoomCostume` contract

This interface is what lets the four non-Vampire costumes be built in parallel against a frozen shell. A costume **only fills slots**; it never positions the ghost, the parchment or the wall-clause planes (the shell owns those), so costumes cannot conflict (Requirement 12.1–12.3).

```ts
// src/game/rooms/costume.ts  (pure types, no Three.js; frozen for the costume tasks)
export type Quality = "High" | "Low";
export type DroneId = Lowercase<RoomMonsterType> | "hallway";
export type Vec3 = readonly [number, number, number];

/** The shell's room geometry. Origin at the floor centre, +y up, entrance at z = +depth/2, player looks towards -z. */
export interface RoomLayout {
  width: number; depth: number; height: number;
  ghostSpot: Vec3;            // floor point where the Boss_Ghost rises
  ghostClearRadius: number;   // x/z radius around ghostSpot that props leave empty
  parchmentSpot: Vec3;        // centre of the boss parchment plane
  wallTextMinY: number;       // wall-clause band, bottom
  wallTextMaxY: number;       // wall-clause band, top
  wallTextDepth: number;      // depth in front of side/back walls that props leave empty
}

export interface RoomCostumeContext {
  colour: HexColour;          // DARK_THEME.monsters[monsterType]
  severity: Severity;         // the boss finding's severity
  glow: number;               // severityGlow(severity)
  pulsing: boolean;           // Killer AND reduced motion off
  reducedScares: boolean;
  reducedMotion: boolean;
  quality: Quality;
  layout: RoomLayout;         // always ROOM_LAYOUT
}

export interface RoomCostume {
  monsterType: RoomMonsterType;
  /** Decorative prop meshes placed inside the shell (table, portraits, bandages…). */
  Props: FC<RoomCostumeContext>;
  /** Room lighting recipe (candlelight, cellar glow, moonlight…), colour-tinted. */
  Lighting: FC<RoomCostumeContext>;
  /** The ghost's symbolic feature (fangs, dragging limbs, eyes, bandages, wolf). Mounted by the Ghost, not the shell. */
  GhostFeature: FC<RoomCostumeContext>;
  /** Ambient sound recipe id handed to the Sound_Engine when the room mounts. */
  ambientDrone: DroneId;
}
```

```ts
// src/game/rooms/costumes.ts
export const COSTUMES: Record<RoomMonsterType, RoomCostume>;  // a missing or extra type is a compile error
export function costumeFor(monsterType: RoomMonsterType): RoomCostume;
export const ROOM_LAYOUT: RoomLayout = {
  width: 8, depth: 10, height: 4,
  ghostSpot: [0, 0, -3],
  ghostClearRadius: 1.2,
  parchmentSpot: [1.6, 1.5, -2.0],   // beside the ghost (to its right), not in front of it
  wallTextMinY: 0.9, wallTextMaxY: 2.7, wallTextDepth: 0.5,
};
export function buildCostumeContext(input: {
  monsterType: RoomMonsterType; severity: Severity;
  reducedScares: boolean; reducedMotion: boolean; quality: Quality;
}): RoomCostumeContext;  // pure; fills colour, glow, pulsing and layout
```

The parchment sits at `[1.6, 1.5, -2.0]`, to the right of the ghost. Centred at x 0 it hid the ghost's body and face from the room viewpoint. At x 1.6 the 1.5 m sheet spans x 0.85–2.35, clear of the ghost, and its bottom edge stays above the choice plaques.

```ts
// src/game/rooms/RoomShell.tsx
export interface RoomShellProps {
  room: RoomPlan;             // monsterType, bossFinding, wallFindings
  costume: RoomCostume;       // costumeFor(room.monsterType)
  ctx: RoomCostumeContext;    // buildCostumeContext(...); comfort settings arrive here, read live
  showParchment: boolean;     // true once the ghost has risen (Requirement 14.3)
  children?: ReactNode;       // the ghost / encounter, placed in a group at ctx.layout.ghostSpot
}
// Owns: entrance (doorway + frame), floor, walls, ceiling, the ghost-rise dais,
// the boss parchment and the wall-clause planes. Mounts the costume's Lighting
// and Props as siblings in room space (Req 12.2, 12.10). Never moves the ghost
// beyond placing the children group at ghostSpot.
```

Comfort settings are not separate shell props: they reach the shell, the costume slots and the Encounter through `ctx`, so a change in the HUD or the session applies on the next render without restarting the run (Requirement 22.6).

**Wall places** come from `src/game/rooms/wallPlaces.ts` (pure, unit-tested in node):

- `roomWallPlaces(layout)` returns `ROOM_WALL_PLACE_COUNT` = 6 places: three on each side wall, facing into the room, centred in the wall-text band and set 3 cm in front of the wall. Order is left wall near → far, then right wall near → far.
- `assignWallPlaces(wallFindings, places)` puts clauses on places in order. When there are more clauses than places, every place shows a clause and the **last** place (the right-hand place nearest the ghost, in plain view) also carries `overflowNote(k)`, "+k more in Read the walls" (Requirement 15.5). Unused places get nothing.

**The ghost feature lives on the ghost.** The shell does **not** mount `GhostFeature`. The `Ghost` component mounts it inside its own group, in the ghost's local frame described by `GHOST_SHAPE` (`src/game/ghost/shape.ts`: origin at the hem, +y up, the face towards +z; it gives the head, eye, mouth and shoulder positions). So the feature rises, floats, dissolves and grins with the body. Feature materials must be `transparent`, because the Ghost fades every material under its group each frame (it remembers a feature material's own opacity the first time it sees it).

**Costume placement rules** (checked per costume by unit tests such as `tests/unit/game/vampireRoom.test.ts`):

- Props stay inside the room, keep `ghostClearRadius` (plus a margin) around `ghostSpot` empty, and keep the parchment and the choice plaques clear.
- Anything within `wallTextDepth` of a side wall stays below the wall-text band, so every clause stays readable.
- Props keep the camera's glide corridor clear: `|x| ≤ 0.6`, `y 1.5–2.0`, `z 0.2–4.7` (see Camera below).

`VampireRoom.tsx` etc. each `export const vampireCostume: RoomCostume = {...}`, and `costumes.ts` is the only registry. The `WerewolfRoom` rearranges **only decorative** words in its `Props`; all wall clauses and the boss clause render through the shell's `ClausePlane` exactly as quoted (Requirement 12.9).

### The ghost encounter

The encounter phase is owned by `GameRoot`, described by pure code in `src/game/state/encounter.ts`, and drawn by `Encounter.tsx` and `Ghost.tsx`.

```ts
// src/game/state/encounter.ts  (pure)
export type EncounterPhase = "rising" | "choosing" | "dissolving" | "attaching";
export interface ComfortTiming { reducedScares: boolean; reducedMotion: boolean; }
export function riseDurationSec(c: ComfortTiming): number;     // 3 s; reduced scares 1.5 s fade; reduced motion only 0.5 s
export function outroDurationSec(kind: "banish" | "let-it-be", c: ComfortTiming): number; // 2 s; reduced motion 0.5 s
export function outroPhaseFor(kind): "dissolving" | "attaching";
export function encounterPhaseDurationSec(phase, c): number;   // "choosing" reports 0 (no time limit)
export interface EncounterView { roomIndex: number; phase: EncounterPhase; phaseDurationSec: number; }
export function encounterMenu(rewriteCount: number, rewritesOpen: boolean): EncounterMenuItem[];
// closed: "Banish it" (opens rewrites), "Let it be"; open: "Rewrite 1".."Rewrite n" (n ≤ 3), "Back"
```

Flow: entering a room starts `"rising"`; after `riseDurationSec` it becomes `"choosing"`. A banish or let-it-be picked through `act` while choosing starts `"dissolving"` or `"attaching"` for `outroDurationSec`; only then does the reducer get the action, and it moves the run on to the Hallway (or Exit), which ends the encounter. `GameRoot` passes an `EncounterView` (or `null` outside a room) to both the HUD and the Scene. The HUD buttons and the 3D plaques are both built from `encounterMenu`, so they always offer the same choices and send the same actions (Requirement 6.2).

```ts
// src/game/ghost/Encounter.tsx
export interface EncounterProps {
  boss: Finding;
  ctx: RoomCostumeContext;
  Feature: FC<RoomCostumeContext>;   // costume.GhostFeature
  phase: EncounterPhase;
  phaseDurationSec: number;
  dispatch: Dispatch<GameAction>;    // the same `act` the HUD uses
}
// Rendered by the Scene inside the RoomShell's ghost slot (origin = ghostSpot).
// A local point light runs flickerSchedule while rising (no flicker under reduced
// scares) and fades with the outro. While "choosing", clickable plaques (CanvasTexture)
// sit in front of the ghost; the Banish → rewrites sub-menu state resets when the phase changes.

// src/game/ghost/Ghost.tsx
export interface GhostProps {
  ctx: RoomCostumeContext;
  Feature: FC<RoomCostumeContext>;   // rendered with ctx inside the ghost's group
  phase: EncounterPhase;
  phaseDurationSec: number;
}
// Translucent lathe body with a tattered hem, dark-hole eyes and mouth, emissive in
// ctx.colour at ctx.glow (pulsing for a Killer unless reduced motion). Rises through
// the floor (a gentle fade under reduced scares), bobs and sways (off under reduced
// motion), dissolves into light on banish, grins and floats towards the camera on
// let-it-be. Animation runs in useFrame on refs; comfort flags are read every frame.
```

### The HUD

`Hud.tsx` renders, from the current `PlaythroughState`:

- An `aria-live="polite"` subtitle region showing the Opening_Line, curse lines, the exit line, the time-cap nudge and every sunrise line (Requirement 21.1–21.2), using the body font at ≥ 4.5:1 contrast checked with `contrastRatio()` (Requirement 21.3).
- A native `<button>` for every Scene action (Requirement 20.1), with focus moved to the first new choice button whenever a new choice set appears (Requirement 20.3) and the `DARK_THEME.focus` outline (Requirement 20.4, already in `globals.css`).
- "Skip room", "Leave house early", "Skip intro", "Skip to The Reckoning" where the beat allows (Requirement 16).
- The High/Low quality toggle (Requirement 11.1), starting High every visit, not persisted (Decision D4).
- A "Read the walls" list showing the full `quote` of every wall clause of the current place, each with its monster icon and severity label, and the 😉 wink marker on easter eggs (Requirements 15.4, 15.6).

Because the HUD lists every clickable object's name as text (Requirement 20.6) and provides every action as a button, it **is** the text-only house when no Scene is mounted.

### Camera, flashlight, fog, effects

- **Viewpoints** (`src/game/camera/viewpoints.ts`, pure). `viewpointFor(state)` returns one fixed viewpoint per Beat: Arrival, Hallway, Room, Exit, and the three sunrise beats. Each viewpoint has a `position`, a `target`, an optional `fov` (default 60°) and a **space** (`"entrance"`, `"hallway"`, `"room"` or `"bedroom"`). Each place is drawn in its own local frame, one at a time, so two viewpoints are only connected when they share a space. A viewpoint may also have an **entry**: the start of its fixed path when the camera arrives from another space.
- **One close room viewpoint.** Every room slot shares `ROOM_VIEWPOINT` (rooms are drawn one at a time at the room origin). The camera enters at the doorway (entry `(0, 1.7, 4.6)`, the wide view) and glides in to `(0.3, 1.75, 0.35)`, about 3 m from the ghost's mouth, while the ghost rises. It does not move again in the room, so the plaques never slide under the pointer while the player chooses. The straight glide line stays at y 1.70–1.75 and `|x| ≤ 0.3`; costumes keep the corridor `|x| ≤ 0.6`, `y 1.5–2.0`, `z 0.2–4.7` free of props.
- **`planGlide(origin, next, reducedMotion)`** (pure) decides each move. No origin (first frame) or reduced motion: a cut (Requirement 22.3). Same space: a straight glide from the current pose. New space: a cut to `next.entry` as the new place appears (so the cut is never seen as a jump and the camera never passes through a wall), then a glide along the path; a cut when there is no entry. Glide length follows distance at 1.6 m/s, at least 0.8 s and at most 3 s (Requirement 9.3), with ease-in-out.
- **`GuidedCamera`** applies the plan in `useFrame`. A new frame key (new Beat or Room) starts a new plan; a key change mid-glide plans from the current pose, so two glides never run at once. It reports `onGlideChange(true/false)` (a cut reports nothing); `GameRoot` uses this to drop `enter-room` and `skip-room` while gliding (Requirement 9.6). There is no keyboard walking, physics or collision (Requirements 9.1, 9.2).
- **Mouse look** (`src/game/camera/mouseLook.ts`, pure). The pointer in canvas coordinates (-1 … 1) turns the view by `x × 20°` yaw and `y × 10°` pitch, clamped so it never exceeds ±20° / ±10° (NaN counts as the centre) (Requirement 9.4). The pointer is forgotten at each new viewpoint and when it leaves the canvas, and it counts as idle after **8 s** without moving (`POINTER_IDLE_MS`); in all those cases the view eases back to the viewpoint's own direction (Requirement 9.5). The long idle time is deliberate: a player holding the mouse still to read the parchment should not have the view swing away mid-sentence. `followLook` eases towards the target without overshooting. Under `Reduced_Motion` mouse look is off (Requirement 22.4).
- `Flashlight` is a spotlight aimed at the point under the cursor, centered when idle/outside (Requirement 10.2).
- `Fog` applies distance fog in every haunted-house beat (Requirement 10.1).
- `Effects` builds an `EffectComposer` with Bloom + Vignette + Noise **only when quality is High**; Low mounts no composer, caps device pixel ratio at 1 and disables shadows (Requirements 10.4, 11.2). Quality changes apply within 1 s without restarting the run (Requirement 11.3).

- **First-person upgrade (Requirement 31, Pass 1).** The bullets above describe the first release. Since Pass 1:
  - Each viewpoint is the **spawn** of its space. `GuidedCamera` still plans glides with `planGlide`, then hands over to a player pose (position, yaw, pitch).
  - `src/game/camera/walk.ts` (pure) holds one walkable box per space and the WASD / arrow movement maths at 3.2 m/s.
  - Clicking empty scene requests Pointer Lock (360° look, Esc releases). Without it, hover look (`mouseLook.ts`) and drag look apply.
  - `AimProbe` raycasts from the crosshair (or the pointer when unlocked) against the R3F interactive objects. It reads the `ccInteraction` tag (`src/game/camera/aim.ts`) for the prompt and the E key. While locked, the Canvas `events.compute` raycasts from the screen centre, so clicks hit what the crosshair shows.
  - The Flashlight points down the view while locked.
### Session integration

`GameClient` reads `useSessionState()`:

- `null` → `ThemedLoading`, no Scene code loaded (Requirement 1.2).
- not an `Active_Session` → `RecoveryScreen`, no Scene code loaded (Requirement 1.3).
- active → start a playthrough at the Arrival (`haunted-house`) or Bedroom_Dim (`sunrise`) (Requirements 1.4, 1.5).

Writes go only through `useSessionActions()`:

- banish → `recordBanish(findingIndex, rewriteNumber - 1)` (Requirement 5.1).
- let it be → `recordLetItBe(findingIndex)` (Requirement 5.2).
- run ends by any route → `markGamePlayed()` once in `GameRoot`, then `onFinished()`; `GameClient` does the `router.push("/reckoning")` (Requirement 5.5, 5.6).

The banish and let-it-be writes are made by `GameRoot`'s write-once effect on `state.choices` (see "The playthrough state, held in React"), using `sessionWriteFor`. The reducer already stores the zero-based `rewriteIndex`, so "Rewrite n" becomes `recordBanish(i, n - 1)`. `findingIndex` always comes from `findFindingIndex(level.allFindings, room.bossFinding)`. If it returns `-1`, the encounter still completes, no session call is made, and one contract-free console warning is written (Requirement 4.7).

### End-to-end test support

- A test-only way to skip the Arrival wait: the "Skip intro" button already does this deterministically, so e2e drives it rather than waiting 15 s.
- `Scene_Ready_Signal`: `GameRoot` sets `data-scene-ready="true"` on its container once the Scene reports the first frame for the current frame key (`sceneFrameKey(state)` in `src/game/state/frameKey.ts`, which changes exactly when the beat or room changes), so it reads `"false"` again the moment either changes and Playwright waits before screenshots (Requirement 30.2). In the text-only house it is always `"true"`. It does not wait for the camera glide.
- `data-text-only="true"` when the HUD runs alone (no WebGL, failed Scene chunk or lost context).
- `data-camera-gliding="true"` while a camera glide is in progress (never in the text-only house), so tests can wait for the camera to arrive before a screenshot or a room change.
- Tests drive the game mainly through the HUD (deterministic) plus at least one canvas click (Requirement 30.7 keyboard run; a pointer click in one room).

## Data Models

The game introduces **no new persisted data** and **no change to the session schema**. It consumes existing types from `src/lib/types.ts` and adds in-memory-only types under `src/game/state/`.

### Consumed (existing, unchanged)

- `LevelDescription` — `path`, `rooms: RoomPlan[]`, `hallwayFindings: Finding[]`, `allFindings: Finding[]`, `documentTitle`, `documentType`, `otherPartyName`, `curseScore`, `verdict`, `estimatedDurationSec`.
- `RoomPlan` — `monsterType: RoomMonsterType`, `bossFinding: Finding`, `wallFindings: Finding[]`.
- `Finding` — `quote`, `startIndex`, `endIndex`, `monsterType`, `severity`, `rewrites` (2 or 3), `curseLine`, etc.
- `Preferences` — `reducedScares`, `muted`, `volume`, `highContrastReading`.
- `MONSTERS` / `monsterDisplay` (icons, names), `SEVERITY_LABELS`, `DARK_THEME` (`monsters`, `sunrise`, `focus`), `contrastRatio`.

### New in-memory types (not persisted)

- `PlaythroughState`, `Beat`, `RoomStatus`, `BossChoice` (shown above).
- `GameAction` union (shown above).
- `RoomCostume`, `RoomCostumeContext`, `RoomLayout`, `Quality`, `DroneId`.
- `EncounterPhase`, `EncounterView`, `EncounterMenuItem` from `state/encounter.ts`; `SessionWrite` from `state/sessionWrites.ts`.
- `Viewpoint`, `CameraSpace`, `GlidePlan` from `camera/viewpoints.ts`; `MouseLookAngles`, `PointerSample` from `camera/mouseLook.ts`.
- `ClauseLayout` from `layoutClause.ts`.

### The Finding_Key and the session round trip (Requirement 4)

The session serialises the Level to JSON in `sessionStorage` and parses it back, so `Finding` objects the game sees are **copies**, not the same references as in `level.rooms`/`level.allFindings` at analysis time. The game therefore never compares findings by identity. It identifies a finding by its **Finding_Key**: the triple (`startIndex`, `endIndex`, `quote`). `findFindingIndex` returns the smallest index in `allFindings` matching that triple, or `-1`. Because JSON round-trips strings and integers exactly, the key is stable across the round trip (this is the round-trip property below).

### Timing model

`scriptedTime(level)` sums fixed budgets: `arrival (15) + exit (15) + rooms.length × (glide 3 + rise 3 + resolve 2 + glide-back 3)`. For ≤ 4 rooms this is `30 + 4 × 11 = 74 ≤ 180`, so the Time_Cap always holds (property below). It is also ≤ `level.estimatedDurationSec` for levels from `generateLevel` (which uses `15 + 15 + rooms×30 + 15 = 45 + 30×rooms`, larger than our per-room 11 s for every room count ≥ 0 once the shared 30 s is accounted; verified in the property below). Reading time is the player's own and is not scripted (Decision D3). The soft cap: a `tick` action advances the Play_Clock; at 180 s the HUD shows the nudge and highlights "Leave house early" but nothing auto-ends (Requirement 18.4, 18.5).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties cover the pure game logic (the finding matcher, the playthrough reducer, the time budget, and the text builders). The 3D scene, camera, audio, focus handling and comfort behaviours have no meaningful "for all inputs" statement, so they are verified by the Playwright end-to-end suite and example component tests instead (see Testing Strategy).

All reducer properties reuse and extend the fast-check generators already in `tests/property/arbitraries/level.ts` (`arbLevelDescription`, `arbRichAnalysis`), which already produce 0–4 rooms, 2 and 3 rewrites, wall clauses, easter eggs, and findings that share a quote at different positions.

### Property 1: Finding lookup returns the smallest matching index, or -1 when absent

For any list `allFindings` and any `finding`, `findFindingIndex(allFindings, finding)` returns the smallest index whose entry has the same `startIndex`, `endIndex` and `quote` as `finding`; and when no entry shares that triple, it returns `-1`.

**Validates: Requirements 4.2, 4.3**

### Property 2: Finding lookup survives the session JSON round trip

For any Level and any `finding` in `level.allFindings`, `findFindingIndex(level.allFindings, finding)` equals `findFindingIndex(parsed.allFindings, parsedFinding)`, where `parsed = JSON.parse(JSON.stringify(level))` and `parsedFinding` is the corresponding entry of `parsed.allFindings`.

**Validates: Requirements 4.4**

### Property 3: Every room boss is present in allFindings

For any Level, for every room in `level.rooms`, `findFindingIndex(level.allFindings, room.bossFinding)` is not `-1`.

**Validates: Requirements 4.5, 5.1, 5.2**

### Property 4: Non-applicable actions leave the state object unchanged

For any reachable `PlaythroughState` and any `GameAction` that does not apply to the current beat, `playthroughReducer(state, action)` returns the same object reference as `state` (`Object.is` holds).

**Validates: Requirements 6.1**

### Property 5: Choice bookkeeping stays valid after any action sequence

For any Level and any finite sequence of `GameAction`s folded over `initialState(level)`, the resulting state records at most one choice per room, records choices only for indices that are valid rooms in `level.rooms`, and records every banish with a `rewriteIndex` in the range `0` to `rewrites.length - 1`.

**Validates: Requirements 6.3**

### Property 6: Room status reflects its cause

For any Level and any finite sequence of `GameAction`s, a room is marked `finished` exactly when a banish or let-it-be action was accepted for it, and `skipped` exactly when a skip-room action was accepted for it (and no room is both).

**Validates: Requirements 6.5, 14.6, 14.7, 16.2**

### Property 7: All rooms resolved implies the run has reached the Exit

For any haunted-house Level and any finite sequence of `GameAction`s, whenever every entry of `roomStatus` is `finished` or `skipped`, the resulting beat is `exit` (or the run has `ended`).

Zero-room exception: for a haunted-house Level with zero rooms, "every room is finished or skipped" is vacuously true at the Arrival, before the player enters the house (Requirement 6.7 moves such a Level to the Exit only when the empty Hallway ends). That Arrival state is the only exemption: whenever all rooms are resolved and the beat is `arrival`, the Level must have zero rooms; every other such state must be `exit` or `ended`.

**Validates: Requirements 6.6, 14.8**

### Property 8: The player can never get stuck

For any Level and any reachable `PlaythroughState`, applying at most 5 further actions drawn only from `skip-intro`, `leave-early`, `end`, `arrival-timeout` and `exit-timeout` reaches a state with `ended === true`.

**Validates: Requirements 6.4**

### Property 9: Sunrise ordering is enforced

For any sunrise Level and any finite sequence of `GameAction`s, the reducer never reaches the `computer` beat unless `curtainsOpen` is already true, and an `approve` action is accepted (ending the run) only while the beat is `computer`.

**Validates: Requirements 6.8, 19.6, 19.7**

### Property 10: An empty or whitespace other-party name becomes "Someone"

For any string that contains only whitespace, `buildOpeningLine(name, documentType)` produces a line that begins with "Someone has left you".

**Validates: Requirements 7.3**

### Property 11: Two or more following ghosts use the plural exit line

For any integer `n ≥ 2`, `buildExitLine(n)` equals "{n} ghosts follow you out…".

**Validates: Requirements 17.2**

### Property 12: Rewrite button number maps to a zero-based index

For any rewrite button number `n` in `1..3`, `rewriteNumberToIndex(n)` equals `n - 1`.

**Validates: Requirements 5.1, 14.5**

### Property 13: Scripted time never exceeds the 3-minute cap

For any `LevelDescription` with at most 4 rooms, `scriptedTime(level)` is at most `TIME_CAP_SEC` (180).

**Validates: Requirements 18.2**

### Property 14: Scripted time never exceeds the generator's estimate

For any Level produced by `generateLevel` from `src/level/generate.ts`, `scriptedTime(level)` is at most `level.estimatedDurationSec`.

**Validates: Requirements 18.3**

### Property 15: Clause layout respects its line and length limits

For any `quote` and any sane options `{ maxChars, maxCharsPerLine, maxLines }`, `layoutClauseLines` returns at most `maxLines` lines, sets `truncated` to true exactly when the quote is longer than `maxChars`, and when truncated the visible text ends with "…".

**Validates: Requirements 15.1, 15.3, 15.5**

## Error Handling

The game is designed so that no error reaches the player as a broken screen. Each failure has a defined, tested fallback.

| Failure | Where | Behaviour | Requirement |
|---|---|---|---|
| Session not read yet (`useSessionState()` is `null`) | `GameClient` | Show `ThemedLoading`; do not load Scene code. | 1.2 |
| Not an `Active_Session` (no level / no contract text) | `GameClient` | Show `RecoveryScreen`; do not load Scene code. | 1.3 |
| WebGL context cannot be created | `GameRoot` (probe after mount, before the Scene) | Run the `Text_Only_House` (HUD only) with the notice. | 25.1, 25.3 |
| WebGL context lost mid-run | `Scene` (`webglcontextlost`) | Switch to `Text_Only_House`, keep the current `PlaythroughState`. | 25.2 |
| Lazy Scene chunk fails to download | `GameRoot` (error boundary around the lazy Scene) | Show the `Text_Only_House`. | 25.4 |
| Finding matcher returns `-1` for a boss | `GameRoot` after an encounter | Complete the encounter, make no session call for it, log one console warning containing no contract text. | 4.7 |
| Web Audio unavailable or blocked | `SoundEngine` | Play silently with all subtitles; start audio on the next user gesture; never block the playthrough. | 23.5, 23.6 |
| Page hidden by `<Activity>` / tab hidden | `GameRoot` cleanup + `visibilitychange` | Stop frames and release the WebGL context; suspend/zero audio within the required times; Play_Clock stops counting hidden time. | 24.1, 24.2 |
| `recordBanish` given an out-of-range index | existing `banishState` | Silently ignored by the session (already handled); the HUD only ever offers valid rewrite numbers. | (existing) |
| Out-of-range / wrong-beat action from a timer or stray click | `playthroughReducer` | Returns the same state (no-op), so nothing breaks. | 6.1 |

Design principles behind the table:

- **Fail soft, never trap.** Every "cannot" path lands the player on a still-playable surface (text house) or still finishes on The Reckoning. This is the same promise the requirements make about the soft time cap and the always-visible skip controls.
- **No contract text in logs.** Warnings (e.g. the `-1` boss case) follow the existing session rule of never logging clause text, so nothing sensitive leaks to the console.
- **Idempotent ending.** `markGamePlayed()` + `router.push("/reckoning")` run only on the first end action; the `ended` flag in the reducer plus a guard in `GameRoot` make double activation a no-op (Requirement 5.6).

## Testing Strategy

The game uses a **dual testing approach**: fast property-based and unit tests for the pure logic, and Playwright end-to-end tests with screenshots for the 3D scene, camera, audio and accessibility behaviours that have no "for all inputs" statement.

### Property-based tests (fast-check) — `tests/property/`

- **Library:** `fast-check` (already a dev dependency). Do not hand-roll property testing.
- **Iterations:** at least 100 per property (fast-check's default `numRuns` is 100; set it explicitly where a property is cheap enough to run more).
- **Tag:** every property test carries a comment in the form
  `// Feature: fine-print-manor, Property {number}: {property text}`
  referencing the matching property above.
- **Generators:** reuse `tests/property/arbitraries/level.ts`. Add a new `tests/property/arbitraries/game.ts` with `arbGameActionSequence` (sequences drawn from the `GameAction` union) and a helper to reach a random reachable state, built on the existing level generators (which already include 0–4 rooms, 2/3 rewrites, wall clauses, easter eggs, and duplicate-quote findings, satisfying Requirement 29.1).
- **Property test files** (one property per file, under `tests/property/game/`, as in tasks.md):
  - `find-finding-smallest.test.ts` → Property 1; `find-finding-roundtrip.test.ts` → Property 2; `find-finding-boss.test.ts` → Property 3.
  - `reducer-noop.test.ts` → Property 4; `reducer-choices.test.ts` → Property 5; `reducer-room-status.test.ts` → Property 6; `reducer-exit.test.ts` → Property 7; `reducer-never-stuck.test.ts` → Property 8; `reducer-sunrise.test.ts` → Property 9.
  - `opening-line.test.ts` → Property 10; `exit-line.test.ts` → Property 11; `layout-clause.test.ts` → Property 15.
  - `scripted-time-cap.test.ts` → Property 13; `scripted-time-estimate.test.ts` → Property 14.
  - `rewrite.test.ts` → Property 12.

### Unit tests (Vitest) — `tests/unit/game/`

Focused examples and edge cases, not broad coverage (the properties handle input breadth):

- `openingLine.test.ts` — one exact-sentence assertion per `DocumentType` (Requirement 7.2); the empty/whitespace case is Property 10.
- `severityGlow.test.ts` — `severityGlow(Haunting) < severityGlow(Curse) < severityGlow(Killer)`, `isPulsing` true only for Killer, pulse-rate constant ≤ 1 Hz (Requirements 13.3, 13.4).
- `exitLine.test.ts` — exact strings for `n = 0` and `n = 1` (Requirement 17.2); `n ≥ 2` is Property 11.
- `reducer-examples.test.ts` — the 0-room haunted-house edge (hallway → exit, Requirement 6.7); the "same action through both entry points yields the same state" check (Requirement 6.2); focus-advances-to-first-choice behaviour can be a jsdom component test.
- `webgl-probe.test.ts` — `hasWebGL` returns false when the injected canvas factory yields no context (drives the text-house fallback deterministically).

### Import-boundary test — extend `tests/unit/import-boundaries.test.ts`

Add game-specific checks (Requirements 3.4, 3.5, 29.3):

- `src/game/**` imports only from `src/lib/` and `src/game/` — no `src/analysis/`, `src/level/`, `src/reckoning/`, `src/app/`, `src/samples/`, `@google/genai` or `pdfjs-dist`, directly or transitively.
- `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` and `postprocessing` are imported only from files under `src/game/` (Requirement 2.5).
- `GameClient.tsx` reaches `src/game/` only through a dynamic import (the client-only boundary).
- At least one file exists under `src/game/`, so the rule cannot pass vacuously (Requirement 3.5).

### End-to-end tests (Playwright) — `tests/e2e/`

- **WebGL in headless Chromium.** Add SwiftShader launch flags in `playwright.config.ts` so the software renderer creates a real WebGL context: `--use-gl=angle`, `--use-angle=swiftshader`, and `--enable-unsafe-swiftshader` (the last silences the SwiftShader deprecation console warning in current Chromium). ([Chromium SwiftShader docs](https://github.com/chromium/chromium/blob/main/docs/gpu/swiftshader.md); [rendering WebGL in headless Chrome](https://blog.rottenwifi.com/how-to-render-webgl-in-headless-chrome-without-a-gpu/) — content rephrased for compliance with licensing restrictions.)
- **Scene-ready waits.** Tests wait for `data-scene-ready="true"` before each screenshot (Requirement 30.2).
- **Drive through the HUD, click once in the canvas.** HUD-driven steps are deterministic; at least one test performs a canvas pointer click (Requirement 30.7 is keyboard-only Tab/Enter/Space through one room).
- **Planned new e2e files** (each header comment states its share as **0 requests** to each API route; samples are pre-computed, Requirement 30.11):
  - `tests/e2e/game-hollow-pines.test.ts` — skip intro, banish Vampire boss with "Rewrite 1", let the Werewolf boss be, skip the Zombie room, reach The Reckoning; assert the verdict shows "You banished 1 ghost. 1 still follows you."; assert `sessionStorage` has `banishedChoices` with the Vampire boss's Finding_Index → 0 and `ignoredIndices` containing the Werewolf boss's Finding_Index (Requirements 30.3, 30.4).
  - `tests/e2e/game-sunny-side.test.ts` — open curtains, drink coffee, go to computer, press one "[YES]"; assert The Reckoning shows "No curses found" (Requirement 30.5).
  - `tests/e2e/game-spectresocial.test.ts` — assert the hallway shows 3 doors (Phantom, Mummy, Werewolf) and the "Read the walls" list shows the easter egg clause with the 😉 wink marker (Requirement 30.6).
  - `tests/e2e/game-keyboard.test.ts` — play at least one room using only Tab, Enter and Space (Requirement 30.7).
  - A network guard shared by these files records every request and fails on any to `/api/analyze`, `/api/madame-clause`, or another origin (Requirements 30.8, 26.1), reusing the `apiCalls` fixture pattern already in `flow-sample.test.ts`.
- **Screenshots** saved to `screenshots/`: `game-arrival-hollow-pines.png`, `game-hallway-hollow-pines.png`, `game-vampire-room-hollow-pines.png`, `game-ghost-encounter-vampire.png`, `game-exit-following-ghosts.png`, `game-hallway-spectresocial-easter-egg.png`, `sunrise-bedroom-dim.png`, `sunrise-curtains-open.png`, `sunrise-approve-screen.png` (Requirement 30.9).
- **Update the three existing e2e files** that click the removed placeholder button (`flow-sample.test.ts`, `flow-upload.test.ts`, `madame.test.ts`): replace "Proceed to The Reckoning" with the new controls (for example "Skip intro" → "Leave house early" → "Skip to The Reckoning"), drop the obsolete "Rooms waiting for you" assertion in `flow-upload.test.ts`, and delete the obsolete `screenshots/game-placeholder-hollow-pines.png` step. The existing "open `/game` with no session → Recovery_Screen" test stays valid (Requirement 30.10).

### Manual performance check (Requirement 28)

Frame-rate on a mid-range 2021 laptop and the ≤ 100,000-triangles-per-frame budget (`renderer.info.render.triangles`) are checked by hand during a playtest and noted in `BUILD-LOG.md`. These are not automated because they depend on real hardware.

## Dependency versions

Verified with `npm info` on 1 Dec 2026. Installed baseline: `react@19.3.0`, `react-dom@19.3.0`, `next@16.4.6`.

| Package | Planned version | Key peer ranges | Fits React 19.3.0 / three 0.187? |
|---|---|---|---|
| `three` | `~0.187.0` | (no peers) | — (pins the three version everything else targets) |
| `@types/three` | `~0.187.0` | (no peers) | dev dependency, matches three |
| `@react-three/fiber` | `^9.8.2` | `react >=19 <19.4`, `react-dom >=19 <19.4`, `three >=0.156` | Yes (19.3.0 is inside `>=19 <19.4`) |
| `@react-three/drei` | `^10.7.9` | `react ^19`, `react-dom ^19`, `three >=0.159`, `@react-three/fiber ^9.0.0` | Yes |
| `@react-three/postprocessing` | `^3.2.2` | `react ^19.0.0`, `three >=0.156.0`, `postprocessing ^6.36.0`, `@react-three/fiber >=9.7.0` | Yes (pulls in `n8ao`, `maath` as its own deps) |
| `postprocessing` | `^6.39.6` | `three >=0.168.0 <0.188.0` | Yes — this is the tightest bound, so **three must stay below 0.188**; pinning `~0.187.0` keeps it there |

**Conclusion:** R3F v9 + drei v10 + `@react-three/postprocessing` v3 + `postprocessing` v6 + three 0.187 are mutually compatible with React 19.3.0. No `--force` and no `--legacy-peer-deps` is needed (Requirement 27.2).

**Planned install command (do not run during the design phase):**

```bash
npm install three@~0.187.0 @react-three/fiber@^9.8.2 @react-three/drei@^10.7.9 @react-three/postprocessing@^3.2.2 postprocessing@^6.39.6
npm install -D @types/three@~0.187.0
```

**Known risk to record (Requirement 27.3 is not triggered — no package outside the agreed list is needed):** R3F v9's peer range has an **upper bound of `<19.4`**. If React is later bumped to 19.4, the R3F peer range would no longer be satisfied and install would warn/fail. Mitigation: pin React at 19.3.0 (already the case) and treat an R3F upgrade as a prerequisite before any React 19.4 bump. Keep drei usage minimal so the surface that could break on an R3F major is small.

## Structure.md additions

When this spec is built, `structure.md`'s `src/game/` listing gains the concrete files in the folder-layout table above (notably `state/`, `logic/`, `hud/`, `text/`, `sound/` and `webgl/`, which the current steering layout does not yet name). The `game-design.md` `fileMatchPattern: "src/game/**"` already covers all of them, so no steering pattern change is needed (the folder is not moving or being renamed).
