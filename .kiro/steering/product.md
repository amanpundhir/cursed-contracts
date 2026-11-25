---
inclusion: always
---

# Product — Cursed Contracts

> **Every bad clause is a ghost. Fix it, or it haunts you forever.**

Full brief is at `docs/design-brief.md` — open it only when a task needs detail not covered here.

---

## One-liner and pitch

Cursed Contracts turns any contract into **Fine Print Manor**, a short 3D haunted house you play in your browser. Every bad clause is a ghost. You read the fine print by flashlight, face each ghost, and choose to banish it or let it follow you out. The session always ends on **The Reckoning**: the full document with every cursed clause glowing, a plain-English guide, and an Exorcism Kit of rewrites and a negotiation email.

**We are always on the side of the person signing** — the renter, member, employee, freelancer, or app user. Never the other party.

---

## Audience

People who sign leases, gym memberships, job contracts and app terms without reading them.

---

## Experience flow

1. **Landing** — title, one-liner, pick a sample contract or bring your own.
2. **Summoning** — candle-and-smoke loading scene while analysis runs (samples are instant — no AI calls).
3. **The choice** — "Enter the house… if you dare" (shows ~2–3 min playtime) or "Just show me the results" (sad tone).
4. **The lures** — only when the player chose results. At most **two screens**, always playful, never a trap. Then: "Fine. Go. We'll be here." → The Reckoning.
5. **The game** — Fine Print Manor (see `game-design.md`). Ends at The Reckoning.
6. **The Reckoning** — always the final screen, for both paths (played and skipped).

---

## Trust rules — enforced in code and tested

1. **Every quote must appear word for word in the document.** Whitespace differences are ignored. A finding whose quote cannot be found is dropped and logged. The AI must not invent clauses.
2. Monster type must be one of the five fixed types (Vampire, Zombie, Phantom, Mummy, Werewolf). Severity must be one of the three fixed levels (Haunting, Curse, Killer). No other values are valid.
3. Uploaded documents are **processed and then thrown away**. Never stored. The landing page says so.
4. **"Not legal advice"** wording appears on The Reckoning and in every Madame Clause reply.
5. Rate limits and a size cap (~30 pages) on uploads protect AI costs during judging.

---

## Known limits (stated in the README)

- English only.
- Text-based PDFs only (no scanned / image PDFs).
- Desktop Chrome only. Mobile is not supported.
- The AI can miss clauses, and it is not a lawyer.
