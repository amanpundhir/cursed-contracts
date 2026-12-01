// Answer-key coverage + analysis.json well-formedness (no network, no AI).
// Reads the pre-built analysis.json files produced by `npm run prebuild-samples`.
// Validates: Requirements 8.4, 8.5, 8.6, 8.7 (and Task 22 verification: 8.1-8.3)
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DOCUMENT_TYPES, MONSTER_TYPES, REJECTION_REASONS, SEVERITIES } from "@/lib/types";
import type { AnalysisResult, Finding, MonsterType, Severity } from "@/lib/types";
import { buildNormToOrig, normalise, resolveQuotePosition } from "@/analysis/validate";

interface KeyClause {
  quote: string;
  monsterType: MonsterType;
  severity: Severity;
}
interface AnswerKey {
  slug: string;
  documentTitle: string;
  clauses: KeyClause[];
}

const SAMPLES_DIR = path.resolve(__dirname, "..", "..", "src", "samples");
const SLUGS = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
] as const;

interface Loaded {
  contract: string;
  key: AnswerKey;
  rawAnalysis: string;
  analysis: AnalysisResult;
}

function load(slug: string): Loaded {
  const dir = path.join(SAMPLES_DIR, slug);
  const contract = readFileSync(path.join(dir, "contract.txt"), "utf8");
  const key = JSON.parse(readFileSync(path.join(dir, "answer-key.json"), "utf8")) as AnswerKey;
  const rawAnalysis = readFileSync(path.join(dir, "analysis.json"), "utf8");
  const analysis = JSON.parse(rawAnalysis) as AnalysisResult;
  return { contract, key, rawAnalysis, analysis };
}

const short = (s: string): string => {
  const n = normalise(s);
  return n.length > 200 ? `${n.slice(0, 197)}...` : n;
};

/** Character span of a quote in the contract: exact indexOf, else whitespace-normalised mapping. */
function spanOf(contract: string, quote: string): { start: number; end: number } | null {
  const i = contract.indexOf(quote);
  if (i !== -1) return { start: i, end: i + quote.length };
  const normText = normalise(contract);
  const pos = resolveQuotePosition(
    contract,
    normText,
    buildNormToOrig(contract),
    normalise(quote),
    undefined,
  );
  return pos ? { start: pos.startIndex, end: pos.endIndex } : null;
}

const overlaps = (aS: number, aE: number, bS: number, bE: number): boolean =>
  Math.max(aS, bS) < Math.min(aE, bE);

const isNonBlank = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

describe("analysis.json files are well-formed AnalysisResult", () => {
  for (const slug of SLUGS) {
    it(`${slug}: shape, positions and round trip`, () => {
      const { contract, rawAnalysis, analysis } = load(slug);
      const problems: string[] = [];

      if (!isNonBlank(analysis.documentTitle)) problems.push("documentTitle not a non-empty string");
      if (!(DOCUMENT_TYPES as readonly string[]).includes(analysis.documentType)) {
        problems.push(`documentType invalid: ${String(analysis.documentType)}`);
      }
      if (typeof analysis.otherPartyName !== "string") problems.push("otherPartyName not a string");
      if (!Array.isArray(analysis.findings)) problems.push("findings not an array");
      if (!Array.isArray(analysis.rejectionLog)) problems.push("rejectionLog not an array");

      const findings = Array.isArray(analysis.findings) ? analysis.findings : [];
      if (findings.length > 25) problems.push(`findings.length ${findings.length} > 25`);

      findings.forEach((f: Finding, i: number) => {
        const tag = `finding[${i}]`;
        if (!isNonBlank(f.quote)) problems.push(`${tag}: empty quote`);
        const okInts =
          Number.isInteger(f.startIndex) &&
          Number.isInteger(f.endIndex) &&
          f.startIndex >= 0 &&
          f.startIndex < f.endIndex &&
          f.endIndex <= contract.length;
        if (!okInts) {
          problems.push(`${tag}: bad indices ${f.startIndex}..${f.endIndex} (contract length ${contract.length})`);
        } else if (normalise(contract.slice(f.startIndex, f.endIndex)) !== normalise(f.quote ?? "")) {
          problems.push(`${tag}: round trip failed for "${short(f.quote)}"`);
        }
        if (!(MONSTER_TYPES as readonly string[]).includes(f.monsterType)) {
          problems.push(`${tag}: bad monsterType ${String(f.monsterType)}`);
        }
        if (!(SEVERITIES as readonly string[]).includes(f.severity)) {
          problems.push(`${tag}: bad severity ${String(f.severity)}`);
        }
        for (const k of ["explanation", "whoItHurts", "curseLine"] as const) {
          if (!isNonBlank(f[k])) problems.push(`${tag}: empty ${k}`);
        }
        const rw: unknown = f.rewrites;
        if (!Array.isArray(rw) || (rw.length !== 2 && rw.length !== 3) || !rw.every(isNonBlank)) {
          problems.push(`${tag}: rewrites must be 2-3 non-empty strings`);
        }
      });

      const log = Array.isArray(analysis.rejectionLog) ? analysis.rejectionLog : [];
      log.forEach((r, i) => {
        if (!(REJECTION_REASONS as readonly string[]).includes(r.reason)) {
          problems.push(`rejectionLog[${i}]: bad reason ${String(r.reason)}`);
        }
      });

      // Secret-leak sanity check.
      if (rawAnalysis.includes("LLM_API_KEY")) problems.push("contains the text LLM_API_KEY");
      if (/AIza[0-9A-Za-z_-]{20,}/.test(rawAnalysis)) problems.push("contains an API-key-like string");

      expect(problems, `[${slug}] analysis.json problems:\n${problems.join("\n")}`).toEqual([]);
    });
  }
});

