---
inclusion: fileMatch
fileMatchPattern: "src/game/**"
---

# Game Design — Fine Print Manor

Full brief §5: #[[file:docs/design-brief.md]]

---

## Scope rules (§5.1, updated for the first-person upgrade)

- **Full-screen first person.** While the 3D house runs, `/game` fills the whole viewport (`fixed inset-0`, `100vw × 100dvh`) and covers the site header. The HUD is overlaid on the canvas. The Text_Only_House (no WebGL) stays a normal, scrollable page.
- **Guided arrivals, free walking inside a space.** Entering a new Beat or Room still glides the camera to that space's spawn viewpoint (at most 3 s; a cut under reduced motion), and `data-camera-gliding` reports the glide as before. After the glide the player walks:
  - **WASD or the arrow keys**, about 3.2 m/s, on the floor plane at a fixed eye height.
  - **One walkable box (AABB) per space** (Hallway, Room, Bedroom), clamped every frame, plus **prop boxes** (each costume's `obstacles`, the hallway's and the bedroom's) that the player slides along (`walkStepAround` in `camera/walk.ts`). No physics. Every layout keeps walkways of at least 1.1 m (`MIN_WALKWAY_M`, checked by the room tests), so the player can never get stuck or lost.
  - **No walking** during a glide, the Arrival and the Exit, or while focus is in the "Read the walls" drawer, the rewrite menu or a form field.
- **Mouse look.**
  - Clicking empty scene requests **Pointer Lock** for 360° look (pitch clamped). **Esc** releases the cursor for the HUD.
  - Where Pointer Lock is refused (headless browsers, some setups), the old **hover look** (small eased turn towards the pointer) and a **drag look** take over, so the flashlight and camera still aim.
  - Under reduced motion the automatic hover turn stays off. Pointer-lock and drag look are the player's own hand, so they stay on.
- **Crosshair interaction.** A centre reticle shows a prompt (e.g. "[E] Enter the Vampire room") when it rests on an interactive object within reach: doors, wall clauses (opens that clause in "Read the walls"), the encounter plaques, and the sunrise curtains, mug, computer and [YES] plaques. **E** or a click while locked triggers it; when unlocked, the object under the pointer is used. Every interaction sends the same `Game_Action` as its HUD button.
- **Two ways to do everything (unchanged).** Every action keeps a native HUD `<button>` with its exact accessible name, so Tab / Enter / Space play the whole game without the mouse.
- **The 3-minute scripted-time cap is unchanged.** Walking adds player time only; it never adds scripted time, and the time-cap nudge still points at "Leave house early".
- **Gritty PC-horror look (see `horror-design.md`, "Visual direction").** Surfaces use local CC0 PBR textures (`public/textures/`) and props use local CC0 glTF models (`public/models/`), loaded through `src/game/effects/manorAssets.ts` only. ACES filmic tone mapping (exposure about 1.1) and a very dim procedural `<Environment>` (intensity about 0.12, no HDR file) give real reflections in the dark.
- **First-person hands.** The player holds the real `vintage_flashlight` model in the lower right of the view. It sways a little behind mouse look and bobs gently while walking (both off under reduced motion). The flashlight's spotlight and a faint volumetric cone start at its lens; the spotlight casts soft shadows on High quality only.
- **Darkness does the art.** Fog, the flashlight, dim flickering practical lights, film grain, a deep vignette and restrained bloom (only flames, bulbs and ghost eyes; never the walls). Dust motes float in the air on High quality, and are off on Low and under reduced motion.
- **Doors are real doors.** Heavy dark doors with an engraved, tarnished brass nameplate (VAMPIRE WING, ZOMBIE CELLAR, PHANTOM GALLERY, MUMMY CRYPT, WEREWOLF ARCHIVE). A waiting door stands ajar on a pitch-dark gap with faint, low mist and light in the monster colour leaking out. No emojis, neon outlines or glowing panels.
- **Wall clauses are notices.** Weathered, stained parchment pinned to the wallpaper, readable under the flashlight; the full text is always in "Read the walls".
- **Diegetic, minimal HUD.** A quiet place name in a corner, small text controls top right, a 2 px centre crosshair with a bare "[E] …" prompt, and a borderless dark cinema gradient at the bottom for subtitles and sharp, flat action buttons. Button names and Tab order never change.
- **Asset loading.** Assets load through Suspense inside the Canvas. The Scene_Ready_Signal for a place fires only after that place's assets are drawn. Only the current place's assets are requested; nothing is fetched from another origin.
- **One room shell, many costumes.** All five clause-type rooms share one room layout (`RoomShell.tsx`). Each costume changes only the props, light colour, sound and monster. This is what makes it feasible to build five rooms.
- **Desktop browser only.** Target: Chrome on a laptop or desktop. Mobile is not supported and must be noted in the README.

---

## Structure and timing (§5.2)

Target about **2½ minutes**. Hard cap **3 minutes**.

| Beat | Time | What happens |
|---|---|---|
| Arrival | ~15 s | Front door creaks open; house name appears. Opening line from the contract (e.g. *"Hollow Pines Apartments has left you a lease… and a few guests."*) |
| Hallway | ~15 s | Dark corridor; fine print scrawled on walls, readable under the flashlight. One glowing door per clause type found. |
| Rooms (1–4) | ~30–35 s each | Player enters; worst clause becomes the boss ghost (see Ghost Encounter below). Other clauses scrawl on the walls. |
| Exit | ~15 s | Banished ghosts are gone. Ghosts the player let be follow them out the front door. Cuts to The Reckoning. |

- **Four rooms at most.** If all five types are found, the four worst become rooms. Types are ranked by most-severe finding (Killer > Curse > Haunting), then by finding count, then by fixed order (Vampire, Zombie, Mummy, Phantom, Werewolf). The fifth type's clauses appear on the hallway walls and still show fully on The Reckoning.
- A **"skip room" control** is always visible.

---

## Ghost encounter (§5.3)

1. Lights flicker; the ghost rises, glowing in its type's colour.
2. **Curse line** — written from the real clause (e.g. *"Sign this, and I renew your lease every year. Forever. You must warn me 90 days ahead, in writing, by post."*) — shown as subtitles.
3. **The clause** — exact clause text floats on aged parchment.
4. **The choice:**
   - **Banish it** — pick one of 2–3 fairer rewrites. Ghost dissolves into light.
   - **Let it be** — ghost grins and attaches to the player. It follows them out.
5. The choice is saved and carried to The Reckoning.

---

## Sunrise ending (§5.4) — plays when no Curse or Killer clauses exist

1. Player wakes in a dim bedroom with an alarm ticking.
2. Clicking the curtains opens them; warm sunrise floods the room. Faint ghost silhouettes dissolve in the light.
3. Clicking the coffee mug plays a sip sound.
4. Walking to the computer shows its monitor: **"Approve this contract?"** with **[YES]** and **[YES]**.
5. Either button leads to The Reckoning, which celebrates: "No curses found", plus any Haunting-level notes.

---

## Performance rules

- **1K assets only.** Textures and glTF models use Poly Haven's 1K files. Keep every place at or under **100,000 triangles per frame** (scene, shadow map and postprocessing passes together; enforced as `TRIANGLE_BUDGET = 100_000` in `tests/e2e/game-performance.test.ts`). Prefer a few hero models over many copies; disable `castShadow` on small props.
- Provide a **quality toggle** (high / low). Low drops the postprocessing composer, the flashlight shadow, the dust motes and the device pixel ratio above 1.
- Target a stable 30 fps on a mid-range laptop from 2021.
- Lazy-load room assets; only the hallway and the first active room need to be in memory at once. Loaded models and textures are cached for the run and disposed when the Scene unmounts.
