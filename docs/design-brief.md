# Cursed Contracts — Design Brief

> **Every bad clause is a ghost. Fix it, or it haunts you forever.**

Kiroween 2026 · Category: **Costume Contest** · Solo build · Deadline **Fri Dec 4, 2026, 2:00 PM PT**

This brief is the single source of truth for the project. Feed it to Kiro to generate steering docs and specs. All app code is generated **in Kiro** (the rules disqualify "insufficient use of Kiro").

---

## 1. The pitch

People sign leases, gym memberships, job contracts and app terms without reading them, and the bad clauses cost them later. Cursed Contracts turns any contract into **Fine Print Manor**, a short 3D haunted house you play in your browser. Every bad clause is a ghost living in a room of the house. You read the fine print by flashlight, face each ghost, and choose to **banish** it (pick a fairer rewrite) or **let it be** (it follows you out). At the end, every player lands on **The Reckoning**: the document with every cursed clause glowing, a guide who explains them, and an **Exorcism Kit** with the rewrites and an email to send.

Players who don't want to play can skip straight to The Reckoning (after a little ghostly guilt-tripping).

**Whose side:** always the **person signing** (renter, member, employee, freelancer, app user).

---

## 2. How each judging criterion is met

| Criterion (20% each) | What a judge can point at |
|---|---|
| **Potential Impact** | Real documents people actually sign; five ready-made sample contracts; upload your own; the Exorcism Kit gives a usable output (rewrites + negotiation email); plain-English explanations; accuracy measured against public labelled data |
| **Technological Implementation** | Spec per feature, steering docs, hooks that run the accuracy eval and screenshot every room, property-based tests on the level generator, Playwright MCP play-throughs, Kiro Crew building rooms in parallel, a daily build log of what Kiro did |
| **Design** | One coherent monster system used in the game *and* the results; the costume carries data (monster = clause type, glow = severity); accessibility options; a polished end-to-end flow |
| **Innovation** | A contract reviewer you *play*; the house is generated from your own document; a clean contract gets a sunrise instead of a haunting |
| **Presentation** | A video that opens on the real problem, shows a real contract becoming a haunted house, the sunrise contrast, the Exorcism Kit, and the accuracy number |

---

## 3. The monster system (the core design rule)

Every flagged clause is sorted into exactly one of five types. Each type has one monster, one room, one colour. The same monster marks that clause in the game **and** on The Reckoning, so the game teaches the legend.

| Monster | Meaning | Typical clauses | Room in Fine Print Manor | Colour |
|---|---|---|---|---|
| 🧛 **Vampire** | Drains your money | Hidden fees, penalties, late fees, price increases, deposit traps | Dining hall, long table, red candlelight | Blood red |
| 🧟 **Zombie** | Won't die | Auto-renewal, hard cancellation, long notice periods, lock-in | Cellar with a door that keeps creaking open | Sickly green |
| 👁️ **Phantom** | Watches you | Data sharing or selling, tracking, monitoring, broad consent | Portrait gallery where the eyes follow you | Cold blue |
| 🪦 **Mummy** | Binds and gags you | Forced arbitration, class-action waiver, liability caps, indemnity, non-competes, IP grabs | Sealed crypt, bandages, dust | Bone white |
| 🐺 **Werewolf** | Changes form | "We may change these terms at any time", vague wording, "at our sole discretion" | Moonlit library where the words on the pages rearrange | Moon silver |
| ☀️ **Sunrise** | Clean contract | — | Small bedroom at dawn | Warm gold |

**Severity** (shown as glow strength):

- **Haunting**: minor, worth knowing.
- **Curse**: serious, negotiate it.
- **Killer**: a deal-breaker, don't sign as written.

**Monsters are spirits.** Each one is a translucent, glowing ghost apparition in its type's colour, with one symbolic feature (fangs, bandages, chains, eyes, a wolf silhouette). This is cheaper and more consistent than five rigged 3D characters, and it fits the story: every clause is a ghost.

---

## 4. The experience, screen by screen

1. **Landing.**
   - The title, the one-liner, and two clear actions: **Pick a cursed contract** (5 samples) or **Bring your own** (PDF, .txt or pasted text).
   - A three-step "how it works" line.
2. **Summoning.** The analysis runs behind a short candle-and-smoke loading scene. The sample contracts load instantly because their results are prepared in advance.
3. **The choice.**
   - **Enter the house… if you dare.** It shows its playtime (about 2–3 minutes) and a "headphones recommended" note.
   - **Just show me the results.** It's written in a sad tone.
