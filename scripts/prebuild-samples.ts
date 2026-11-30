// Pre-builds analysis.json for the five sample contracts (Requirements 8.1-8.3).
//
// Usage:
//   npm run prebuild-samples                 # all five samples (calls the real LLM)
//   npm run prebuild-samples -- --only hollow-pines
//   npm run prebuild-samples -- --dry-run    # no LLM call, no env file, writes nothing
//
// Uses the SAME analyze() as the runtime API route (no shortcut).
// Samples run one at a time. Free-tier rate limits may make a slug fail;
// just re-run with --only <slug> for the ones that failed.
//
// Paths: the repo root is resolved from __dirname (this project is CommonJS
// by default, and tsx provides __dirname), so it works from any cwd.

import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import { MAX_EXTRACTED_BYTES, utf8ByteLength } from "../src/lib/constants";
import {
  SAMPLE_SLUGS,
  formatSummary,
  parseArgs,
  runPrebuild,
} from "./prebuild-lib";

const ROOT = path.resolve(__dirname, "..");
const log = (line: string): void => console.error(line);

function loadEnvLocal(): void {
  const envPath = path.join(ROOT, ".env.local");
  if (!existsSync(envPath)) {
    log("Warning: .env.local not found; relying on variables already set in the shell.");
    return;
  }
  try {
    // Node's loadEnvFile does NOT override variables already in the environment.
    process.loadEnvFile(envPath);
    log("Loaded .env.local");
  } catch {
    log("Warning: .env.local exists but could not be loaded.");
  }
}

async function dryRun(slugs: readonly (typeof SAMPLE_SLUGS)[number][]): Promise<number> {
  log(`Dry run. Samples: ${slugs.join(", ")}`);
  let bad = 0;
  for (const slug of slugs) {
    const file = path.join(ROOT, "src", "samples", slug, "contract.txt");
    try {
      const text = await fs.readFile(file, "utf8");
      const bytes = utf8ByteLength(text);
      const words = text.split(/\s+/).filter(Boolean).length;
      const note = bytes > MAX_EXTRACTED_BYTES ? " (TOO LARGE)" : "";
      if (note) bad++;
      log(`[${slug}] ${words} words, ${bytes} bytes${note}`);
    } catch {
      bad++;
      log(`[${slug}] MISSING contract.txt`);
    }
  }
  // Prove imports and the "@/" alias resolve. analyze is NOT called.
  const mod = await import("../src/analysis/analyze");
  log(`analyze() import OK (${typeof mod.analyze}); not called. Nothing written.`);
  return bad > 0 ? 1 : 0;
}

async function main(): Promise<number> {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    log(err instanceof Error ? err.message : String(err));
    return 2;
  }
  const slugs = opts.only ? [opts.only] : SAMPLE_SLUGS;

  if (opts.dryRun) return dryRun(slugs);

  loadEnvLocal();
  const { analyze } = await import("../src/analysis/analyze");
  const summary = await runPrebuild(slugs, { analyze, root: ROOT, log });
  log(formatSummary(summary));
  return summary.failed.length > 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    log(`Unexpected error: ${err instanceof Error ? err.name : "unknown"}`);
    process.exitCode = 1;
  },
);
