// Bundled samples must match their files on disk, keep the fixed slug order,
// and the module itself must stay free of disk, network and AI access.
// Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 30.10
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SAMPLE_SLUGS as PREBUILD_SLUGS } from "../../../scripts/prebuild-lib";
import { LevelDescriptionSchema } from "@/lib/schemas";
import { getSample, SAMPLE_SLUGS, SAMPLES } from "@/lib/samples";

const EXPECTED_ORDER = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
];

function srcPath(relative: string): string {
  return fileURLToPath(new URL(`../../../src/${relative}`, import.meta.url));
}

describe("sample slugs", () => {
  it("are in the fixed order and match the prebuild script", () => {
    expect([...SAMPLE_SLUGS]).toEqual(EXPECTED_ORDER);
    expect([...PREBUILD_SLUGS]).toEqual(EXPECTED_ORDER);
    expect(SAMPLES.map((s) => s.slug)).toEqual(EXPECTED_ORDER);
  });
});

describe.each(EXPECTED_ORDER)("sample %s", (slug) => {
  const sample = SAMPLES.find((s) => s.slug === slug);

  it("exists and getSample returns the same entry", () => {
    expect(sample).toBeDefined();
    expect(getSample(slug as (typeof SAMPLE_SLUGS)[number])).toBe(sample);
  });

  it("contractText equals contract.txt on disk", () => {
    const text = readFileSync(srcPath(`samples/${slug}/contract.txt`), "utf8");
    expect(sample?.contractText).toBe(text);
  });

  it("level deep-equals level.json and passes the schema", () => {
    const json: unknown = JSON.parse(
      readFileSync(srcPath(`samples/${slug}/level.json`), "utf8"),
    );
    expect(sample?.level).toEqual(json);
    expect(LevelDescriptionSchema.safeParse(sample?.level).success).toBe(true);
  });

  it("has a non-empty display name and teaser", () => {
    expect(sample?.displayName.trim().length).toBeGreaterThan(0);
    expect(sample?.teaser.trim().length).toBeGreaterThan(0);
  });
});

describe("samples module source", () => {
  const source = readFileSync(srcPath("lib/samples.ts"), "utf8");

  it("does not import fs", () => {
    expect(source).not.toMatch(/\bfrom\s+["'](node:)?fs(\/promises)?["']/);
    expect(source).not.toMatch(/\brequire\(\s*["'](node:)?fs/);
    expect(source).not.toMatch(/\bimport\s+\*?\s*(as\s+)?fs\b/);
    expect(source).not.toContain("node:fs");
  });

  it("does not fetch, call the analysis code or the API", () => {
    expect(source).not.toContain("fetch(");
    expect(source).not.toContain("analysis/");
    expect(source).not.toContain("/api/");
  });
});