4. **The lures**, only when the player chose the results. There are **at most two screens**, and they stay playful, never a trap:
   - Lure 1: a sad little ghost says "You came all the way to a haunted house… to read a table?" Buttons: **Fine, I'll play** or **Still no**.
   - Lure 2: "It's two minutes. The ghosts are mostly friendly. Mostly." Buttons: **Okay, okay** or **Show me the results**.
   - Then: "Fine. Go. We'll be here." The player goes to The Reckoning.
5. **The game** (§5). It ends at The Reckoning.
6. **The Reckoning** (§6). This is always the final screen, for both paths.

---

## 5. The game: Fine Print Manor (3D, in the browser)

### 5.1 Scope rules (these keep 3D possible in 9 days)

- **Guided movement, not free roaming.** The player clicks a glowing door, ghost or object, and the camera glides there along a set path. The mouse looks around within a limited angle. There's no WASD, physics or collision, and the player can never get stuck or lost. Free WASD walking in the hallway is a stretch goal.
- **Darkness does the art.** The look comes from fog, a flashlight spotlight that follows the cursor, film grain, a vignette and a slight bloom on ghosts. Low-poly models look good in the dark.
- **One room shell, many costumes.** All clause rooms share one room layout. Each type changes only the props, light colour, sound and monster. This is what makes it possible to build 5 rooms, and it's a natural task for Kiro Crew.
- **Desktop browser only.** It targets Chrome on a laptop or desktop. Mobile isn't supported (stated in the README).

### 5.2 Structure and timing (target about 2½ minutes, hard cap 3)

| Beat | Time | What happens |
|---|---|---|
| Arrival | ~15 s | The front door creaks open and the house name appears. The opening line is generated from the contract: "*Hollow Pines Apartments has left you a lease… and a few guests.*" |
| Hallway | ~15 s | A dark corridor. The fine print is scrawled on the walls, readable only under the flashlight. One door glows per clause type found in the document. |
| Rooms (1–4) | ~30–35 s each | The player enters, and the room's worst clause appears as the boss ghost (the encounter is described in 5.3). The room's other clauses are scrawled on its walls. |
| Exit | ~15 s | Banished ghosts are gone. Ghosts the player let be **follow them out** of the front door. Then it cuts to The Reckoning. |

- **Four rooms at most.** If a document hits all five types, the four worst become rooms. The fifth type's clauses are written on the hallway walls, and it still shows fully on The Reckoning.
- **A "skip room" control** is always visible.

### 5.3 A ghost encounter

1. The lights flicker and the ghost rises, glowing in its type's colour.
2. **Its curse line.** Its line is written from the real clause, for example "*Sign this, and I renew your lease every year. Forever. You must warn me 90 days ahead, in writing, by post.*" It appears as subtitles, with optional voice as a stretch goal.
3. **The clause.** The exact clause text floats on aged parchment.
4. **The choice:**
   - **Banish it:** pick one of 2–3 fairer rewrites. The ghost dissolves into light.
   - **Let it be:** the ghost grins and attaches itself to the player. It will follow them out.
5. The choice is saved and used on The Reckoning.

### 5.4 The clean-contract ending: sunrise

This plays when the contract has no Curse or Killer clauses.

1. The player wakes in a dim little bedroom with an alarm ticking.
2. Clicking the curtains opens them, and warm sunrise floods the room. Faint ghost silhouettes dissolve in the light.
3. Clicking the coffee mug plays a sip sound.
4. Walking to the computer shows its monitor: **"Approve this contract?"** with two buttons, **[YES]** and **[YES]**.
5. Either button leads to The Reckoning, which celebrates: "No curses found", plus any minor Haunting-level notes.

### 5.5 Accessibility and comfort

- Subtitles for every spoken or ghost line.
- Volume, mute and **reduced scares** (no sudden flashes or loud stingers).
- Respect the system's reduced-motion setting.
- Keyboard controls work: Tab and Enter to choose doors and options.
- The opening screen warns about flashing lights.

---

## 6. The Reckoning (final screen, always the same)

The Reckoning keeps the spooky theme, but its first job is to be readable.

- **The verdict:**
  - A **curse score** from 0 to 100.
  - A one-line verdict: **Don't sign as written**, **Negotiate first** or **Safe to sign**.
  - A summary of the playthrough when the player played: "You banished 3 ghosts. 2 still follow you."
