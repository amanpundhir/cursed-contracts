# Cursed Contracts

> **Every bad clause is a ghost. Fix it, or it haunts you forever.**

- **Live demo:** [TODO: Live Demo URL]
- **Demo video:** [TODO: YouTube Demo Video URL]

Cursed Contracts turns any contract into **Fine Print Manor**, a short 3D haunted house you play in your browser. Every bad clause is a ghost. You read the fine print by flashlight, face each ghost, and choose to banish it or let it follow you out. The session always ends on **The Reckoning**: the full document with every cursed clause glowing, a plain-English guide, and an Exorcism Kit of rewrites and a negotiation email.

It is built for people who sign leases, gym memberships, job contracts and app terms without reading them, and it is always on the side of the person signing.

---

## Player flow

| Route | Screen | What happens |
|---|---|---|
| `/` | Landing | Title and one-liner. Pick one of 5 sample contracts or upload your own text-based PDF. |
| `/summoning` | Summoning | Candle-and-smoke loading scene while the analysis runs. Samples are instant and make no AI calls. |
| `/choice` | The choice | "Enter the house… if you dare" (about 2–3 minutes) or "Just show me the results". |
| `/lures` | The lures | Only on the results path: at most two playful screens, then "Fine. Go. We'll be here." |
| `/game` | Fine Print Manor | Arrival at the front door, a hallway with the fine print on the walls, up to 4 monster rooms with a boss wraith each, and an Exit where the ghosts you let be follow you out. A contract with no Curse or Killer clauses plays the **Sunrise Ending** in a bedroom at dawn instead. |
| `/reckoning` | The Reckoning | Always the final screen. The glowing document, the curse list, the **Exorcism Kit** (rewrites and a negotiation email) and **Madame Clause**, a text-only guide behind a floating angel launcher in the bottom-right corner. |

### The monsters

Every flagged clause is one of five monster types, at one of three severities (Haunting, Curse, Killer).

| Monster | Meaning | Room |
|---|---|---|
| 🧛 Vampire | Drains your money: hidden fees, penalties, price increases | Dining hall |
| 🧟 Zombie | Won't die: auto-renewal, hard cancellation, lock-in | Cellar |
| 👁️ Phantom | Watches you: data sharing, tracking, broad consent | Portrait gallery |
| 🪦 Mummy | Binds and gags you: forced arbitration, class-action waivers, liability caps | Crypt |
| 🐺 Werewolf | Changes form: "we may change these terms at any time", vague wording | Library |

When a contract has more than four types, the four worst become rooms. The rest are written on the hallway walls and still appear in full on The Reckoning.

### Playing

- WASD or the arrow keys to walk, mouse look with Pointer Lock (Esc frees the cursor), and **E** on the crosshair prompt.
- Every action also has a HUD button, so the whole game plays with Tab, Enter and Space alone.
- Comfort controls: Reduced scares, mute and volume, a High / Low quality toggle, and respect for `prefers-reduced-motion`. Without WebGL the game falls back to a text-only house.

---

## Trust rules

These are enforced in code and covered by tests.

1. **Every quote is found word for word in the document** (whitespace differences are ignored). A finding whose quote cannot be found is dropped and recorded in the analysis `rejectionLog`. The AI cannot invent clauses.
2. **Fixed types and severities.** Monster type must be one of the five types and severity one of the three levels. Anything else is rejected.
3. **Zero stored uploads.** Uploaded documents are processed and then thrown away. The PDF text is extracted in the browser with pdf.js, and the Landing page says so.
4. **"Not legal advice"** appears on The Reckoning and in every Madame Clause reply, in character.
5. **Rate limits and a size cap** (about 30 pages) on uploads protect AI costs.

---

## Assets

