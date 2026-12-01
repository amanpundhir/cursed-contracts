// Import-boundary checks for the whole of src/ (design "Import boundaries",
// structure.md "The one-connection rule").
//
// The test reads source text only; it never imports the modules it checks.
// One scanner collects every module specifier in a file:
//   import x from "m"  /  import type { X } from "m"  (single or multi-line)
//   export { x } from "m"  /  export * from "m"
//   import "m"  (side effect)
//   import("m")  (dynamic, including React.lazy(() => import("m")) and
//                 next/dynamic(() => import("m")))
//   require("m")
//   new URL("m", import.meta.url)  (asset reference, e.g. the pdf.js worker)
// Whole-line `//` comments and block comments are removed first, so a comment
// that mentions a forbidden path is not counted.
//
// The project graph is built by buildProject() from (key, source) pairs, so
// the game rules run on the real src/ and on synthetic sources (to prove they
// fail when broken) through the same functions.
//
// Requirements: 1.3, 11.6, 13.3, 23.1, 29.5, 29.6, 30.8, 30.9, 33.3
// fine-print-manor Requirements: 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 29.3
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

/** The scanned files of a source tree and the import graph between them. */
interface Project {
  files: ScannedFile[];
  byKey: Map<string, ScannedFile>;
  /** File key → keys of the scanned files it imports (any import kind). */
  edges: Map<string, string[]>;
  /** File key → keys of the scanned files that import it. */
  importers: Map<string, string[]>;
}

/** Maps a src target to the scanned file it names, if any. */
function fileForIn(project: Project, target: Target): string | null {
  if (target.kind !== "src") return null;
  const p = target.path;
  // `./x.js` may name x.ts or x.tsx (TypeScript ESM spelling).
  const stem = p.replace(/\.(m?js|jsx)$/, "");
  for (const candidate of [
    p,
    `${p}.ts`,
    `${p}.tsx`,
    `${p}/index.ts`,
    `${p}/index.tsx`,
    `${stem}.ts`,
    `${stem}.tsx`,
  ]) {
    if (project.byKey.has(candidate)) return candidate;
  }
  return null;
}

/** Builds a Project from `src/`-relative keys (posix, with extension) and sources. */
function buildProject(entries: { key: string; source: string }[]): Project {
  const files: ScannedFile[] = entries.map(({ key, source }) => ({
    key,
    source,
    imports: scanImports(source).map((imp) => ({ ...imp, target: resolveTarget(key, imp.spec) })),
  }));
  const project: Project = {
    files,
    byKey: new Map(files.map((f) => [f.key, f])),
    edges: new Map(),
    importers: new Map(files.map((f) => [f.key, []])),
  };
  for (const f of files) {
    const tos = [
      ...new Set(f.imports.map((i) => fileForIn(project, i.target)).filter((k): k is string => k !== null)),
    ];
    project.edges.set(f.key, tos);
  }
  for (const [from, tos] of project.edges) for (const to of tos) project.importers.get(to)?.push(from);
  return project;
}

/** Every src file reachable from `start` (including `start`). */
function reachableIn(project: Project, start: string): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const next = queue.shift() as string;
    for (const to of project.edges.get(next) ?? []) {
      if (!seen.has(to)) {
        seen.add(to);
        queue.push(to);
      }
    }
  }
  return seen;
}

const PROJECT = buildProject(
  listSourceFiles(SRC).map((full) => ({
    key: toPosix(relative(SRC, full)),
    source: readFileSync(full, "utf8"),
  })),
);
const FILES = PROJECT.files;
const BY_KEY = PROJECT.byKey;
const IMPORTERS = PROJECT.importers;
const fileFor = (target: Target) => fileForIn(PROJECT, target);
const reachable = (start: string) => reachableIn(PROJECT, start);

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

// ── Game rules (fine-print-manor Requirements 2.5, 3.1–3.5) ─────────
// Each rule returns a list of violations, empty when the rule holds. They take
// a Project so the negative tests below can run them on synthetic sources.

const THREE_PACKAGES = [
  "three",
  "@react-three/fiber",
  "@react-three/drei",
  "@react-three/postprocessing",
  "postprocessing",
];
const threePkg = (t: Target) => THREE_PACKAGES.some((name) => isPackage(t, name));

/** src/ areas the game may use. Everything else in src/ is off limits. */
const GAME_ALLOWED_AREAS = ["game", "lib"];
const gameMayUse = (t: Target) => t.kind !== "src" || GAME_ALLOWED_AREAS.some((a) => isUnder(t, a));
/** Game code that must stay importable without the 3D chunk (user guardrail). */
const LIGHT_GAME_AREAS = ["game/hud", "game/state", "game/logic"];
const GAME_CLIENT = "app/_components/GameClient.tsx";