- **The document:**
  - The full text, with each flagged clause glowing in its monster's colour.
  - Glow strength shows severity, and the monster icon sits in the margin.
  - Ghosts the player let be **perch on their clauses**.
- **The curse list:**
  - Sorted Killer first, with a filter by monster.
  - Clicking a clause opens its card:
    - **The Curse**: what it means in plain English.
    - **Who it hurts**: a concrete example.
    - **Breaking it**: the fairer rewrite options. The one the player chose in the game is preselected.
    - **Ask Madame Clause**
- **Madame Clause 🔮**, the AI guide:
  - It answers questions about *this* document only.
  - It always quotes the clause it's talking about, and ranks the Killer clauses.
  - It suggests questions to ask the other party.
  - It says, in character, that she's not a lawyer and this isn't legal advice.
- **The Exorcism Kit:**
  - The chosen rewrites, ready to copy.
  - A polite negotiation email to the landlord, employer or company, ready to copy.
  - A short checklist of what to ask before signing.
- **A reading mode toggle** (high contrast, still themed) for long documents.
- **A visible disclaimer:** *Not legal advice. For serious contracts, ask a qualified professional.*

---

## 7. Sample contracts (fictional, written for this project)

All five are original documents written for this project. No real company's terms are copied. Before using a name, search it to check it isn't a real business.

| # | Document | Planted curses | Path |
|---|---|---|---|
| 1 | **Hollow Pines Apartments** residential lease | Vampire (deposit traps, stacked late fees), Zombie (auto-renewing lease, 90-day written notice), Werewolf (landlord may change house rules at any time) | Haunted house, 3 rooms |
| 2 | **Bloodbank Fitness** membership | Zombie (cancel only in person or by certified post), Vampire (surprise annual fee), Mummy (forced arbitration) | Haunted house, 3 rooms |
| 3 | **SpectreSocial** app terms of service | Phantom (sells data to "partners"), Werewolf (terms change without notice), Mummy (class-action waiver), plus a hidden joke clause, an Easter egg about giving away your firstborn | Haunted house, 3–4 rooms |
| 4 | **Graveyard Shift Staffing** freelance contract | Mummy (owns everything you create, even off-hours; 2-year non-compete), Vampire (90-day payment terms, unpaid revisions) | Haunted house, 2 rooms |
| 5 | **Sunny Side Studio** freelance NDA | Nothing serious, one Haunting-level note | **Sunrise ending** |

The analysis for these five is computed in advance and stored. Judges can play them instantly without any AI calls, and the demo never depends on the AI service being up.

---

## 8. Contract analysis and trust rules

**Input:** PDF (text-based), .txt, or pasted text. English only. There's a size cap, about 30 pages.

**Output:** a **level description**, the data that drives both the game and The Reckoning:

- Document title, document type (lease, membership, terms of service, employment/freelance, other) and the other party's name
- A list of findings, each with:
  - **exact quote** from the document, plus its position in the text
  - the monster type (one of five)
  - severity: Haunting, Curse or Killer
  - a plain-English explanation and "who it hurts"
  - 2–3 fairer rewrites
  - a ghost curse line written in the ghost's voice
- The curse score and verdict
- The rooms to build (up to four) and the path: haunted house or sunrise

**Trust rules (enforced in code and tested):**

1. **Every quote must appear word for word in the document.** Whitespace differences are ignored. A finding whose quote can't be found is dropped and logged. This stops the AI from inventing clauses.
2. Monster type and severity must come from the fixed lists above.
3. Uploaded documents are **processed and then thrown away**, never stored. The landing page says so.
4. Not-legal-advice wording appears on The Reckoning and in Madame Clause's replies.
5. Rate limits and a size cap on uploads keep AI costs safe while many judges try the app at once.
6. **Known limits**, stated in the README: English only, no scanned PDFs, the AI can miss clauses, and it isn't a lawyer.

---

## 9. Technology (chosen so AI can build it reliably)

These are the most widely used tools for this kind of project, so AI coding assistants know them best. It's one language (TypeScript) and one deploy.

