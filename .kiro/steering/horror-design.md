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

## Ghost visual rules

Monsters are **translucent ghost apparitions**, glowing in their type's colour, with one symbolic feature each:

- 🧛 Vampire — fangs
- 🧟 Zombie — dragging limbs
- 👁️ Phantom — many watching eyes
- 🪦 Mummy — bandages and chains
- 🐺 Werewolf — wolf silhouette

No rigged 3D characters. Each ghost is a translucent mesh with emissive material in the type's colour, postprocessing bloom on top, and a simple idle animation (floating or swaying). This is cheaper to build and consistent with the story: every clause is a ghost.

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
- **Every asset** (model, texture, sound, font) must be listed in `ASSETS-LICENSES.md` with its source URL and licence.
- Avoid Mixamo, Sketchfab, and any source whose terms do not clearly allow redistribution in a public open-source repo.
- **No copyrighted music anywhere**, including in the demo video.
- A hook enforces that new files in the assets folder are reflected in `ASSETS-LICENSES.md`.
