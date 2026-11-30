// Pure helpers for scripts/prebuild-samples.ts. No side effects on import,
// no LLM imports: `analyze` is injected so this module is unit-testable.
// Requirements 8.1, 8.2, 8.3.

import { promises as fs } from "node:fs";
import path from "node:path";
import { MAX_EXTRACTED_BYTES, utf8ByteLength } from "../src/lib/constants";
import type { AnalysisResult, Severity } from "../src/lib/types";

export const SAMPLE_SLUGS = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
] as const;
export type SampleSlug = (typeof SAMPLE_SLUGS)[number];

export interface CliOptions {
  dryRun: boolean;
  only: SampleSlug | null;
}

/** Parse argv (without node/script entries). Throws Error on bad input. */
export function parseArgs(args: readonly string[]): CliOptions {
  let dryRun = false;
  let only: SampleSlug | null = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--only") {
      const value = args[++i];
      if (!value || !(SAMPLE_SLUGS as readonly string[]).includes(value)) {
        throw new Error(
          `--only needs one of: ${SAMPLE_SLUGS.join(", ")} (got "${value ?? ""}")`,
        );
      }
      only = value as SampleSlug;
    } else {
      throw new Error(`Unknown argument "${arg}"`);
    }
  }
  return { dryRun, only };
}

/** Write to a temp file, then rename, so a failure never leaves a partial file. */
export async function writeFileAtomic(
  filePath: string,
  content: string,
): Promise<void> {
  const tmp = `${filePath}.tmp-${process.pid}`;
  try {
    await fs.writeFile(tmp, content, "utf8");
    await fs.rename(tmp, filePath);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

export interface SlugSuccess {
  slug: SampleSlug;
  findings: number;
  rejectedCount: number;
  bySeverity: Record<Severity, number>;
}
export interface SlugFailure {
  slug: SampleSlug;
  error: string;
}
export interface RunSummary {
  succeeded: SlugSuccess[];
  failed: SlugFailure[];
}

export function summarizeResult(
  slug: SampleSlug,
  result: AnalysisResult,
): SlugSuccess {
  const bySeverity: Record<Severity, number> = {
    Haunting: 0,
    Curse: 0,
    Killer: 0,
  };
  for (const f of result.findings) bySeverity[f.severity]++;
  return {
    slug,
    findings: result.findings.length,
    rejectedCount: result.rejectionLog.length,
    bySeverity,
  };
}

export function formatSummary(summary: RunSummary): string {
  const lines = ["", "=== prebuild-samples summary ==="];
  for (const s of summary.succeeded) {
    lines.push(
      `OK     ${s.slug}: ${s.findings} findings ` +
        `(Haunting ${s.bySeverity.Haunting}, Curse ${s.bySeverity.Curse}, Killer ${s.bySeverity.Killer}), ` +
        `${s.rejectedCount} rejected`,
    );
  }
  for (const f of summary.failed) lines.push(`FAILED ${f.slug}: ${f.error}`);
  lines.push(
    `${summary.succeeded.length} succeeded, ${summary.failed.length} failed`,
  );
  return lines.join("\n");
}

export interface RunDeps {
  analyze: (text: string) => Promise<AnalysisResult>;
  /** Repo root; samples live in <root>/src/samples/<slug>/ */
  root: string;
  log: (line: string) => void;
}

/**
 * Analyse each slug sequentially. A failure on one slug is logged and
 * recorded; it never stops the others and never touches that slug's
 * existing analysis.json.
 */
export async function runPrebuild(
  slugs: readonly SampleSlug[],
  deps: RunDeps,
): Promise<RunSummary> {
  const summary: RunSummary = { succeeded: [], failed: [] };
  for (const slug of slugs) {
    const dir = path.join(deps.root, "src", "samples", slug);
    try {
      deps.log(`[${slug}] reading contract.txt`);
      const text = await fs.readFile(path.join(dir, "contract.txt"), "utf8");
      if (utf8ByteLength(text) > MAX_EXTRACTED_BYTES) {
        throw new Error(`contract.txt exceeds ${MAX_EXTRACTED_BYTES} bytes`);
      }
      deps.log(`[${slug}] analysing...`);
      const result = await deps.analyze(text);
      await writeFileAtomic(
        path.join(dir, "analysis.json"),
        JSON.stringify(result, null, 2) + "\n",
      );
      const ok = summarizeResult(slug, result);
      summary.succeeded.push(ok);
      deps.log(`[${slug}] wrote analysis.json (${ok.findings} findings)`);
    } catch (err) {
      const msg =
        err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      summary.failed.push({ slug, error: msg });
      deps.log(`[${slug}] FAILED: ${msg}`);
    }
  }
  return summary;
}
