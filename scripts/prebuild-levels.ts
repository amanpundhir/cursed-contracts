// Pre-builds level.json for the five sample contracts from their
// analysis.json files (Requirements 12.1-12.7).
//
// Usage:
//   npm run prebuild-levels
//
// Makes zero AI calls and needs no environment file. Output is
// deterministic, so a second run leaves the files byte-identical.
//
// Paths: the repo root is resolved from __dirname (tsx provides it).

import path from "node:path";
import { SAMPLE_SLUGS, writeFileAtomic } from "./prebuild-lib";
import { buildLevels, formatLevelSummary } from "./prebuild-levels-lib";

const ROOT = path.resolve(__dirname, "..");
const log = (line: string): void => console.error(line);

async function main(): Promise<number> {
  const summary = await buildLevels(SAMPLE_SLUGS, {
    root: ROOT,
    log,
    writeFileAtomic,
  });
  log(formatLevelSummary(summary));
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