| Need | Choice |
|---|---|
| App and server | **Next.js** with TypeScript (web pages and server functions in one project) |
| 3D | **Three.js** through **React Three Fiber**, with the **drei** helpers and a **postprocessing** library for fog, grain, vignette and bloom |
| 3D text on walls | drei's 3D text component, with an open-licence handwritten font |
| Sound | Three.js positional audio for sounds placed in the room; Web Audio for generated ambient drones (no licence issues) |
| PDF reading | pdf.js text extraction |
| AI | One LLM API with structured (JSON) output. Amazon Bedrock is a nice fit because AWS is the sponsor, but any provider works. |
| Tests | Vitest (unit), **fast-check** (property-based tests), Playwright (end-to-end tests and screenshots) |
| Hosting | **Vercel** free tier (simplest). AWS Amplify is an option. |
| Repo | Public GitHub repo, **MIT licence**, with `/.kiro` committed at the root |

**What you need set up:**

- a GitHub account
- a Vercel account
- an AI API key, with a spending limit set
- the Kiro IDE (and the CLI, to compare)
- Kiro credits, requested **today**: the request deadline is Dec 1 at 12:00 PM PT

---

## 10. Assets and licences

- **3D models:** Kenney (CC0), Quaternius (CC0), Poly Pizza (check each model; CC-BY needs credit).
- **Textures and lighting:** ambientCG and Poly Haven (both CC0).
- **Sounds:** Freesound, filtered to **CC0 only**, plus generated Web Audio.
- **Fonts:** Google Fonts under the SIL Open Font License: one spooky display font plus one very readable body font.
- **Avoid:** files from Mixamo, Sketchfab or anywhere else whose terms don't clearly allow redistributing them in a public open-source repo. Avoid copyrighted music anywhere, including the video.
- **Keep** an `ASSETS-LICENSES.md` file listing every asset, its source and its licence. A hook enforces this (§12).

---

## 11. Evidence plan (the numbers in the README and the video)

1. **Accuracy.**
   - Run the analysis on about 30 real terms-of-service documents that ToS;DR has labelled (check its data licence).
   - Report the **catch rate**: the share of ToS;DR's bad points we flag.
   - Report the **false-alarm rate**: findings ToS;DR didn't flag that we judge wrong.
   - The planted clauses in the 5 sample contracts must all be caught.
2. **Grounding.** Report how many AI findings were dropped because their quote wasn't in the document. This shows the protection works.
3. **Playtime.** Report the median time to finish the game, from playtests. The target is under 3 minutes.
4. **The memory test.**
   - Ask 4–6 friends to recall the most dangerous clauses 5 minutes later.
   - Half of them play the game; the other half only read The Reckoning.
   - If players remember more, that's the headline claim that the costume does real work.

---

## 12. How Kiro is used (plan for the write-up)

### Steering docs (`.kiro/steering/`)

| File | What it covers |
|---|---|
| `product.md` | The audience (the signer), the one-liner, not legal advice, the tone |
| `tech.md` | The stack in §9, strict TypeScript, no new libraries without a reason, how to run the tests |
| `structure.md` | Where the game, the screens, the analysis and the tests live |
| `horror-design.md` | The monster table, colours, severity and glow rules, PG-13 (no gore), the accessibility rules in §5.5 |
| `game-design.md` | The scope rules in §5.1 and the time caps in §5.2 |

### Specs (`.kiro/specs/`), one per feature, built in this order

1. `contract-analysis`: upload and text extraction → AI → level description, plus the trust rules
2. `level-generator`: findings → rooms, path, score, timing
3. `the-reckoning`: the final screen
4. `madame-clause`: the grounded guide chat
5. `exorcism-kit`: rewrites, email, checklist
6. `onboarding-and-lures`: landing, the choice, the two lure screens
7. `house-core`: 3D engine basics: guided camera, flashlight, fog and effects, wall text, hallway
8. `room-template`: the shared room shell plus the ghost encounter; then the 5 room costumes
9. `sunrise-ending`

### Property-based tests (fast-check)

For *any* document and *any* set of findings:

- every quote appears word for word in the document
- every finding appears in both the level and The Reckoning
- there are never more than 4 rooms, and the game time stays at or under the cap
- no Curse or Killer findings always gives the sunrise path, and any Curse or Killer finding always gives the haunted house
- types and severities always come from the fixed lists, and the curse list is always sorted Killer first

### Hooks

| When | What it does |
|---|---|
| The analysis prompt or monster rules change | Re-run the accuracy check and print the catch rate |
| Code changes | Run the unit and property-based tests |
| A new file appears in the assets folder | Check `ASSETS-LICENSES.md` lists it |
| A room or game task finishes | Play the game with Playwright and save a screenshot of every room to `/screenshots`. This makes a visual build diary for the write-up. |
| Before committing | Check that no API keys or secrets are in the changes |

### MCP

