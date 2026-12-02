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
// fine-print-manor Requirements: 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 29.3, 29.4
// (task 16 added the sound, pure-helper, next/* and asset rules).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "../../src");

// ── Scanner ──────────────────────────────────────────────────────────

type ImportKind = "static" | "side-effect" | "dynamic" | "require" | "url";

interface RawImport {
  kind: ImportKind;
  spec: string;
  /**
   * True for `import type … from` and `export type … from` (erased at
   * runtime). Inline `import { type X }` counts as a runtime import.
   */
  typeOnly: boolean;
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
    for (const m of code.matchAll(re)) {
      const typeOnly = kind === "static" && /^(?:import|export)\s+type\s+(?!from\b)/.test(m[0]);
      found.push({ kind, spec: m[2], typeOnly });
    }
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
  // Any other package in the @react-three scope.
  "@react-three",
  "postprocessing",
  // drei's helper library, should it ever be imported directly.
  "three-stdlib",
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

/** Every Three.js import reached from each file under `areas`, any import kind. */
function threeReachedFrom(project: Project, areas: string[]): string[] {
  const out = new Set<string>();
  for (const start of filesIn(project, ...areas)) {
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

/** Guardrail: HUD, state and logic code never reach a Three.js package. */
function lightGameViolations(project: Project): string[] {
  return threeReachedFrom(project, LIGHT_GAME_AREAS);
}

const SOUND_AREA = "game/sound";
const GAME_SOUND = "game/sound/GameSound.ts";

/**
 * Sound is pure Web Audio: nothing under src/game/sound/ reaches a Three.js
 * package. GameSound.ts (the interface the HUD-side callers and the scene
 * see) has only `import type` / `export type` imports, all from src/game/sound/.
 */
function soundViolations(project: Project): string[] {
  const out = threeReachedFrom(project, [SOUND_AREA]);
  const gameSound = project.byKey.get(GAME_SOUND);
  if (gameSound === undefined) return [...out, `${GAME_SOUND} is missing`];
  for (const imp of gameSound.imports) {
    if (!imp.typeOnly) out.push(`${GAME_SOUND} -> ${imp.spec} (${imp.kind}, must be import type)`);
    if (!isUnder(imp.target, SOUND_AREA)) out.push(`${GAME_SOUND} -> ${imp.spec} (outside src/game/sound/)`);
  }
  return out;
}

/**
 * Pure-data helpers under src/game/: no React, three or @react-three import,
 * not even `import type`. Through other modules they never reach a Three.js
 * package, a runtime React import or a .tsx file. (A reached file may have
 * `import type` from react: rooms/costume.ts names FC for costume components.)
 */
const PURE_HELPERS = [
  "game/camera/viewpoints.ts",
  "game/camera/mouseLook.ts",
  "game/camera/walk.ts",
  "game/camera/aim.ts",
  "game/effects/quality.ts",
  "game/effects/atmosphere.ts",
  "game/effects/flashlightAim.ts",
  "game/effects/triangleCount.ts",
  "game/hallway/hallwayPlaces.ts",
  "game/hallway/exitGhosts.ts",
  "game/rooms/wallPlaces.ts",
  "game/rooms/werewolfWords.ts",
  "game/sunrise/sunriseLight.ts",
  "game/sunrise/bedroomLayout.ts",
  "game/ghost/shape.ts",
  "game/effects/toneMapping.ts",
  "game/effects/handRig.ts",
  "game/effects/assetIds.ts",
  "game/ghost/encounterLayout.ts",
  "game/rooms/roomGeometry.ts",
];

/**
 * The local CC0 models and textures load only through
 * src/game/effects/manorAssets.ts (Pass A of the PC-horror rebuild):
 * - no other file names a three.js / drei asset loader (useGLTF, useLoader,
 *   useTexture, GLTFLoader, TextureLoader, …);
 * - the HUD, state, logic, sound and the pure helpers never reach
 *   manorAssets.ts (directly or through other modules), so they stay
 *   loadable without the 3D chunk and never start a download.
 */
const MANOR_ASSETS = "game/effects/manorAssets.ts";
const LOADER_NAMES = /\b(useGLTF|useLoader|useTexture|useFBX|useKTX2|GLTFLoader|TextureLoader|ImageBitmapLoader|DRACOLoader)\b/;

function assetLoaderViolations(project: Project, pureHelpers: string[] = PURE_HELPERS): string[] {
  const out = new Set<string>();
  for (const f of filesIn(project, "game")) {
    if (f.key === MANOR_ASSETS) continue;
    if (LOADER_NAMES.test(stripComments(f.source))) out.add(`${f.key} names an asset loader`);
  }
  const starts = [...filesIn(project, ...LIGHT_GAME_AREAS, SOUND_AREA).map((f) => f.key), ...pureHelpers];
  for (const start of starts) {
    for (const key of reachableIn(project, start)) {
      if (key === MANOR_ASSETS) out.add(`${start} reaches ${MANOR_ASSETS}`);
    }
  }
  return [...out];
}
const reactPkg = (t: Target) => isPackage(t, "react") || isPackage(t, "react-dom");

function pureHelperViolations(project: Project, helpers: string[] = PURE_HELPERS): string[] {
  const out = new Set<string>();
  for (const key of helpers) {
    const file = project.byKey.get(key);
    if (file === undefined) {
      out.add(`${key} is missing`);
      continue;
    }
    for (const imp of file.imports) {
      if (reactPkg(imp.target) || threePkg(imp.target)) out.add(`${key} -> ${imp.spec}`);
    }
    for (const reached of reachableIn(project, key)) {
      if (reached === key) continue;
      const via = `${key} reaches ${reached}`;
      if (reached.endsWith(".tsx")) out.add(`${via} (.tsx)`);
      for (const imp of project.byKey.get(reached)?.imports ?? []) {
        if (threePkg(imp.target) || (reactPkg(imp.target) && !imp.typeOnly)) out.add(`${via} -> ${imp.spec}`);
      }
    }
  }
  return [...out];
}

/**
 * Navigation stays in GameClient (through onFinished): no file under
 * src/game/ imports next or next/*, except `import type`.
 */
function gameNextViolations(project: Project): string[] {
  return filesIn(project, "game").flatMap((f) =>
    f.imports.filter((i) => isPackage(i.target, "next") && !i.typeOnly).map((i) => `${f.key} -> ${i.spec}`),
  );
}

/** Sound is procedural and fonts come from the page, so src/game/ imports no audio or font file. */
const ASSET_FILE = /\.(mp3|wav|ogg|woff2?|ttf|otf)$/i;
function gameAssetViolations(project: Project): string[] {
  return filesIn(project, "game").flatMap((f) =>
    f.imports.filter((i) => ASSET_FILE.test(i.spec.replace(/\?.*$/, ""))).map((i) => `${f.key} -> ${i.spec} (${i.kind})`),
  );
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

  it("marks `import type` and `export type` as type-only, and nothing else", () => {
    const source = [
      `import type { A } from "a";`,
      `import type {`,
      `  B,`,
      `} from "b";`,
      `export type { C } from "c";`,
      `import { type D } from "d";`,
      `import E from "e";`,
      `import type from "f";`,
      `import "g";`,
      `const h = import("h");`,
    ].join("\n");
    const typeOnly = scanImports(source).filter((i) => i.typeOnly).map((i) => i.spec).sort();
    expect(typeOnly).toEqual(["a", "b", "c"]);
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

  it("scans every file in src/game/hud, src/game/state, src/game/logic and src/game/sound, and none is empty", () => {
    const onDisk = (area: string): string[] => {
      const walk = (dir: string): string[] =>
        readdirSync(dir).flatMap((name) => {
          const full = join(dir, name);
          return statSync(full).isDirectory() ? walk(full) : [toPosix(relative(SRC, full))];
        });
      return walk(join(SRC, area));
    };
    for (const area of [...LIGHT_GAME_AREAS, SOUND_AREA]) {
      const files = onDisk(area);
      expect(files.length, `${area} has no files`).toBeGreaterThan(0);
      for (const key of files) expect(BY_KEY.has(key), `${key} is not scanned`).toBe(true);
    }
  });

  it("keeps src/game/hud, src/game/state and src/game/logic free of Three.js, directly and transitively", () => {
    expect(lightGameViolations(PROJECT)).toEqual([]);
  });

  it("keeps src/game/sound/ pure Web Audio, and GameSound.ts type-only", () => {
    expect(soundViolations(PROJECT)).toEqual([]);
    // Not vacuous: GameSound.ts has its type import, and HUD-side GameRoot uses it.
    expect(BY_KEY.get(GAME_SOUND)?.imports.length).toBeGreaterThan(0);
    expect(IMPORTERS.get(GAME_SOUND)).toContain("game/GameRoot.tsx");
  });

  it("keeps the pure-data helpers free of React and Three.js", () => {
    expect(pureHelperViolations(PROJECT)).toEqual([]);
  });

  it("never imports next or next/* (navigation stays in GameClient)", () => {
    expect(gameNextViolations(PROJECT)).toEqual([]);
  });

  it("imports no audio or font file (sound is procedural, fonts come from the page)", () => {
    expect(gameAssetViolations(PROJECT)).toEqual([]);
  });

  it("loads models and textures only through effects/manorAssets.ts, never reached from HUD, state, logic, sound or pure helpers", () => {
    expect(assetLoaderViolations(PROJECT)).toEqual([]);
    // Not vacuous: manorAssets.ts uses the loaders, and the Scene reaches it.
    expect(LOADER_NAMES.test(BY_KEY.get(MANOR_ASSETS)?.source ?? "")).toBe(true);
    expect(reachable("game/Scene.tsx").has(MANOR_ASSETS)).toBe(true);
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
      `import type { GameSound } from "@/game/sound/GameSound";`,
      `import { SoundHost } from "./sound/soundHost";`,
      `const Scene = lazy(() => import("./Scene"));`,
    ].join("\n"),
    "game/sound/GameSound.ts": [
      `import type { LoopId } from "./SoundEngine";`,
      `export type { LoopId } from "@/game/sound/SoundEngine";`,
      `export const SILENT_SOUND = {};`,
    ].join("\n"),
    "game/sound/SoundEngine.ts": `import type { DroneId } from "@/game/rooms/costume";\nexport type LoopId = string;`,
    "game/sound/soundHost.ts": `import type { GameSound } from "./GameSound";\nimport { LoopId } from "./SoundEngine";`,
    "game/rooms/costume.ts": `import type { FC } from "react";\nexport type DroneId = string;`,
    "game/rooms/VampireRoom.tsx": `import { useFrame } from "@react-three/fiber";\nexport const vampireCostume = {};`,
    "game/camera/viewpoints.ts": `import type { DroneId } from "@/game/rooms/costume";\nimport { f } from "../logic/f";`,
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
  /** The pure-helper rule on the synthetic tree's one helper. */
  const syntheticPure: Rule = (project) => pureHelperViolations(project, ["game/camera/viewpoints.ts"]);
  const VIEWPOINTS = "game/camera/viewpoints.ts";
  /** The asset-loader rule with the synthetic tree's one pure helper. */
  const syntheticLoaders: Rule = (project) => assetLoaderViolations(project, [VIEWPOINTS]);
  const RULES: Record<string, Rule> = {
    gameDependencyViolations,
    threeOutsideGameViolations,
    lightGameViolations,
    gameClientViolations,
    soundViolations,
    pureHelperViolations: syntheticPure,
    gameNextViolations,
    gameAssetViolations,
    assetLoaderViolations: syntheticLoaders,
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
    // Three.js package spellings (2.5)
    { name: "src/lib/ imports three-stdlib", rule: threeOutsideGameViolations, files: { "lib/theme.ts": `import { OrbitControls } from "three-stdlib";\nexport const x = 1;` } },
    { name: "src/app/ imports another @react-three package", rule: threeOutsideGameViolations, files: { "app/game/page.tsx": `import { XR } from "@react-three/xr";` } },
    // Sound: pure Web Audio, GameSound.ts type-only
    { name: "sound imports three", rule: soundViolations, files: { "game/sound/SoundEngine.ts": `import { PositionalAudio } from "three";\nexport type LoopId = string;` } },
    { name: "sound reaches @react-three through a room costume", rule: soundViolations, files: { "game/sound/SoundEngine.ts": `import { vampireCostume } from "../rooms/VampireRoom";` } },
    { name: "sound lazy-loads postprocessing", rule: soundViolations, files: { "game/sound/soundHost.ts": `const pp = import("postprocessing");` } },
    { name: "GameSound.ts has a runtime import", rule: soundViolations, files: { [GAME_SOUND]: `import { LoopId } from "./SoundEngine";` } },
    { name: "GameSound.ts type-imports from outside src/game/sound/", rule: soundViolations, files: { [GAME_SOUND]: `import type { DroneId } from "@/game/rooms/costume";` } },
    { name: "GameSound.ts is missing", rule: soundViolations, files: { [GAME_SOUND]: null, "game/GameRoot.tsx": `export {};` } },
    // Pure-data helpers
    { name: "pure helper type-imports react", rule: syntheticPure, files: { [VIEWPOINTS]: `import type { FC } from "react";` } },
    { name: "pure helper type-imports three", rule: syntheticPure, files: { [VIEWPOINTS]: `import type { Vector3 } from "three";` } },
    { name: "pure helper imports a .tsx costume (the costumes.ts pattern)", rule: syntheticPure, files: { [VIEWPOINTS]: `import { vampireCostume } from "@/game/rooms/VampireRoom";` } },
    { name: "pure helper reaches a runtime react import", rule: syntheticPure, files: { "game/logic/f.ts": `import { useMemo } from "react";` } },
    { name: "pure helper reaches three through src/lib/", rule: syntheticPure, files: { "lib/types.ts": `import { Color } from "three";` } },
    { name: "pure helper is missing", rule: syntheticPure, files: { [VIEWPOINTS]: null } },
    // next/*
    { name: "game imports next/navigation", rule: gameNextViolations, files: { "game/hud/Hud.tsx": `import { useRouter } from "next/navigation";` } },
    { name: "game lazy-loads next/dynamic", rule: gameNextViolations, files: { "game/GameRoot.tsx": `const d = import("next/dynamic");` } },
    { name: "game imports next itself", rule: gameNextViolations, files: { "game/Scene.tsx": `import { NextConfig } from "next";` } },
    // Audio and font files
    { name: "game imports an .mp3", rule: gameAssetViolations, files: { "game/sound/SoundEngine.ts": `import creak from "@/assets/sounds/creak.mp3";` } },
    { name: "game imports a .woff2 with a query", rule: gameAssetViolations, files: { "game/Scene.tsx": `import font from "../assets/fonts/hand.woff2?url";` } },
    { name: "game has a side-effect import of a .ttf", rule: gameAssetViolations, files: { "game/hud/Hud.tsx": `import "./hand.TTF";` } },
    { name: "game references a .wav by new URL()", rule: gameAssetViolations, files: { "game/sound/soundHost.ts": `const u = new URL("./sip.wav", import.meta.url);` } },
    // Asset loaders only in effects/manorAssets.ts
    { name: "a room uses useGLTF directly", rule: syntheticLoaders, files: { "game/rooms/VampireRoom.tsx": `import { useGLTF } from "@react-three/drei";\nexport const vampireCostume = {};` } },
    { name: "the Scene makes its own TextureLoader", rule: syntheticLoaders, files: { "game/Scene.tsx": `import { TextureLoader } from "three";` } },
    { name: "the HUD reaches manorAssets.ts", rule: syntheticLoaders, files: { "game/hud/Hud.tsx": `import { modelUrl } from "@/game/effects/manorAssets";`, [MANOR_ASSETS]: `export const modelUrl = 1;` } },
    { name: "sound reaches manorAssets.ts", rule: syntheticLoaders, files: { "game/sound/soundHost.ts": `import { x } from "../effects/manorAssets";`, [MANOR_ASSETS]: `export const x = 1;` } },
    { name: "a pure helper reaches manorAssets.ts through logic", rule: syntheticLoaders, files: { "game/logic/f.ts": `import { x } from "@/game/effects/manorAssets";`, [MANOR_ASSETS]: `export const x = 1;` } },
  ];

  it.each(BROKEN)("$name", ({ rule, files }) => {
    expect(rule(synthetic(files))).not.toEqual([]);
  });

  it("allows `import type` from next/* under src/game/", () => {
    const project = synthetic({ "game/GameRoot.tsx": `import type { Metadata } from "next";\nimport type { Route } from "next/types";` });
    expect(gameNextViolations(project)).toEqual([]);
  });
});

describe("route segment config", () => {
  it("no file under src/ exports `runtime`", () => {
    expect(FILES.filter((f) => exportsRuntime(f.source)).map((f) => f.key)).toEqual([]);
  });
});
