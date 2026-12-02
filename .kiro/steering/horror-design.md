---
inclusion: always
---

# Horror Design — Cursed Contracts

Full brief §3, §5.5, §10 is at `docs/design-brief.md` — open it only when a task needs detail not covered here.

---

## The monster system

Every flagged clause belongs to exactly one of the five types below. The same monster appears in the game room **and** on The Reckoning, so the game teaches the legend.

| Monster | Meaning | Typical clauses | Room in Fine Print Manor | Colour |
|---|---|---|---|---|
| 🧛 **Vampire** | Drains your money | Hidden fees, penalties, late fees, price increases, deposit traps | Dining hall, long table, red candlelight | Blood red |
| 🧟 **Zombie** | Won't die | Auto-renewal, hard cancellation, long notice periods, lock-in | Cellar with a door that keeps creaking open | Sickly green |
| 👁️ **Phantom** | Watches you | Data sharing or selling, tracking, monitoring, broad consent | Portrait gallery where the eyes follow you | Cold blue |
| 🪦 **Mummy** | Binds and gags you | Forced arbitration, class-action waiver, liability caps, indemnity, non-competes, IP grabs | Sealed crypt, bandages, dust | Bone white |
| 🐺 **Werewolf** | Changes form | "We may change these terms at any time", vague wording, "at our sole discretion" | Moonlit library where the words on the pages rearrange | Moon silver |
| ☀️ **Sunrise** | Clean contract | — | Small bedroom at dawn | Warm gold |

---

## Severity levels and glow

| Level | Meaning | Glow strength |
|---|---|---|
| **Haunting** | Minor, worth knowing | Faint glow |
| **Curse** | Serious, negotiate it | Medium glow |
| **Killer** | Deal-breaker, don't sign as written | Bright, pulsing glow |

Glow strength is the visual signal for severity everywhere: in the game room, on the ghost, on the wall text, and in The Reckoning's highlighted document.

---

## Visual direction: gritty PC horror

Fine Print Manor looks like a dark, grounded PC horror game (think P.T. or Phasmophobia), not a cartoon or an arcade:

- **Real materials.** Surfaces use scanned **CC0 PBR textures** (diffuse, OpenGL normal, roughness) and props are scanned **CC0 glTF models**, all from Poly Haven and stored locally (see the asset rules below). No flat untextured boxes for walls, floors or doors.
- **Darkness and the flashlight do the lighting.** A handheld flashlight is the main light. Practical lights (sconces, candles) are dim, warm and flicker gently. ACES filmic tone mapping and a very dim environment give real specular highlights on brass, wood and normal maps.
- **No arcade glow.** No emojis in the 3D world, no neon outline boxes, no bright neon light panels. Door names are engraved on tarnished brass. Monster colour appears as faint mist, light spill and seals, never as a neon sign.
- **Readable text stays readable.** Clause parchment and choice plaques keep `toneMapped={false}` inside `<NoBloom>`, and every ink colour keeps at least 4.5:1 contrast on its paper.

---

## Ghost visual rules

Monsters are **realistic dark-shrouded horror wraiths**, one per monster type:

- **Body:** a sculpted veiled or robed figure (a hooded shroud that hangs and tapers into nothing), never a cartoon sheet, cone or neon blob.
- **Material:** custom GLSL smoke and dissolve shaders (noise-driven edges that burn away and reform), mostly dark, with the type's colour only as a faint inner glow.
- **Mist:** swirling particle mist around and below the figure.
- **Eyes:** two faint pinpoint eyes deep in the shadow of the hood. They are the only part that blooms.
- **Symbolic feature,** kept subtle and in the same dark style:
  - 🧛 Vampire — fangs
  - 🧟 Zombie — dragging limbs
  - 👁️ Phantom — many watching eyes
  - 🪦 Mummy — bandages and chains
  - 🐺 Werewolf — wolf silhouette
- **Severity** shows as how strongly the inner glow and the eyes burn (Haunting faint, Curse medium, Killer bright and pulsing; steady under reduced motion).

No rigged 3D characters and no skeletal animation: the wraith moves by shader and a slow idle drift. The story is unchanged: every clause is a ghost.

---

## Tone

- **Spooky but PG-13.** No gore, no graphic violence, no disturbing imagery.
- Text is short and clear. Flavour lines stay playful, not genuinely upsetting.
- Ghost curse lines are dramatic and theatrical, not cruel.
- Madame Clause is eccentric and knowing, never mocking.

---

## Madame Clause 🔮

Madame Clause is the AI guide on The Reckoning. She is **text-only** — voices are a stretch goal, not a current requirement.

She:

- answers questions about **this document only**.
- always quotes the clause she is talking about.
- ranks the Killer clauses.
- suggests questions to ask the other party.
- says **in character** that she is not a lawyer and this is not legal advice.

She speaks in the first person with an old-fashioned, slightly theatrical voice. She does not break character.

---

## Accessibility rules (§5.5)

- Subtitles for every spoken or ghost line.
- Volume control, mute, and a **reduced scares** mode (no sudden flashes or loud stingers).
- Respect the system's `prefers-reduced-motion` media query.
- Keyboard navigation works throughout: Tab and Enter to choose doors and options.
- The opening screen warns about flashing lights.

---

## Asset licence rules (§10)

- Prefer **CC0** assets. CC-BY assets are allowed with credit in `ASSETS-LICENSES.md`.
- **Local CC0 glTF models** go in `public/models/<id>/` (the `<id>_1k.gltf` file plus every file it includes, keeping relative paths such as `textures/…` and `*.bin`).
- **Local CC0 PBR textures** go in `public/textures/<id>/` (1K diffuse, OpenGL normal and roughness `.jpg`).
- Assets are fetched once with `scripts/fetch-polyhaven-assets.mjs` and committed. The game never loads anything from another origin at runtime (the e2e `guardNetwork` check enforces this).
- **Every asset** (model, texture, sound, font) must be listed in `ASSETS-LICENSES.md` with its source URL and licence.
- Avoid Mixamo, Sketchfab, and any source whose terms do not clearly allow redistribution in a public open-source repo.
- **No copyrighted music anywhere**, including in the demo video.
- A hook enforces that new files in the assets folder are reflected in `ASSETS-LICENSES.md`.
