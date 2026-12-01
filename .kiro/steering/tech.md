---
inclusion: always
---

# Tech — Cursed Contracts

Full brief §9 (Technology) is at `docs/design-brief.md` — open it only when a task needs detail not covered here.

---

## Stack

| Need | Choice |
|---|---|
| App and server | **Next.js** with **TypeScript** (strict mode — `"strict": true` in tsconfig) |
| 3D | **React Three Fiber** + **drei** helpers + **postprocessing** (fog, film grain, vignette, bloom) |
| 3D wall text | drei's `<Text3D>` with an open-licence handwritten font |
| Sound | Three.js positional audio (in-room) + Web Audio API (ambient drones — no licence issues) |
| PDF reading | **pdf.js** text extraction |
| AI | One LLM API with structured JSON output — **swappable via environment variables** (see below) |
| Tests | **Vitest** (unit) + **fast-check** (property-based) + **Playwright** (end-to-end + screenshots) |
| Hosting | **Vercel** free tier |
| Repo | Public GitHub, MIT licence, `/.kiro` committed at the root |

---

## LLM provider — swappable adapter

All AI calls go through a single adapter module at `src/analysis/llm-adapter.ts`. Nothing outside that file knows which provider or model is in use.

Provider and model are set via environment variables:

| Variable | Purpose | Example |
|---|---|---|
| `LLM_PROVIDER` | Which provider to use | `google` or `bedrock` |
| `LLM_MODEL` | Which model to use | set per provider — see `.env.example` |
| `LLM_API_KEY` | API key for the chosen provider | your key |

**Default:** Google Gemini on its free/fast tier (`LLM_PROVIDER=google`).  
**Alternative:** Amazon Bedrock (`LLM_PROVIDER=bedrock`), which suits AWS-sponsored deployments.

Model names are never hard-coded outside `.env.example` and `llm-adapter.ts`. To switch providers, change the two env vars and restart.

---

## Rules

- **No new libraries** without first explaining why the existing stack can't do the job.
- **TypeScript strict mode** throughout. No `any` without a comment explaining why.
- **API keys in environment variables only.** Provide a `.env.example` listing every variable with a placeholder value. Never put secrets in code or commit history.
- **The 5 sample contracts never make AI calls.** Their level descriptions are computed in advance and stored as static JSON. Judges can play every sample with the AI service offline.
- **Rate limits and a size cap** (~30 pages / ~150 KB extracted text) on every upload endpoint.
- **Uploaded document bytes are discarded** after the analysis response is sent.

---

## Running the project

```bash
# Install dependencies
npm install

# Start development server (run this manually in your terminal — it stays running)
npm run dev

# Run unit and property-based tests (single run, no watch)
npx vitest run

# Run end-to-end tests (starts its own dev server on port 3100 with the mock AI;
# `npm run dev` does NOT need to be running)
npx playwright test

# Production build
npm run build
```

Environment variables are read from `.env.local` in development. Copy `.env.example` to `.env.local` and fill in your API key before starting.
