---
inclusion: always
---

# Workflow — Cursed Contracts

---

## Work in small steps

Implement one thing at a time. After each working step, stop and tell me to commit to Git. Suggest a commit message in [conventional commits](https://www.conventionalcommits.org/) format, for example:

```
feat(analysis): add quote-lookup trust rule
```

Do not bundle unrelated changes into one commit.

---

## Always run the tests

After any code change, run the relevant tests before saying the work is done:

```bash
npx vitest run          # unit and property-based tests
npx playwright test     # end-to-end tests (starts its own dev server on port 3100 with the mock AI)
```

**Never claim something works without running it.** If a test fails, fix it before moving on.

---

## Screenshots for 3D work

For anything visual inside the game (`src/game/`), take a Playwright screenshot so you can actually see what was built. Save screenshots to `/screenshots/` with a descriptive name (e.g. `zombie-room-ghost-encounter.png`). This builds a visual diary for the hackathon write-up.

---

## BUILD-LOG.md — after every task

After finishing any task, append a dated entry to `BUILD-LOG.md` at the project root. Each entry should include:

- **What I asked for** — my prompt or goal, in one or two sentences.
- **What you did** — a plain-language summary of the steps taken.
- **Kiro features used** — which Kiro surfaces were involved (spec, steering, hook, agent, Crew, MCP, etc.).
- **Anything surprising** — unexpected problems, interesting AI behaviour, or anything worth noting in the write-up.

---

## Secrets and `.kiro`

- **Never commit secrets.** API keys, tokens and credentials go in `.env.local` only, which is gitignored. `.env.example` lists every variable with a placeholder.
- **Never put `.kiro` in `.gitignore`.** The steering docs, specs and hooks must be committed and visible in the public repo — they are part of the submission.

---

## Explaining decisions

I am a solo builder who is new to web development and game development. After every non-trivial change:

- **Explain what you did in plain language.** Assume I don't know the framework or the concept you used.
- **When there is a choice to make**, present the options briefly and state your recommendation and the reason for it. Don't just pick silently.
- If something is a shortcut or a known trade-off, name it so I can decide whether it's acceptable.