const filesIn = (project: Project, ...areas: string[]) =>
  project.files.filter((f) => areas.some((a) => keyIsUnder(f.key, a)));

/**
 * Rule 3.1 / 3.2: every file under src/game/, and every src file it reaches,
 * imports only src/game/ and src/lib/ among src files, and never
 * @google/genai or pdfjs-dist.
 */
function gameDependencyViolations(project: Project): string[] {
  const out = new Set<string>();
  for (const start of filesIn(project, "game")) {
    for (const key of reachableIn(project, start.key)) {
      const via = key === start.key ? start.key : `${start.key} reaches ${key}`;
      if (!GAME_ALLOWED_AREAS.some((a) => keyIsUnder(key, a))) out.add(via);
      for (const imp of project.byKey.get(key)?.imports ?? []) {
        if (!gameMayUse(imp.target) || genai(imp.target) || pdfjs(imp.target)) {
          out.add(`${via} -> ${imp.spec}`);
        }
      }
    }
  }
  return [...out];
}

/** Rule 2.5: the Three.js packages are imported only by files under src/game/. */
function threeOutsideGameViolations(project: Project): string[] {
  return offenders(
    project.files.filter((f) => !keyIsUnder(f.key, "game")),
    threePkg,
  );
}

/** Guardrail: HUD, state and logic code never reach a Three.js package. */
function lightGameViolations(project: Project): string[] {
  const out = new Set<string>();
  for (const start of filesIn(project, ...LIGHT_GAME_AREAS)) {
    for (const key of reachableIn(project, start.key)) {
      for (const imp of project.byKey.get(key)?.imports ?? []) {
        if (threePkg(imp.target)) {
          out.add(`${key === start.key ? start.key : `${start.key} reaches ${key}`} -> ${imp.spec}`);
        }
      }
    }
  }
  return [...out];
}

/**
 * Rule 3.3: GameClient.tsx reaches src/game/ only through dynamic import()
 * (no static import, `import type`, re-export, side-effect import or
 * require), and no other src/app/ file imports src/game/ at all.
 */