- **Playwright MCP:** lets Kiro open the game, click through it and *see* the 3D rooms through screenshots. This is essential, because the AI can't otherwise see what it built.
- **A documentation MCP** for current React Three Fiber and Three.js docs, so the code doesn't use outdated APIs.
- **GitHub MCP** (optional), for repo housekeeping.

### Custom agents

| Agent | What it does |
|---|---|
| **Playtester** | Plays through every sample contract and reports broken rooms, stuck camera paths and anything over the time cap |
| **Horror Writer** | Writes the ghost curse lines and room text within the steering rules (PG-13, clear, short) |
| **Signer's Advocate** | Reviews every fairer rewrite and checks it's actually better for the signer |

### Other Kiro surfaces

- **Kiro Crew experiment:** after the first room is finished by hand, give the Crew the `room-template` spec and have it build the other four room costumes in parallel. Record what went well and what didn't.
- **IDE vs CLI:** use the IDE for building. Use the CLI for batch jobs such as preparing the 5 sample levels and running the accuracy check. Compare the two in the write-up.
- **Kiro powers:** browse the available powers and use any that fit (for example testing, front-end or deployment). Name them in the write-up.
- **`BUILD-LOG.md`:** a few lines every day on what you asked Kiro for, what it did, and what surprised you. This becomes the Kiro write-up and the blog post. One judge asked directly for "bonus points if Kiro surprised you".

---

## 13. Build schedule with go/no-go gates

Commit to GitHub after every working step, so a bad AI change can always be undone.

| Day | Date | Goal | Done when |
|---|---|---|---|
| 1 | Wed Nov 25 | Setup: request credits, create the repo (MIT), install Kiro, write the steering docs from this brief, have Kiro write the 5 sample contracts | Repo public, `/.kiro/steering` committed |
| 2 | Thu Nov 26 | `contract-analysis` + `level-generator` + property-based tests; prepare the 5 sample levels | The 5 levels pass every property |
| 3 | Fri Nov 27 | `the-reckoning` + basic `madame-clause`; **deploy** | **Checkpoint: a working product is live.** Upload → Reckoning works. |
| 4 | Sat Nov 28 | `house-core`: hallway, flashlight, fog, wall text, guided camera | **Gate A:** if the hallway isn't stable tonight, shrink the game to **one room per playthrough** |
| 5 | Sun Nov 29 | `room-template` + the first full room (Zombie cellar) + the encounter and fix/ignore choice | One room playable end to end |
| 6 | Mon Nov 30 | Kiro Crew builds the other 4 room costumes; `sunrise-ending` | **Gate B:** any room not finished uses the plain shell tinted in its colour |
| 7 | Tue Dec 1 | Ghosts follow you out, game → Reckoning handoff, `onboarding-and-lures`, `exorcism-kit` | The full flow works for all 5 samples (the credit deadline is noon PT; requested on day 1) |
| 8 | Wed Dec 2 | Sound, performance, accessibility, the accuracy numbers, playtests and the memory test | **Feature freeze at noon.** After that, only bugs and polish. |
| 9 | Thu Dec 3 | Video (under 3 minutes), README, Kiro write-up, blog post, social post | Everything drafted on Devpost |
| — | Fri Dec 4 | Final checks and **submit by mid-morning PT** | Submitted well before 2:00 PM PT |

**Must-have:**

- 5 sample contracts plus upload
- the analysis with the trust rules
- the guided 3D house with flashlight and wall text
- up to 4 rooms from one shell
- ghost encounters with banish or let it be
- ghosts follow you out
- the sunrise ending
- the two lure screens
- The Reckoning, Madame Clause and the Exorcism Kit
- subtitles, mute and reduced scares

**Stretch goals, only after the freeze checklist is green:**

- voiced ghosts (Amazon Polly or similar)
- WASD walking in the hallway
- PDF export of the Exorcism Kit
- a shareable "curse certificate" image
- mobile support

---

## 14. Video plan (under 3:00)

| Time | Content |
|---|---|
| 0:00–0:15 | The problem: "Almost nobody reads what they sign." Use the firstborn-child study as the hook (check the source and figures). |
| 0:15–0:25 | The one-liner, and who it's for |
| 0:25–1:35 | A real playthrough of the Hollow Pines lease: arrival, flashlight on the fine print, the Zombie encounter, banish one ghost, let one be, ghosts follow you out |
| 1:35–2:05 | The Reckoning: the glowing clauses, a question to Madame Clause, the Exorcism Kit email |
| 2:05–2:25 | The Sunny Side NDA: the sunrise, coffee, and **[YES] [YES]** |
| 2:25–2:50 | How Kiro built it: specs, a hook firing, property-based testing catching an invented quote, Crew building rooms, the accuracy number |
| 2:50–3:00 | The one-liner again |