describe("answer-key coverage (Req 8.4, 8.5)", () => {
  const summary: string[] = [];

  for (const slug of SLUGS) {
    it(`${slug}: every answer-key clause has an overlapping finding of the same type`, () => {
      const { contract, key, analysis } = load(slug);
      const failures: string[] = [];
      let covered = 0;
      const touched = new Set<number>();

      for (const clause of key.clauses) {
        const span = spanOf(contract, clause.quote);
        if (!span) {
          failures.push(`[${slug}] NO SPAN: cannot locate in contract.txt: ${short(clause.quote)}`);
          continue;
        }
        const overlapping = analysis.findings.filter((f, idx) => {
          const hit = overlaps(span.start, span.end, f.startIndex, f.endIndex);
          if (hit) touched.add(idx);
          return hit;
        });
        const sameType = overlapping.filter((f) => f.monsterType === clause.monsterType);

        if (overlapping.length === 0) {
          failures.push(
            `[${slug}] MISSED: ${short(clause.quote)} (expected ${clause.monsterType}/${clause.severity}) — no overlapping accepted finding`,
          );
        } else if (sameType.length === 0) {
          const types = [...new Set(overlapping.map((f) => f.monsterType))].join(", ");
          failures.push(
            `[${slug}] MISTYPED: ${short(clause.quote)} expected ${clause.monsterType} but overlapping finding(s) are ${types}`,
          );
        } else {
          covered++;
          const best = sameType[0];
          if (best.severity !== clause.severity) {
            console.warn(
              `[${slug}] severity mismatch: "${short(clause.quote)}" expected ${clause.severity}, got ${best.severity}`,
            );
          }
        }
      }

      // Findings that overlap no answer-key clause: informational only.
      for (const clause of key.clauses) {
        const span = spanOf(contract, clause.quote);
        if (!span) continue;
        analysis.findings.forEach((f, idx) => {
          if (overlaps(span.start, span.end, f.startIndex, f.endIndex)) touched.add(idx);
        });
      }
      const extras = analysis.findings.length - touched.size;
      summary.push(
        `${slug}: findings=${analysis.findings.length}, rejected=${analysis.rejectionLog.length}, key covered=${covered}/${key.clauses.length}, extras (no key overlap)=${extras}`,
      );

      expect(failures, failures.join("\n")).toEqual([]);
    });
  }

  it("prints an informational summary", () => {
    console.info(`answer-key summary:\n${summary.join("\n")}`);
    expect(true).toBe(true);
  });
});

describe("special sample rules", () => {
  it("sunny-side has no Curse or Killer findings (Req 8.6)", () => {
    const { analysis } = load("sunny-side");
    const offenders = analysis.findings
      .filter((f) => f.severity === "Curse" || f.severity === "Killer")
      .map((f) => `${f.severity}/${f.monsterType}: ${short(f.quote)}`);
    expect(offenders, `[sunny-side] Curse/Killer findings:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("spectresocial has exactly one easter-egg finding (Req 8.7)", () => {
    const { analysis } = load("spectresocial");
    const eggs = analysis.findings.filter((f) => f.monsterType === "easter-egg");
    expect(
      eggs.length,
      `[spectresocial] expected exactly 1 easter-egg finding, found ${eggs.length}: ${eggs.map((f) => short(f.quote)).join(" | ")}`,
    ).toBe(1);
  });
});
