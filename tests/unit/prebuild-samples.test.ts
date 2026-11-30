import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SAMPLE_SLUGS,
  parseArgs,
  runPrebuild,
  summarizeResult,
  writeFileAtomic,
} from "../../scripts/prebuild-lib";
import type { AnalysisResult, Finding } from "../../src/lib/types";

function result(severities: Finding["severity"][], rejected = 0): AnalysisResult {
  return {
    documentTitle: "T",
    documentType: "other",
    otherPartyName: "X",
    findings: severities.map((severity) => ({ severity }) as Finding),
    rejectionLog: new Array(rejected).fill({}),
  } as unknown as AnalysisResult;
}

describe("parseArgs", () => {
  it("parses flags", () => {
    expect(parseArgs([])).toEqual({ dryRun: false, only: null });
    expect(parseArgs(["--dry-run", "--only", "sunny-side"])).toEqual({
      dryRun: true,
      only: "sunny-side",
    });
  });
  it("rejects unknown slugs and arguments", () => {
    expect(() => parseArgs(["--only", "nope"])).toThrow();
    expect(() => parseArgs(["--only"])).toThrow();
    expect(() => parseArgs(["--wat"])).toThrow();
  });
});

describe("summarizeResult", () => {
  it("counts findings by severity and rejections", () => {
    const s = summarizeResult("hollow-pines", result(["Killer", "Curse", "Curse"], 2));
    expect(s.findings).toBe(3);
    expect(s.rejectedCount).toBe(2);
    expect(s.bySeverity).toEqual({ Haunting: 0, Curse: 2, Killer: 1 });
  });
});

describe("file writing and run", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "prebuild-"));
    for (const slug of SAMPLE_SLUGS) {
      const dir = path.join(root, "src", "samples", slug);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "contract.txt"), `text of ${slug}`);
    }
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("writeFileAtomic does not clobber the file when the write fails", async () => {
    const file = path.join(root, "out.json");
    await writeFile(file, "good");
    await expect(
      writeFileAtomic(path.join(root, "missing-dir", "out.json"), "x"),
    ).rejects.toThrow();
    expect(await readFile(file, "utf8")).toBe("good");
  });

  it("calls analyze once per slug with the contract text and writes JSON", async () => {
    const analyze = vi.fn(async () => result(["Haunting"]));
    const summary = await runPrebuild(SAMPLE_SLUGS, { analyze, root, log: () => {} });
    expect(analyze).toHaveBeenCalledTimes(5);
    expect(analyze).toHaveBeenCalledWith("text of hollow-pines");
    expect(summary.succeeded).toHaveLength(5);
    const out = await readFile(
      path.join(root, "src", "samples", "sunny-side", "analysis.json"),
      "utf8",
    );
    expect(JSON.parse(out).documentTitle).toBe("T");
    expect(out.endsWith("\n")).toBe(true);
  });

  it("continues after a failure and keeps the old analysis.json", async () => {
    const existing = path.join(root, "src", "samples", "hollow-pines", "analysis.json");
    await writeFile(existing, "old");
    const analyze = vi.fn(async (text: string) => {
      if (text.includes("hollow-pines")) throw new Error("boom");
      return result([]);
    });
    const summary = await runPrebuild(SAMPLE_SLUGS, { analyze, root, log: () => {} });
    expect(summary.failed.map((f) => f.slug)).toEqual(["hollow-pines"]);
    expect(summary.succeeded).toHaveLength(4);
    expect(await readFile(existing, "utf8")).toBe("old");
  });
});