All 3D assets are scanned **CC0** models and textures from [Poly Haven](https://polyhaven.com), stored in the repo and served from the same origin. The game never loads anything from another origin at runtime.

- **Models:** 18 glTF models (`<id>_1k.gltf` plus their `.bin` and `textures/` files) in `public/models/<id>/`.
- **Textures:** 7 PBR texture sets (1K diffuse, OpenGL normal and roughness `.jpg`) in `public/textures/<id>/`.
- `scripts/fetch-polyhaven-assets.mjs` downloaded them once from the Poly Haven API and checked each file's MD5.
- Fonts (Creepster and Atkinson Hyperlegible Next, SIL OFL 1.1) are self-hosted at build time through `next/font/google`.
- Sound is procedural Web Audio, so there are no sound files and no copyrighted music.

Every asset, its source URL and its licence is listed in [`ASSETS-LICENSES.md`](ASSETS-LICENSES.md).

---

## Tests and budgets

| Check | Result |
|---|---|
| Vitest unit and fast-check property tests | **1,345 tests in 108 files**, all passing |
| Playwright end-to-end tests | **48 tests**, run against mock LLM fixtures (`tests/e2e/fixtures/`), with `guardNetwork` failing any game test that calls the AI routes or another origin |
| Import-boundary checks (`tests/unit/import-boundaries.test.ts`) | **81 checks** that keep analysis, game and The Reckoning connected only through `LevelDescription` |
| Sample answer keys (`tests/unit/answer-key.test.ts`) | **5/5 sample contracts** have every planted clause caught |
| Triangle budget (`tests/e2e/game-performance.test.ts`) | Every place stays under **100,000 triangles per frame** on High (last run: Hallway 50,385, Vampire 69,953, Werewolf 90,330, Zombie 94,764) |
| Frame rate, Chrome on a laptop, Low quality | [TODO: my laptop Chrome Low-quality FPS check] |

---

## How Kiro built it

- **Specs** (`.kiro/specs/`): four specs, each with requirements, design and tasks, built in order: `contract-analysis`, `level-generator`, `reckoning-and-flow` and `fine-print-manor`.
- **Steering docs** (`.kiro/steering/`): `product.md`, `tech.md`, `structure.md`, `horror-design.md`, `workflow.md`, and `game-design.md`, which loads only when files under `src/game/` are in play.
- **Hooks** (`.kiro/hooks/`): run the Vitest suite when `src/` changes, re-run the answer-key, prompt and Madame Clause tests when the analysis prompts or the Validator change, check `ASSETS-LICENSES.md` when an asset is added, and check for API keys and `.env.local` values in tracked files.
- **`BUILD-LOG.md`:** a dated entry after every task, covering what was asked, what was done, which Kiro features were used and what was surprising.
- **Playwright screenshot loop:** after visual work in the game, Kiro took Playwright screenshots (and sampled pixels) to see what it had built, then tuned light, colour and framing from them.
- **Parallel sub-agents:** four rooms in one batch, and later the five rooms plus the bedroom in six parallel agents from one shared brief.
- **Scrap and rebuild, Pass A and Pass B.** The first version of the manor used cartoon primitives and a sheet-cone ghost. It was scrapped for a gritty PC-horror look in two passes:
  - **Pass A:** local CC0 Poly Haven models and 1K PBR textures, ACES tone mapping, a hand-held flashlight model, a rebuilt corridor, real oak doors with brass nameplates, the front-door arrival and a minimal HUD.
  - **Pass B:** the boss ghost rebuilt as a wraith from the `gothic_statue` model with a GLSL dissolve and pinpoint eyes, the five monster rooms, the sunrise bedroom and the exit rebuilt with real models, and solid props. To stay under the triangle budget, the 213k-triangle candlestick model was replaced by a 520-triangle lathe traced from its outline.

---

## Local setup

Requires Node.js and npm.

```bash
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
npm install
npm run dev                  # http://localhost:3000
```

The 5 sample contracts work without any API key. To analyse your own PDFs, fill in `.env.local`:

| Variable | Purpose |
|---|---|
| `LLM_PROVIDER` | `google` (default) or `bedrock` |
| `LLM_MODEL` | Model name for the chosen provider (required, no default) |
| `LLM_API_KEY` | API key for the chosen provider |
| `AWS_REGION` | Only for Bedrock |

Tests:

```bash
npm test             # Vitest unit and property tests (vitest run)
npm run test:e2e     # Playwright e2e (starts its own dev server on port 3100 with the mock AI)
```

---

## Known limits

- English only.
- Text-based PDFs only (no scanned or image PDFs).
- Desktop Chrome only. Mobile is not supported.
- The AI can miss clauses, and it is not a lawyer. Nothing here is legal advice.

---

## License

[MIT](LICENSE)
