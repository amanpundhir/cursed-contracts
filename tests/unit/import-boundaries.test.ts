// Import-boundary checks for the whole of src/ (design "Import boundaries",
// structure.md "The one-connection rule").
//
// The test reads source text only; it never imports the modules it checks.
// One scanner collects every module specifier in a file:
//   import x from "m"  /  import type { X } from "m"  (single or multi-line)
//   export { x } from "m"  /  export * from "m"
//   import "m"  (side effect)
//   import("m")  (dynamic)
//   require("m")
//   new URL("m", import.meta.url)  (asset reference, e.g. the pdf.js worker)
// Whole-line `//` comments and block comments are removed first, so a comment
// that mentions a forbidden path is not counted.
//
// Requirements: 1.3, 11.6, 13.3, 23.1, 29.5, 29.6, 30.8, 30.9, 33.3
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "../../src");

// ── Scanner ──────────────────────────────────────────────────────────

type ImportKind = "static" | "side-effect" | "dynamic" | "require" | "url";

interface RawImport {
  kind: ImportKind;
  spec: string;
}

const IMPORT_PATTERNS: [ImportKind, RegExp][] = [
  // `import … from "m"` and `export … from "m"`, across lines. The gap may not
  // contain a quote or a semicolon, so it cannot run into another statement.
  ["static", /\b(?:import|export)\b[^;'"`]*?\bfrom\s*(["'])([^"'\n]+)\1/g],
  ["side-effect", /\bimport\s*(["'])([^"'\n]+)\1/g],
  ["dynamic", /\bimport\s*\(\s*(["'`])([^"'`\n]+)\1\s*[,)]/g],
  ["require", /\brequire\s*\(\s*(["'`])([^"'`\n]+)\1\s*\)/g],
  ["url", /\bnew\s+URL\s*\(\s*(["'`])([^"'`\n]+)\1\s*,\s*import\.meta\.url/g],
];

/** Removes whole-line `//` comments and block comments that start a line. */
function stripComments(source: string): string {
  return source
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function scanImports(source: string): RawImport[] {
  const code = stripComments(source);
  const found: RawImport[] = [];
  for (const [kind, re] of IMPORT_PATTERNS) {
    for (const m of code.matchAll(re)) found.push({ kind, spec: m[2] });
  }
  return found;
}

/** True when the file's first statement is the "use client" directive. */
function isUseClient(source: string): boolean {
  const body = source.replace(/^\uFEFF/, "");
  return /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*(["'])use client\1/.test(body);
}

function exportsRuntime(source: string): boolean {
  const code = stripComments(source);
  return [
    /\bexport\s+(?:declare\s+)?(?:const|let|var)\s+runtime\b/,
    /\bexport\s+(?:async\s+)?function\s*\*?\s*runtime\b/,
    /\bexport\s*\{[^}]*\bruntime\b[^}]*\}/,
  ].some((re) => re.test(code));
}

// ── Resolution ───────────────────────────────────────────────────────

/** A specifier resolved to a path inside src/ (posix, no extension) or a package. */
type Target =
  | { kind: "src"; path: string }
  | { kind: "package"; name: string }
  | { kind: "outside"; spec: string };

function toPosix(p: string): string {
  return p.split(sep).join("/");
}

function resolveTarget(fromKey: string, rawSpec: string): Target {
  const spec = rawSpec.replace(/\?.*$/, "");
  if (spec.startsWith("@/")) return { kind: "src", path: spec.slice(2) };
  if (spec.startsWith("src/")) return { kind: "src", path: spec.slice(4) };
  if (spec.startsWith(".")) {
    const abs = resolve(dirname(join(SRC, fromKey)), spec);
    const rel = toPosix(relative(SRC, abs));
    if (rel.startsWith("..")) return { kind: "outside", spec };
    return { kind: "src", path: rel };
  }
  if (spec.startsWith("/")) return { kind: "outside", spec };
  return { kind: "package", name: spec };
}

function isUnder(target: Target, area: string): boolean {
  return target.kind === "src" && (target.path === area || target.path.startsWith(`${area}/`));
}

function isPackage(target: Target, name: string): boolean {
  return target.kind === "package" && (target.name === name || target.name.startsWith(`${name}/`));
}

/** Key for a file: path relative to src/, posix separators, with extension. */
function keyIsUnder(key: string, area: string): boolean {
  return key.startsWith(`${area}/`);
}

// ── Project scan ─────────────────────────────────────────────────────

interface ScannedFile {
  key: string;
  source: string;
  imports: (RawImport & { target: Target })[];
}

function listSourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = join(root, name);
    if (statSync(full).isDirectory()) return listSourceFiles(full);
    if (name.endsWith(".d.ts")) return [];
    return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(name) ? [full] : [];
  });
}

const FILES: ScannedFile[] = listSourceFiles(SRC).map((full) => {
  const key = toPosix(relative(SRC, full));
  const source = readFileSync(full, "utf8");
  const imports = scanImports(source).map((imp) => ({ ...imp, target: resolveTarget(key, imp.spec) }));
  return { key, source, imports };
});
const BY_KEY = new Map(FILES.map((f) => [f.key, f]));

/** Maps a src target to the scanned file it names, if any. */
function fileFor(target: Target): string | null {
  if (target.kind !== "src") return null;
  const p = target.path;
  for (const candidate of [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`]) {
    if (BY_KEY.has(candidate)) return candidate;
  }
  return null;
}

const EDGES = new Map<string, string[]>(
  FILES.map((f) => [
    f.key,
    [...new Set(f.imports.map((i) => fileFor(i.target)).filter((k): k is string => k !== null))],
  ]),
);

const IMPORTERS = new Map<string, string[]>(FILES.map((f) => [f.key, []]));
for (const [from, tos] of EDGES) for (const to of tos) IMPORTERS.get(to)?.push(from);

/** Every src file reachable from `start` (including `start`). */
function reachable(start: string): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const next = queue.shift() as string;
    for (const to of EDGES.get(next) ?? []) {
      if (!seen.has(to)) {
        seen.add(to);
        queue.push(to);
      }
    }
  }
  return seen;
}

/**
 * Browser code: a "use client" file, or a file that is imported at least once
 * and only by browser code. Cycles count as not browser code.
 */
function isBrowserCode(key: string, visiting = new Set<string>()): boolean {
  const file = BY_KEY.get(key);
  if (file === undefined) return false;
  if (isUseClient(file.source)) return true;
  if (keyIsUnder(key, "app/api")) return false;
  if (visiting.has(key)) return false;
  const importers = IMPORTERS.get(key) ?? [];
  if (importers.length === 0) return false;
  visiting.add(key);
  const result = importers.every((imp) => isBrowserCode(imp, visiting));
  visiting.delete(key);
  return result;
}

function offenders(
  files: ScannedFile[],
  bad: (target: Target) => boolean,
): string[] {
  return files.flatMap((f) =>
    f.imports.filter((i) => bad(i.target)).map((i) => `${f.key} -> ${i.spec}`),
  );
}

const inAreas = (...areas: string[]) => FILES.filter((f) => areas.some((a) => keyIsUnder(f.key, a)));
const genai = (t: Target) => isPackage(t, "@google/genai");
const pdfjs = (t: Target) => isPackage(t, "pdfjs-dist");
const analysis = (t: Target) => isUnder(t, "analysis");

// ── Tests ────────────────────────────────────────────────────────────

describe("the scanner", () => {
  it("finds every import form and ignores comments", () => {
    const source = [
      `"use client";`,
      `// import { a } from "@/commented/line";`,
      `/* import "@/commented/block"; */`,
      `import {`,
      `  one,`,
      `  type Two,`,
      `} from "@/multi/line";`,
      `import type { T } from '../types-only';`,
      `import Default, * as ns from "pkg-a";`,
      `import "./side-effect.css";`,
      `export { x } from "@/re/export";`,
      `export * from "pkg-b/sub";`,
      `export type { Y } from "./type-export";`,
      `const lazy = await import("pkg-c");`,
      `const old = require('pkg-d');`,
      `const worker = new URL("pkg-e/worker.mjs", import.meta.url);`,
      `const notAnImport = "from \\"nowhere\\"";`,
    ].join("\n");
    const specs = scanImports(source).map((i) => `${i.kind}:${i.spec}`).sort();
    expect(specs).toEqual(
      [
        "static:@/multi/line",
        "static:../types-only",
        "static:pkg-a",
        "side-effect:./side-effect.css",
        "static:@/re/export",
        "static:pkg-b/sub",
        "static:./type-export",
        "dynamic:pkg-c",
        "require:pkg-d",
        "url:pkg-e/worker.mjs",
      ].sort(),
    );
    expect(isUseClient(source)).toBe(true);
    expect(isUseClient(`// header\n'use client';\nexport {}`)).toBe(true);
    expect(isUseClient(`import x from "y";\n"use client";`)).toBe(false);
  });

  it("resolves alias and relative spellings of src/analysis/", () => {
    expect(analysis(resolveTarget("reckoning/a.ts", "@/analysis/extract"))).toBe(true);
    expect(analysis(resolveTarget("reckoning/a.ts", "../analysis/extract"))).toBe(true);
    expect(analysis(resolveTarget("game/rooms/a.tsx", "../../analysis"))).toBe(true);
    expect(analysis(resolveTarget("analysis/a.ts", "./prompt"))).toBe(true);
    expect(analysis(resolveTarget("reckoning/a.ts", "./analysisHelpers"))).toBe(false);
    expect(analysis(resolveTarget("lib/a.ts", "@/lib/analysisClient"))).toBe(false);
    expect(genai(resolveTarget("x.ts", "@google/genai"))).toBe(true);
    expect(genai(resolveTarget("x.ts", "@google/genai/node"))).toBe(true);
    expect(genai(resolveTarget("x.ts", "@google/genai-extra"))).toBe(false);
  });

  it("detects runtime exports", () => {
    expect(exportsRuntime(`export const runtime = "edge";`)).toBe(true);
    expect(exportsRuntime(`const runtime = "edge";\nexport { runtime };`)).toBe(true);
    expect(exportsRuntime(`export { a, runtime as default } from "x";`)).toBe(true);
    expect(exportsRuntime(`// export const runtime = "edge";`)).toBe(false);
    expect(exportsRuntime(`function runtimeNodeEnv() {}\nexport { runtimeNodeEnv };`)).toBe(false);
  });

  it("sees real imports in src/ (so the rules below cannot pass vacuously)", () => {
    const specsOf = (key: string) => (BY_KEY.get(key)?.imports ?? []).map((i) => `${i.kind}:${i.spec}`);
    expect(FILES.length).toBeGreaterThan(30);
    expect(inAreas("reckoning").length).toBeGreaterThan(5);
    expect(inAreas("app").length).toBeGreaterThan(5);
    // Single-line static import.
    expect(specsOf("app/_components/UploadForm.tsx")).toContain("static:@/analysis/extract");
    // Multi-line static import.
    expect(specsOf("app/_components/SummoningClient.tsx")).toContain("static:@/lib/analysisClient");
    // `import type`.
    expect(specsOf("reckoning/offlineNotes.ts")).toContain("static:@/lib/types");
    // `export … from`.
    expect(specsOf("lib/samples.ts").filter((s) => s === "static:@/lib/types").length).toBeGreaterThan(1);
    // Dynamic import() and new URL(…, import.meta.url).
    expect(specsOf("analysis/extract.ts")).toContain("dynamic:pdfjs-dist");
    expect(specsOf("analysis/extract.ts")).toContain("url:pdfjs-dist/build/pdf.worker.min.mjs");
    expect(specsOf("analysis/llm-adapter.ts")).toContain("static:@google/genai");
    // The graph links files.
    expect(IMPORTERS.get("analysis/extract.ts")).toContain("app/_components/UploadForm.tsx");
    expect(isUseClient(BY_KEY.get("app/_components/UploadForm.tsx")?.source ?? "")).toBe(true);
  });
});

describe("one-connection rule: src/reckoning/ and src/game/", () => {
  const scoped = inAreas("reckoning", "game");

  it("import nothing from src/analysis/ or @google/genai", () => {
    expect(offenders(scoped, (t) => analysis(t) || genai(t))).toEqual([]);
  });

  it("do not reach src/analysis/ or @google/genai through other modules either", () => {
    const leaks: string[] = [];
    for (const f of scoped) {
      for (const key of reachable(f.key)) {
        if (keyIsUnder(key, "analysis")) leaks.push(`${f.key} reaches ${key}`);
        const file = BY_KEY.get(key);
        if (file && file.imports.some((i) => genai(i.target))) leaks.push(`${f.key} reaches ${key} (@google/genai)`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it("offlineNotes.ts imports only from src/lib/", () => {
    const file = BY_KEY.get("reckoning/offlineNotes.ts");
    expect(file?.imports.length).toBeGreaterThan(0);
    expect(offenders(file ? [file] : [], (t) => !isUnder(t, "lib"))).toEqual([]);
  });
});

describe("@google/genai", () => {
  it("is imported only by src/analysis/llm-adapter.ts", () => {
    const importers = FILES.filter((f) => f.imports.some((i) => genai(i.target))).map((f) => f.key);
    expect(importers).toEqual(["analysis/llm-adapter.ts"]);
  });
});

describe("src/lib/session.ts", () => {
  it("imports nothing from src/analysis/, src/game/, src/reckoning/ or src/lib/samples", () => {
    const file = BY_KEY.get("lib/session.ts");
    expect(file?.imports.length).toBeGreaterThan(0);
    const bad = (t: Target) =>
      analysis(t) || isUnder(t, "game") || isUnder(t, "reckoning") || isUnder(t, "lib/samples");
    expect(offenders(file ? [file] : [], bad)).toEqual([]);
  });
});

describe("src/lib/samples.ts", () => {
  it("imports only src/lib/types and the bundled files in src/samples/", () => {
    const file = BY_KEY.get("lib/samples.ts");
    expect(file?.imports.length).toBeGreaterThan(0);
    const allowed = (t: Target) => isUnder(t, "lib/types") || isUnder(t, "samples");
    expect(offenders(file ? [file] : [], (t) => !allowed(t))).toEqual([]);
  });

  it("is imported in src/ only by the Landing sample cards", () => {
    expect(IMPORTERS.get("lib/samples.ts")).toEqual(["app/_components/SampleCards.tsx"]);
  });
});

describe("pages and components (src/app/** except src/app/api/**)", () => {
  const pages = inAreas("app").filter((f) => !keyIsUnder(f.key, "app/api"));

  it("only the Landing upload form imports src/analysis/", () => {
    const importers = pages.filter((f) => f.imports.some((i) => analysis(i.target))).map((f) => f.key);
    expect(importers).toEqual(["app/_components/UploadForm.tsx"]);
  });

  it("the upload form takes only the browser Extractor and its error type", () => {
    const file = BY_KEY.get("app/_components/UploadForm.tsx");
    const used = (file?.imports ?? []).filter((i) => analysis(i.target)).map((i) => fileFor(i.target));
    expect(new Set(used)).toEqual(new Set(["analysis/extract.ts", "analysis/errors.ts"]));
  });
});

describe("pdfjs-dist", () => {
  const pdfImporters = FILES.filter((f) => f.imports.some((i) => pdfjs(i.target))).map((f) => f.key);

  it("is referenced only by src/analysis/extract.ts", () => {
    expect(pdfImporters).toEqual(["analysis/extract.ts"]);
  });

  it("is imported only from browser code", () => {
    for (const key of pdfImporters) {
      expect(isBrowserCode(key), `${key} is not browser code`).toBe(true);
    }
    // Pragmatic spell-out of the above for today's code.
    for (const importer of IMPORTERS.get("analysis/extract.ts") ?? []) {
      expect(isUseClient(BY_KEY.get(importer)?.source ?? ""), `${importer} lacks "use client"`).toBe(true);
    }
  });

  it("is never reached from API routes or the LLM adapter", () => {
    const servers = FILES.filter((f) => keyIsUnder(f.key, "app/api") || f.key === "analysis/llm-adapter.ts");
    expect(servers.length).toBeGreaterThan(1);
    const leaks: string[] = [];
    for (const s of servers) {
      for (const key of reachable(s.key)) {
        if (pdfImporters.includes(key)) leaks.push(`${s.key} reaches ${key}`);
      }
    }
    expect(leaks).toEqual([]);
  });
});

describe("route segment config", () => {
  it("no file under src/ exports `runtime`", () => {
    expect(FILES.filter((f) => exportsRuntime(f.source)).map((f) => f.key)).toEqual([]);
  });
});