Use only original or CC0 sound in the video. Record it in the deployed app, not on a local build.

---

## 15. Submission checklist

- [ ] Public GitHub repo, MIT licence shown in the About section, `/.kiro` committed (not gitignored)
- [ ] Live URL works from a cold start; the sample contracts work without any AI call
- [ ] The video is under 3:00, public on YouTube, with no copyrighted music
- [ ] The text description and the Kiro write-up (built from `BUILD-LOG.md`) are done
- [ ] The category is set to Costume Contest. Tick Best Demo, the Blog prize (the post mentions Kiroween 2026), Social Blitz (the post *starts* with #KiroweenHackathon26), and Kiro Crew if there's a separate Crew repo.
- [ ] `ASSETS-LICENSES.md` is complete, with no secrets in the git history
- [ ] Every claim in the README is true and wired in

---

## 16. Main risks

| Risk | Mitigation |
|---|---|
| 3D takes longer than planned | Guided camera, one room shell, The Reckoning shipped first, Gates A and B |
| The AI can't see the 3D scene | Playwright MCP screenshots after every task, and the Playtester agent |
| Slow on a judge's laptop | Low-poly models, a quality toggle, and a desktop-only note |
| The AI invents clauses | The word-for-word quote rule, enforced by property-based tests |
| AI costs or outages during judging | Sample levels prepared in advance; rate limits and a spending cap |
| Asset licence problems | CC0-first sources, the licence file, and a hook that enforces it |
| Solo builder burnout | Fixed daily goals, feature freeze on Dec 2, no stretch goals before the freeze |

---

## 17. Decisions log (2026-11-25)

The following decisions were made after the initial brief was written. They supersede any conflicting wording above.

### 17.1 Steering file context cost
`#[[file:docs/design-brief.md]]` references are removed from all `inclusion: always` steering files. Each of those files instead carries a plain note that the full brief is at `docs/design-brief.md` and should be opened only when a task needs detail not covered in the steering file. The reference is kept only in `game-design.md` (which uses `inclusion: fileMatch`).

### 17.2 LLM provider — swappable adapter
All AI calls go through a single adapter module (`src/analysis/llm-adapter.ts`). Provider and model are chosen entirely through environment variables:

- `LLM_PROVIDER` — `google` (default) or `bedrock`
- `LLM_MODEL` — model identifier; default value shown in `.env.example`
- `LLM_API_KEY` — API key for the chosen provider

Default provider: **Google Gemini**, fast/free tier. Alternative: **Amazon Bedrock**. Model names are never hard-coded outside `.env.example` and `llm-adapter.ts`.

### 17.3 Room-ranking rule (max 4 rooms)
When findings span more than four monster types, rooms are assigned to the four highest-ranked types:

1. Most-severe finding in the type (Killer > Curse > Haunting).
2. Tie-break 1: number of findings (more wins).
3. Tie-break 2: fixed order — Vampire, Zombie, Mummy, Phantom, Werewolf.

Demoted types appear on the hallway walls and in full on The Reckoning. Property-based tests must verify this for any input.

### 17.4 SpectreSocial — always 3 rooms, easter egg on hallway wall
The SpectreSocial sample always has exactly **3 rooms** (Phantom, Werewolf, Mummy). The firstborn-child clause is an **easter egg** finding: type `"easter-egg"`, shown on the hallway wall and on The Reckoning with a 😉 marker. It is not a monster type and never gets a room.

### 17.5 Madame Clause is text-only
Madame Clause has no voice. Voiced ghosts and a voiced Madame Clause remain stretch goals.

### 17.6 ToS;DR accuracy evaluation data
ToS;DR data is **never committed to the repo** unless its licence explicitly allows redistribution in a public open-source repo. The evaluation script (`scripts/accuracy-eval.ts` or similar) downloads the data at run time. Only the script and the aggregate results (catch rate, false-alarm rate) are committed.

### 17.7 game-design.md fileMatchPattern coupling
`game-design.md` uses `inclusion: fileMatch` with `fileMatchPattern: "src/game/**"`. If the 3D game folder is ever moved or renamed, that pattern must be updated in `.kiro/steering/game-design.md` at the same time.
