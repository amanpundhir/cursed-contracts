# BUILD-LOG — Cursed Contracts

A running diary of what was built each day, what Kiro did, and anything surprising.
Used for the hackathon write-up and the blog post.

---

## 2026-11-25 — Steering docs

**What I asked for:**
Read `docs/design-brief.md` and create six steering files in `.kiro/steering/` plus this `BUILD-LOG.md`.

**What was done:**
Created the `.kiro/steering/` directory and wrote all six steering files from the brief:

- `product.md` — one-liner, pitch, audience, experience flow, trust rules, known limits.
- `tech.md` — full stack, rules (no new libraries, strict TS, API keys in env, sample contracts require no AI calls), and commands to run the project.
- `structure.md` — proposed folder layout separating pages, Reckoning UI, 3D game, analysis, level generator, sample contracts, assets and tests; naming conventions; the one-connection rule (only `LevelDescription` crosses the three areas).
- `horror-design.md` — the full monster table with the Sunrise row, severity levels and glow strength, ghost visual rules, tone (PG-13), Madame Clause persona, accessibility rules, asset licence rules.
- `game-design.md` — scope rules (guided camera, one room shell), beats and time caps, ghost encounter, sunrise ending, performance rules. Set to `fileMatch` on `src/game/**` so it only loads when working on the 3D game.
- `workflow.md` — small steps with Git commits, test-before-claiming, Playwright screenshots for 3D work, BUILD-LOG entries, secrets policy, plain-language explanations.

**Kiro features used:**
Steering docs (`.kiro/steering/`), `#[[file:docs/design-brief.md]]` references for live linking, `inclusion: always` and `inclusion: fileMatch` front matter.

**Anything surprising:**
The brief is unusually complete and internally consistent. The only genuine ambiguities are listed at the end of the session that created these files — worth resolving before writing the first spec.

---

## 2026-11-25 — Steering decisions and .gitignore

**What I asked for:**
Apply seven decisions to the steering docs and design brief: strip `#[[file:...]]` refs from always-on steering files, make the LLM provider swappable via env vars, add the room-ranking rule, lock SpectreSocial to 3 rooms with an easter-egg finding, make Madame Clause text-only, keep ToS;DR eval data out of the repo, and note the fileMatchPattern coupling. Also create a `.gitignore`.

**What was done:**
- Removed `#[[file:docs/design-brief.md]]` from `product.md`, `tech.md`, `structure.md`, and `horror-design.md`. Replaced each with a plain prose note pointing to the brief.
- Rewrote the AI row in `tech.md` to describe the swappable adapter (`src/analysis/llm-adapter.ts`), `LLM_PROVIDER` / `LLM_MODEL` / `LLM_API_KEY` env vars, Google Gemini as default, Amazon Bedrock as alternative.
- Added a **Room-ranking rule** section to `structure.md` (Killer > Curse > Haunting → finding count → fixed type order) with a note that property-based tests must verify it.
- Added a **SpectreSocial easter egg** section to `structure.md` (always 3 rooms; firstborn clause is type `"easter-egg"`, shown on hallway wall and Reckoning with a wink, never a room).
- Updated the "four rooms" bullet in `game-design.md` to include the full ranking rule.
- Updated Madame Clause in `horror-design.md` to say text-only; voices are a stretch goal.
- Appended a §17 Decisions log to `docs/design-brief.md` covering all seven decisions.
- Created `.gitignore` for Next.js + TypeScript: ignores `node_modules/`, all `.env*` files (except `.env.example`), `.next/`, `out/`, `.vercel/`, `coverage/`, `playwright-report/`, `test-results/`, `screenshots/`, and common OS/editor noise. `.kiro/` is explicitly NOT ignored, with a comment explaining why.

**Kiro features used:**
Steering docs (edits to `.kiro/steering/`), `str_replace` for targeted edits, `fs_append` for addenda.

**Anything surprising:**
Nothing broke, but the SpectreSocial easter egg required introducing a new `"easter-egg"` type value in the `LevelDescription` schema — it is a valid type alongside the five monster types, but it is never rendered as a monster room. Worth flagging when the `contract-analysis` spec is written, so the schema includes it from the start.

---

## 2026-11-25 — .gitignore and docs/screenshots

**What I asked for:**
Collapse the individual `.env` lines in `.gitignore` into `.env*` / `!.env.example`, keep `screenshots/` ignored, and create `docs/screenshots/` (committed) with a README explaining its purpose.

**What was done:**
- Replaced four separate `.env` lines in `.gitignore` with `.env*` followed by `!.env.example`. This catches any future env file variants (`.env.staging`, `.env.ci`, etc.) without needing to list them manually.
- Created `docs/screenshots/README.md` explaining the folder is for hand-picked write-up images, and that the auto-generated Playwright diary stays in the gitignored `/screenshots/`.

**Kiro features used:**
`str_replace` for the targeted `.gitignore` edit, `fs_write` to create the new file.

**Anything surprising:**
Nothing unexpected. The `!.env.example` negation pattern is a common Git idiom; the previous explicit list was fragile against new env file names.

---

## 2026-11-25 — Bug fix: /screenshots/ gitignore pattern

**What I asked for:**
Fix a bug where `screenshots/` in `.gitignore` also matched `docs/screenshots/`, causing `docs/screenshots/README.md` to be silently ignored.

**What you did (bug you made and caught):**
In the previous step I wrote `screenshots/` — a pattern without a leading slash. In Git, a pattern without a leading slash matches that directory name anywhere in the tree, so it was swallowing `docs/screenshots/` along with the root-level `/screenshots/` Playwright diary. Changed the pattern to `/screenshots/`, which anchors it to the repository root and leaves `docs/screenshots/` unaffected. Verified with `git check-ignore -v docs/screenshots/README.md` (printed nothing — file is not ignored) and `git status` (README now appears as untracked).

**Kiro features used:**
`str_replace` for the one-line fix, `execute_pwsh` to run the verification commands.

**Anything surprising:**
Classic Git footgun. A trailing slash means "only match directories"; a leading slash means "only match at the root". The two look similar but do very different things, and mixing them up is easy.

---
