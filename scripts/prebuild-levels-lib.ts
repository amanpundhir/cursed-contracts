// Pure, injectable helper for scripts/prebuild-levels.ts.
// Reads each sample's analysis.json, builds a LevelDescription and writes
// level.json. Makes no AI calls. Requirements 12.1-12.7.

import { promises as fs } from "node:fs";
import path from "node:path";
import { generateLevel } from "../src/level/generate";
import type { AnalysisResult } from "../src/lib/types";
import type { SampleSlug } from "./prebuild-lib";

export interface LevelRunDeps {
  /** Repo root; samples live in <root>/src/samples/<slug>/ */
  root: string;
  log: (line: string) => void;
  /** Defaults to fs.readFile (utf8). */
  readFile?: (p: string) => Promise<string>;
  /** Pass writeFileAtomic from prebuild-lib. */
  writeFileAtomic: (p: string, c: string) => Promise<void>;
}

export interface LevelRunSummary {
  succeeded: SampleSlug[];
  failed: { slug: SampleSlug; error: string }[];
}

/** Minimal shape check: enough to trust the object before generating a level. */
function isAnalysisShape(value: unknown): value is AnalysisResult {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.documentTitle === "string" &&
    typeof v.otherPartyName === "string" &&
    Array.isArray(v.findings)
  );
}

/**
 * Build level.json for each slug, one at a time. A failure on one slug is
 * logged (slug and a short reason, never file contents) and recorded. It
 * never stops the other slugs and never touches that slug's existing
 * level.json.
 */
export async function buildLevels(
  slugs: readonly SampleSlug[],
  deps: LevelRunDeps,
): Promise<LevelRunSummary> {
  const read = deps.readFile ?? ((p: string) => fs.readFile(p, "utf8"));
  const summary: LevelRunSummary = { succeeded: [], failed: [] };

  for (const slug of slugs) {
    const dir = path.join(deps.root, "src", "samples", slug);
    try {
      deps.log(`[${slug}] reading analysis.json`);
      const raw = await read(path.join(dir, "analysis.json"));
      const parsed: unknown = JSON.parse(raw);
      if (!isAnalysisShape(parsed)) {
        throw new Error("analysis.json has an unexpected shape");
      }
      const level = generateLevel(parsed);
      await deps.writeFileAtomic(
        path.join(dir, "level.json"),
        JSON.stringify(level, null, 2) + "\n",
      );
      summary.succeeded.push(slug);
      deps.log(
        `[${slug}] wrote level.json (${level.path}, ${level.rooms.length} rooms)`,
      );
    } catch (err) {
      // Only the error name and message: never the file contents.
      const msg =
        err instanceof SyntaxError
          ? "analysis.json is not valid JSON"
          : err instanceof Error
            ? `${err.name}: ${err.message}`
            : "unknown error";
      summary.failed.push({ slug, error: msg });
      deps.log(`[${slug}] FAILED: ${msg}`);
    }
  }
  return summary;
}

export function formatLevelSummary(summary: LevelRunSummary): string {
  const lines = ["", "=== prebuild-levels summary ==="];
  for (const slug of summary.succeeded) lines.push(`OK     ${slug}`);
  for (const f of summary.failed) lines.push(`FAILED ${f.slug}: ${f.error}`);
  lines.push(
    `${summary.succeeded.length} succeeded, ${summary.failed.length} failed`,
  );
  return lines.join("\n");
}
