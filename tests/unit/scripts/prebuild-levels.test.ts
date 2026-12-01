import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildLevels } from "../../../scripts/prebuild-levels-lib";
import { SAMPLE_SLUGS } from "../../../scripts/prebuild-lib";
import { generateLevel } from "../../../src/level/generate";
import type { AnalysisResult, Finding } from "../../../src/lib/types";

const ROOT = path.resolve("/fake-root");
const analysisPath = (slug: string): string =>
  path.join(ROOT, "src", "samples", slug, "analysis.json");
const levelPath = (slug: string): string =>
  path.join(ROOT, "src", "samples", slug, "level.json");

const finding: Finding = {
  quote: "We may change these terms at any time.",
  startIndex: 0,
  endIndex: 38,
  monsterType: "Werewolf",
  severity: "Curse",
  explanation: "They can rewrite the deal.",
  whoItHurts: "The signer",
  rewrites: ["Give 30 days notice.", "Changes need your consent."],
  curseLine: "The words shift beneath your gaze...",
};

const analysis: AnalysisResult = {
  documentTitle: "Test Contract",
  documentType: "terms-of-service",
  otherPartyName: "Acme",
  findings: [finding],
  rejectionLog: [],
};

function makeFakes(files: Record<string, string>) {
  const written = new Map<string, string>();
  const logs: string[] = [];
  return {
    written,
    logs,
    deps: {
      root: ROOT,
      log: (l: string) => logs.push(l),
      readFile: async (p: string): Promise<string> => {
        if (p in files) return files[p];
        throw new Error("ENOENT: no such file");
      },
      writeFileAtomic: async (p: string, c: string): Promise<void> => {
        written.set(p, c);
      },
    },
  };
}

describe("buildLevels", () => {
  it("writes the exact expected JSON for a valid analysis", async () => {
    const [first] = SAMPLE_SLUGS;
    const { deps, written } = makeFakes({
      [analysisPath(first)]: JSON.stringify(analysis),
    });
    const summary = await buildLevels([first], deps);
    expect(summary.succeeded).toEqual([first]);
    expect(summary.failed).toEqual([]);
    expect(written.get(levelPath(first))).toBe(
      JSON.stringify(generateLevel(analysis), null, 2) + "\n",
    );
  });

  it("reports a missing file and invalid JSON as failed, writes nothing for them, and continues", async () => {
    const [a, b, c] = SAMPLE_SLUGS;
    const { deps, written } = makeFakes({
      // a: missing
      [analysisPath(b)]: "{ not json",
      [analysisPath(c)]: JSON.stringify(analysis),
    });
    const summary = await buildLevels([a, b, c], deps);
    expect(summary.failed.map((f) => f.slug)).toEqual([a, b]);
    expect(summary.succeeded).toEqual([c]);
    expect(written.has(levelPath(a))).toBe(false);
    expect(written.has(levelPath(b))).toBe(false);
    expect(written.has(levelPath(c))).toBe(true);
  });

  it("produces identical output text on a second run", async () => {
    const [first] = SAMPLE_SLUGS;
    const files = { [analysisPath(first)]: JSON.stringify(analysis) };
    const run1 = makeFakes(files);
    const run2 = makeFakes(files);
    await buildLevels([first], run1.deps);
    await buildLevels([first], run2.deps);
    expect(run2.written.get(levelPath(first))).toBe(
      run1.written.get(levelPath(first)),
    );
  });
});

describe("prebuild-levels boundary", () => {
  const files = ["scripts/prebuild-levels.ts", "scripts/prebuild-levels-lib.ts"];
  for (const file of files) {
    it(`${file} never references the AI layer or .env.local`, () => {
      const text = readFileSync(path.resolve(file), "utf8");
      expect(text).not.toContain("llm-adapter");
      expect(text).not.toContain("analyze");
      expect(text).not.toContain(".env.local");
    });
  }
});
