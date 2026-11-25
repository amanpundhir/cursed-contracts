---
inclusion: fileMatch
fileMatchPattern: "src/game/**"
---

# Game Design — Fine Print Manor

Full brief §5: #[[file:docs/design-brief.md]]

---

## Scope rules (§5.1) — these keep 3D possible in 9 days

- **Guided movement, not free roaming.** The player clicks a glowing door, ghost or object, and the camera glides there along a set path. Mouse look is limited to a small angle. No WASD, no physics, no collision. The player cannot get stuck or lost. (Free WASD in the hallway is a stretch goal.)
- **Darkness does the art.** The look comes from fog, a flashlight spotlight that follows the cursor, film grain, a vignette, and slight bloom on ghosts. Low-poly models look good in the dark.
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

- Use **low-poly models** throughout. The look comes from lighting and effects, not geometry density.
- Provide a **quality toggle** (high / low) that reduces postprocessing passes on slower machines.
- Target a stable 30 fps on a mid-range laptop from 2021.
- Lazy-load room assets; only the hallway and the first active room need to be in memory at once.