function gameClientViolations(project: Project): string[] {
  const out: string[] = [];
  const client = project.byKey.get(GAME_CLIENT);
  if (client === undefined) return [`${GAME_CLIENT} is missing`];
  const gameImports = client.imports.filter((i) => isUnder(i.target, "game"));
  for (const imp of gameImports) {
    if (imp.kind !== "dynamic") out.push(`${GAME_CLIENT} -> ${imp.spec} (${imp.kind}, must be dynamic import())`);
  }
  if (!gameImports.some((i) => i.kind === "dynamic")) out.push(`${GAME_CLIENT} has no dynamic import() of src/game/`);
  const others = filesIn(project, "app").filter((f) => f.key !== GAME_CLIENT);
  out.push(...offenders(others, (t) => isUnder(t, "game")));
  return out;
}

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
      `import type DefaultType from "@/game/default-type";`,
      `const Lazy = React.lazy(() => import("./Lazy"));`,
      `const Dyn = dynamic(() => import("@/game/GameRoot"), { ssr: false });`,
      `const spread = import(`,
      `  "pkg-f"`,
      `);`,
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
        "static:@/game/default-type",
        "dynamic:./Lazy",
        "dynamic:@/game/GameRoot",
        "dynamic:pkg-f",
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

  it("resolves alias and relative spellings of src/game/ and the Three.js packages", () => {
    const game = (t: Target) => isUnder(t, "game");
    expect(game(resolveTarget("app/_components/GameClient.tsx", "@/game/GameRoot"))).toBe(true);
    expect(game(resolveTarget("app/_components/GameClient.tsx", "../../game/GameRoot"))).toBe(true);
    expect(game(resolveTarget("app/_components/GameClient.tsx", "src/game"))).toBe(true);
    expect(game(resolveTarget("app/_components/GameClient.tsx", "./gameHelpers"))).toBe(false);
    expect(isUnder(resolveTarget("game/hud/Hud.tsx", "../../level/generate"), "level")).toBe(true);
    expect(gameMayUse(resolveTarget("game/hud/Hud.tsx", "../../lib/types"))).toBe(true);
    expect(gameMayUse(resolveTarget("game/hud/Hud.tsx", "../Scene"))).toBe(true);
    expect(gameMayUse(resolveTarget("game/hud/Hud.tsx", "../../samples/x/level.json"))).toBe(false);
    expect(threePkg(resolveTarget("x.ts", "three"))).toBe(true);
    expect(threePkg(resolveTarget("x.ts", "three/examples/jsm/Addons.js"))).toBe(true);
    expect(threePkg(resolveTarget("x.ts", "@react-three/fiber"))).toBe(true);
    expect(threePkg(resolveTarget("x.ts", "postprocessing"))).toBe(true);
    expect(threePkg(resolveTarget("x.ts", "threex"))).toBe(false);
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

describe("game: src/game/ and its client-only loading (fine-print-manor Req 2.5, 3)", () => {
  it("has files to check, and GameClient.tsx exists (3.5)", () => {
    expect(inAreas("game").length).toBeGreaterThan(0);
    expect(filesIn(PROJECT, ...LIGHT_GAME_AREAS).length).toBeGreaterThan(0);
    expect(BY_KEY.has(GAME_CLIENT)).toBe(true);
    // The scanner sees the real game imports, so the rules below are not vacuous.
    const specsOf = (key: string) => (BY_KEY.get(key)?.imports ?? []).map((i) => `${i.kind}:${i.spec}`);
    expect(specsOf(GAME_CLIENT)).toContain("dynamic:@/game/GameRoot");
    expect(specsOf("game/Scene.tsx")).toContain("static:@react-three/fiber");
    expect(PROJECT.edges.get("game/GameRoot.tsx")).toContain("game/Scene.tsx");
  });

  it("imports only src/lib/ and src/game/ among src files, directly and transitively, and never @google/genai or pdfjs-dist (3.1, 3.2)", () => {
    expect(gameDependencyViolations(PROJECT)).toEqual([]);
  });

  it("is the only place that imports three, @react-three/* or postprocessing (2.5)", () => {
    expect(threeOutsideGameViolations(PROJECT)).toEqual([]);
  });

  it("keeps src/game/hud, src/game/state and src/game/logic free of Three.js, directly and transitively", () => {
    expect(lightGameViolations(PROJECT)).toEqual([]);
  });

  it("is reached from src/app/ only by GameClient.tsx, and only through dynamic import() (3.3)", () => {
    expect(gameClientViolations(PROJECT)).toEqual([]);
  });
});

describe("game rules fail when broken (fine-print-manor Req 3.4)", () => {
  // A small clean tree shaped like the real one. Each case below changes one
  // file and expects its rule to report at least one violation.
  const BASE: Record<string, string> = {
    "lib/types.ts": `export type T = number;`,
    "lib/theme.ts": `import type { T } from "./types";\nexport const x = 1;`,
    "game/GameRoot.tsx": [
      `import type { T } from "@/lib/types";`,
      `import Hud from "./hud/Hud";`,
      `const Scene = lazy(() => import("./Scene"));`,
    ].join("\n"),
    "game/Scene.tsx": [
      `import { Canvas } from "@react-three/fiber";`,
      `import * as THREE from "three";`,
      `import { x } from "../lib/theme";`,
    ].join("\n"),
    "game/hud/Hud.tsx": `import { step } from "@/game/state/reducer";`,
    "game/state/reducer.ts": `import { f } from "../logic/f";`,
    "game/logic/f.ts": `import type { T } from "@/lib/types";`,
    [GAME_CLIENT]: [
      `"use client";`,
      `import dynamic from "next/dynamic";`,
      `import ThemedLoading from "./ThemedLoading";`,
      `const GameRoot = dynamic(() => import("@/game/GameRoot"), { ssr: false });`,
    ].join("\n"),
    "app/_components/ThemedLoading.tsx": `export default function ThemedLoading() { return null; }`,
    "app/game/page.tsx": `import GameClient from "../_components/GameClient";`,
    "analysis/prompt.ts": `export const p = 1;`,
    "level/generate.ts": `export const g = 1;`,
    "reckoning/spans.ts": `export const s = 1;`,
  };
  const DYNAMIC = `const G = dynamic(() => import("@/game/GameRoot"), { ssr: false });`;

  /** BASE with `files` replacing or adding entries; `null` removes a file. */
  function synthetic(files: Record<string, string | null> = {}): Project {
    const merged: Record<string, string | null> = { ...BASE, ...files };
    return buildProject(
      Object.entries(merged).flatMap(([key, source]) => (source === null ? [] : [{ key, source }])),
    );
  }

  type Rule = (project: Project) => string[];
  const RULES: Record<string, Rule> = {
    gameDependencyViolations,
    threeOutsideGameViolations,
    lightGameViolations,
    gameClientViolations,
  };

  it("the clean synthetic tree passes every rule", () => {
    const project = synthetic();
    for (const [name, rule] of Object.entries(RULES)) expect(rule(project), name).toEqual([]);
  });

  const BROKEN: { name: string; rule: Rule; files: Record<string, string | null> }[] = [
    // Rule 3.1 / 3.2
    { name: "game imports src/analysis/ by alias", rule: gameDependencyViolations, files: { "game/logic/f.ts": `import { p } from "@/analysis/prompt";` } },
    { name: "game imports src/reckoning/ by relative path", rule: gameDependencyViolations, files: { "game/hud/Hud.tsx": `import { s } from "../../reckoning/spans";` } },
    { name: "game imports src/app/ (type only)", rule: gameDependencyViolations, files: { "game/GameRoot.tsx": `import type ThemedLoading from "@/app/_components/ThemedLoading";` } },
    { name: "game imports src/samples/ JSON", rule: gameDependencyViolations, files: { "game/GameRoot.tsx": `import level from "@/samples/hollow-pines/level.json";` } },
    { name: "game re-exports src/level/", rule: gameDependencyViolations, files: { "game/logic/f.ts": `export { g } from "../../level/generate";` } },
    { name: "game reaches src/level/ through src/lib/", rule: gameDependencyViolations, files: { "lib/theme.ts": `import { g } from "@/level/generate";\nexport const x = 1;` } },
    { name: "game reaches @google/genai through src/lib/", rule: gameDependencyViolations, files: { "lib/types.ts": `import { GoogleGenAI } from "@google/genai";` } },
    { name: "game imports pdfjs-dist dynamically", rule: gameDependencyViolations, files: { "game/logic/f.ts": `const pdf = await import("pdfjs-dist");` } },
    // Rule 2.5
    { name: "src/lib/ imports a three type", rule: threeOutsideGameViolations, files: { "lib/types.ts": `import type { Mesh } from "three";` } },
    { name: "src/app/ imports @react-three/drei", rule: threeOutsideGameViolations, files: { "app/game/page.tsx": `import { Text3D } from "@react-three/drei";` } },
    { name: "src/reckoning/ lazy-loads postprocessing", rule: threeOutsideGameViolations, files: { "reckoning/spans.ts": `const pp = import("postprocessing");` } },
    // HUD / state / logic guardrail
    { name: "HUD imports three", rule: lightGameViolations, files: { "game/hud/Hud.tsx": `import { Color } from "three";` } },
    { name: "state reaches three through Scene.tsx", rule: lightGameViolations, files: { "game/state/reducer.ts": `import { Canvas } from "../Scene";` } },
    { name: "logic lazy-loads Scene.tsx with React.lazy", rule: lightGameViolations, files: { "game/logic/f.ts": `const S = React.lazy(() => import("@/game/Scene"));` } },
    { name: "state imports @react-three/postprocessing", rule: lightGameViolations, files: { "game/state/reducer.ts": `import { Bloom } from "@react-three/postprocessing";` } },
    // Rule 3.3
    { name: "GameClient statically imports @/game", rule: gameClientViolations, files: { [GAME_CLIENT]: `import GameRoot from "@/game/GameRoot";\n${DYNAMIC}` } },
    { name: "GameClient uses import type from @/game", rule: gameClientViolations, files: { [GAME_CLIENT]: `import type { Props } from "@/game/GameRoot";\n${DYNAMIC}` } },
    { name: "GameClient statically imports a relative game path", rule: gameClientViolations, files: { [GAME_CLIENT]: `import GameRoot from "../../game/GameRoot";\n${DYNAMIC}` } },
    { name: "GameClient re-exports from @/game", rule: gameClientViolations, files: { [GAME_CLIENT]: `export { default } from "@/game/GameRoot";\n${DYNAMIC}` } },
    { name: "GameClient has a side-effect import of @/game", rule: gameClientViolations, files: { [GAME_CLIENT]: `import "@/game/Scene";\n${DYNAMIC}` } },
    { name: "GameClient has no dynamic import of src/game/", rule: gameClientViolations, files: { [GAME_CLIENT]: `"use client";\nexport default function GameClient() { return null; }` } },
    { name: "another src/app/ file imports src/game/, even dynamically", rule: gameClientViolations, files: { "app/game/page.tsx": DYNAMIC } },
    { name: "GameClient.tsx is missing", rule: gameClientViolations, files: { [GAME_CLIENT]: null } },
  ];

  it.each(BROKEN)("$name", ({ rule, files }) => {
    expect(rule(synthetic(files))).not.toEqual([]);
  });
});

describe("route segment config", () => {
  it("no file under src/ exports `runtime`", () => {
    expect(FILES.filter((f) => exportsRuntime(f.source)).map((f) => f.key)).toEqual([]);
  });
});
