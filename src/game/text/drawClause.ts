// Paints one clause onto a Canvas 2D context (Requirements 15.2, 15.3, 15.6,
// 26.2, 26.4). ClausePlane wraps the canvas in a THREE.CanvasTexture.
//
// No Three.js and no React here: the context is passed in, so tests can use a
// fake context that records calls. The only DOM access is readCssVariable(),
// used by resolveBodyFontStack() when no reader is passed in.
//
// Fonts: only the fonts the page already loads through next/font (Atkinson
// Hyperlegible Next, read from the `--font-body` CSS variable), then a system
// fallback stack. The 😉 Wink_Marker is drawn with the local system emoji font.
// No @font-face is declared here, so the canvas never downloads a font.

import { MONSTERS } from "@/lib/monsters";
import { DARK_THEME, READING_THEME, parseHex } from "@/lib/theme";
import type { MonsterType, Severity } from "@/lib/types";
import { layoutClauseLines, WALL_QUOTE_MAX_CHARS } from "@/game/logic/layoutClause";
import { severityGlow } from "@/game/logic/severityGlow";

/** "wall": scrawled on a dark wall. "parchment": the boss clause on aged paper. */
export type ClauseStyle = "wall" | "parchment";

/** The 😉 symbol shown next to an Easter_Egg_Finding (Requirement 15.6). */
export const WINK_MARKER = MONSTERS["easter-egg"].icon;

/** CSS variable that next/font sets on <html> for the body font (src/app/layout.tsx). */
export const BODY_FONT_VAR = "--font-body";

/** Used after the page font, or alone when the CSS variable is missing. */
export const SYSTEM_FONT_STACK =
  'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

/** Local colour-emoji fonts shipped with Windows, macOS, Linux and Firefox. */
export const EMOJI_FONT_STACK =
  '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

/** The parts of CanvasRenderingContext2D that drawClause uses. */
export type ClauseContext = Pick<
  CanvasRenderingContext2D,
  | "font"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "shadowBlur"
  | "shadowColor"
  | "textAlign"
  | "textBaseline"
  | "save"
  | "restore"
  | "clearRect"
  | "fillRect"
  | "strokeRect"
  | "fillText"
  | "measureText"
  | "createLinearGradient"
  | "createRadialGradient"
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "closePath"
  | "arc"
  | "fill"
  | "stroke"
  | "clip"
>;

export interface DrawClauseOptions {
  /** Canvas size in pixels. */
  width: number;
  height: number;
  /** The Finding's `quote`, drawn word for word (whitespace collapsed). May be empty. */
  text: string;
  monsterType: MonsterType;
  severity: Severity;
  style: ClauseStyle;
  /** Draws the 😉 Wink_Marker after the clause text. */
  isEasterEgg: boolean;
  /** Optional small line at the bottom, e.g. "+2 more in Read the walls". */
  note?: string;
  /** CSS font-family list for the clause text (see resolveBodyFontStack). */
  fontFamily: string;
  /** CSS font-family list for the Wink_Marker. Default EMOJI_FONT_STACK. */
  emojiFontFamily?: string;
}

export interface DrawClauseResult {
  /** The lines drawn, top to bottom. */
  lines: string[];
  /** True if the text was cut and ends with "…". */
  truncated: boolean;
  /** Font size used for the clause lines, in pixels. */
  fontSize: number;
}

const LINE_HEIGHT = 1.3;
const PADDING_RATIO = 0.08;
const NOTICE_PADDING_RATIO = 0.13;
const MAX_FONT_RATIO = 0.16;
const MIN_FONT_RATIO = 0.055;
const MIN_FONT_PX = 12;
/** Note font size as a share of the largest clause font size. */
const NOTE_FONT_RATIO = 0.45;
/** Shadow blur in pixels per pixel of font size per unit of severityGlow. */
const GLOW_BLUR_PER_FONT_PX = 0.35;
/** Typical English text, used to estimate the average character width. */
const WIDTH_SAMPLE = "The tenant shall pay all fees within thirty days of notice.";

/** Aged-paper colours. The darkest stop keeps every ink colour at 4.5:1 or more. */
export const PARCHMENT_LIGHT = "#F3E9D2";
export const PARCHMENT_DARK = "#E6D6B2";
const PARCHMENT_BURN = "rgba(92, 62, 24, 0.38)";
const PARCHMENT_EDGE = "rgba(92, 62, 24, 0.55)";

/**
 * Parchment inks: the reading-mode monster colours (made for light paper),
 * except two that drop under 4.5:1 once ACES tone mapping darkens the paper
 * less than the ink (see effects/toneMapping.ts): they are a shade darker.
 */
const PARCHMENT_INKS: Readonly<Record<MonsterType, string>> = {
  ...READING_THEME.monsters,
  Phantom: "#09506F",
  Mummy: "#574730",
};

/** Weathered notice paper pinned to the hallway and room walls (darker and more stained than the boss parchment). */
export const NOTICE_PAPER_LIGHT = "#DCCDA8";
export const NOTICE_PAPER_DARK = "#BBA77C";
/** Iron-gall sepia: every wall notice is written in it, so it reads at 4.5:1 or more on the darkest paper. */
export const WALL_INK = "#2A1D10";
/** The small overflow note on a wall notice. */
export const WALL_NOTE_INK = "#3B2D1C";

/** The text colour of a clause in a given style. */
export function inkColour(monsterType: MonsterType, style: ClauseStyle): string {
  // Wall notices are all written in the same dark sepia; the monster colour
  // shows in their wax seal. On the light boss parchment the dark-theme
  // colours (bone white, moon silver) would vanish, so ink uses the darker
  // reading-mode colours.
  return style === "wall" ? WALL_INK : PARCHMENT_INKS[monsterType];
}

/** Radius of a wall notice's wax seal, as a share of the canvas height. */
const SEAL_RADIUS_RATIO = 0.07;

/**
 * The wax seal's glow (shadow blur in pixels) for a severity, on a canvas
 * `height` pixels tall: the wall notice's Severity_Glow. Grows with severity.
 */
export function sealGlowBlur(severity: Severity, height: number): number {
  return height * SEAL_RADIUS_RATIO * 0.9 * severityGlow(severity);
}

/** A small deterministic hash of the text, so each notice tears and stains the same way every visit. */
function textSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A weathered notice: torn edges (fully transparent outside, so the mesh's
 * alphaTest cuts them out), aged paper, damp stains, foxing, a fold, two
 * nails at the top and a wax seal in the monster colour at the bottom right.
 */
function paintNotice(ctx: ClauseContext, w: number, h: number, opts: DrawClauseOptions): void {
  const rand = seededRandom(textSeed(opts.text) ^ (w * 31 + h));
  const margin = Math.min(w, h) * 0.035;
  const tear = Math.min(w, h) * 0.018;

  // Torn outline: jittered points along each edge.
  const steps = 26;
  const outline: [number, number][] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      outline.push([x0 + (x1 - x0) * t + (rand() - 0.5) * tear, y0 + (y1 - y0) * t + (rand() - 0.5) * tear]);
    }
  };
  edge(margin, margin, w - margin, margin);
  edge(w - margin, margin, w - margin, h - margin);
  edge(w - margin, h - margin, margin, h - margin);
  edge(margin, h - margin, margin, margin);
  const tracePaper = () => {
    ctx.beginPath();
    outline.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  };

  ctx.save();
  tracePaper();
  const paper = ctx.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, NOTICE_PAPER_LIGHT);
  paper.addColorStop(1, NOTICE_PAPER_DARK);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.clip();

  // Damp stains and foxing, mostly towards the edges.
  for (let i = 0; i < 7; i++) {
    const x = rand() < 0.5 ? rand() * w * 0.3 : w - rand() * w * 0.3;
    const y = rand() * h;
    const r = Math.min(w, h) * (0.12 + rand() * 0.25);
    const stain = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    stain.addColorStop(0, "rgba(110, 78, 38, 0.16)");
    stain.addColorStop(0.85, "rgba(96, 64, 28, 0.22)");
    stain.addColorStop(1, "rgba(96, 64, 28, 0)");
    ctx.fillStyle = stain;
    ctx.fillRect(0, 0, w, h);
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(120, 80, 40, ${0.08 + rand() * 0.14})`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, 1 + rand() * Math.min(w, h) * 0.006, 0, Math.PI * 2);
    ctx.fill();
  }
  // Aged, darker rim.
  const cx = w / 2;
  const cy = h / 2;
  const rim = ctx.createRadialGradient(cx, cy, Math.min(cx, cy) * 0.7, cx, cy, Math.hypot(cx, cy));
  rim.addColorStop(0, "rgba(70, 46, 18, 0)");
  rim.addColorStop(1, "rgba(70, 46, 18, 0.45)");
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, w, h);
  // A horizontal fold a third of the way down: a dark crease with a light lip.
  const foldY = h * (0.3 + rand() * 0.08);
  ctx.lineWidth = Math.max(1, h * 0.003);
  ctx.strokeStyle = "rgba(60, 40, 16, 0.22)";
  ctx.beginPath();
  ctx.moveTo(margin, foldY);
  ctx.lineTo(w - margin, foldY + (rand() - 0.5) * h * 0.01);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 246, 220, 0.25)";
  ctx.beginPath();
  ctx.moveTo(margin, foldY + ctx.lineWidth * 1.5);
  ctx.lineTo(w - margin, foldY + ctx.lineWidth * 1.5);
  ctx.stroke();
  ctx.restore();

  // Two nails through the top corners.
  const nailR = Math.max(3, h * 0.016);
  for (const x of [margin * 2.4, w - margin * 2.4]) {
    const y = margin * 2.4;
    ctx.fillStyle = "rgba(20, 14, 8, 0.35)";
    ctx.beginPath();
    ctx.arc(x + nailR * 0.4, y + nailR * 0.5, nailR * 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2b2622";
    ctx.beginPath();
    ctx.arc(x, y, nailR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(220, 210, 190, 0.45)";
    ctx.beginPath();
    ctx.arc(x - nailR * 0.3, y - nailR * 0.3, nailR * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wax seal in the monster colour; its glow grows with severity.
  const sealR = h * SEAL_RADIUS_RATIO;
  const sx = w - margin - sealR * 1.6;
  const sy = h - margin - sealR * 1.6;
  const colour = DARK_THEME.monsters[opts.monsterType];
  ctx.save();
  ctx.shadowColor = rgba(colour, 0.6);
  ctx.shadowBlur = sealGlowBlur(opts.severity, h);
  const wax = ctx.createRadialGradient(sx - sealR * 0.3, sy - sealR * 0.3, sealR * 0.1, sx, sy, sealR);
  wax.addColorStop(0, rgba(colour, 0.95));
  wax.addColorStop(1, rgba(READING_THEME.monsters[opts.monsterType], 0.95));
  ctx.fillStyle = wax;
  ctx.beginPath();
  ctx.arc(sx, sy, sealR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(20, 10, 4, 0.35)";
  ctx.lineWidth = Math.max(1, sealR * 0.12);
  ctx.beginPath();
  ctx.arc(sx, sy, sealR * 0.62, 0, Math.PI * 2);
  ctx.stroke();
}

/** Shadow (glow) settings for a severity at a font size. Grows with severityGlow. */
export function glowFor(
  monsterType: MonsterType,
  severity: Severity,
  fontSize: number,
): { blur: number; colour: string } {
  const glow = severityGlow(severity);
  const alpha = Math.min(1, 0.35 + 0.4 * glow);
  return {
    blur: fontSize * GLOW_BLUR_PER_FONT_PX * glow,
    colour: rgba(DARK_THEME.monsters[monsterType], alpha),
  };
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function fontSpec(size: number, family: string): string {
  return `400 ${size}px ${family}`;
}

/**
 * Builds a canvas font-family list from a CSS variable value such as
 * `'Atkinson Hyperlegible Next', 'Atkinson Hyperlegible Next Fallback'`.
 * An empty or odd-looking value gives the fallback alone.
 */
export function fontStackFromVar(value: string | null | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  if (v === "" || /[;{}()]/.test(v)) return fallback;
  return `${v}, ${fallback}`;
}

/** Reads a CSS custom property from <html>, then <body>. "" outside a browser. */
export function readCssVariable(name: string): string {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return "";
  const fromRoot = getComputedStyle(document.documentElement).getPropertyValue(name);
  if (fromRoot.trim() !== "") return fromRoot;
  return document.body ? getComputedStyle(document.body).getPropertyValue(name) : "";
}

/** The body font family the page already loads, plus the system fallback stack. */
export function resolveBodyFontStack(read: (name: string) => string = readCssVariable): string {
  return fontStackFromVar(read(BODY_FONT_VAR), SYSTEM_FONT_STACK);
}

function paintBackground(ctx: ClauseContext, w: number, h: number, opts: DrawClauseOptions): void {
  ctx.clearRect(0, 0, w, h);
  if (opts.style === "wall") {
    paintNotice(ctx, w, h, opts);
    return;
  }
  const cx = w / 2;
  const cy = h / 2;
  const outer = Math.hypot(cx, cy);
  const paper = ctx.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, PARCHMENT_LIGHT);
  paper.addColorStop(1, PARCHMENT_DARK);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  // Burnt edges: clear in the middle (where the text sits), brown at the rim.
  const burn = ctx.createRadialGradient(cx, cy, Math.min(cx, cy) * 0.75, cx, cy, outer);
  burn.addColorStop(0, "rgba(92, 62, 24, 0)");
  burn.addColorStop(1, PARCHMENT_BURN);
  ctx.fillStyle = burn;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = PARCHMENT_EDGE;
  ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.012);
  const inset = ctx.lineWidth * 1.5;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
}

interface Fit {
  lines: string[];
  truncated: boolean;
  fontSize: number;
}

/** Largest font size (in 2 px steps) at which the whole text fits; else the smallest. */
function fitText(
  ctx: ClauseContext,
  text: string,
  maxChars: number,
  family: string,
  boxWidth: number,
  boxHeight: number,
  maxFont: number,
  minFont: number,
): Fit {
  let last: Fit = { lines: [], truncated: false, fontSize: minFont };
  for (let size = maxFont; size >= minFont; size -= 2) {
    ctx.font = fontSpec(size, family);
    const charWidth = Math.max(1, ctx.measureText(WIDTH_SAMPLE).width / Array.from(WIDTH_SAMPLE).length);
    const maxCharsPerLine = Math.max(4, Math.floor(boxWidth / charWidth));
    const maxLines = Math.max(1, Math.floor(boxHeight / (size * LINE_HEIGHT)));
    const open = layoutClauseLines(text, { maxChars, maxCharsPerLine, maxLines: Number.MAX_SAFE_INTEGER });
    if (open.lines.length <= maxLines) return { ...open, fontSize: size };
    last = { ...layoutClauseLines(text, { maxChars, maxCharsPerLine, maxLines }), fontSize: size };
  }
  return last;
}

/**
 * Paints the clause: the background (boss parchment, or a weathered wall
 * notice with a wax seal whose glow grows with severity), word-wrapped lines
 * (parchment: monster-colour ink with a severity glow; notice: sepia ink),
 * the 😉 Wink_Marker after the last line for easter eggs, and the optional
 * note at the bottom. Wall text is cut at 240
 * characters with "…" (Requirement 15.3); parchment text is not, but either
 * style ends with "…" if it still does not fit at the smallest font size.
 */
export function drawClause(ctx: ClauseContext, opts: DrawClauseOptions): DrawClauseResult {
  const w = Math.max(1, opts.width);
  const h = Math.max(1, opts.height);
  const emojiFamily = opts.emojiFontFamily ?? EMOJI_FONT_STACK;

  ctx.save();
  paintBackground(ctx, w, h, opts);

  const wall = opts.style === "wall";
  // Notices keep their text clear of the torn edge, the nails and the seal.
  const pad = Math.round(Math.min(w, h) * (wall ? NOTICE_PADDING_RATIO : PADDING_RATIO));
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const maxFont = Math.max(MIN_FONT_PX, Math.round(h * MAX_FONT_RATIO));
  const minFont = Math.min(maxFont, Math.max(MIN_FONT_PX, Math.round(h * MIN_FONT_RATIO)));

  const note = opts.note?.trim() ?? "";
  const noteSize = Math.max(MIN_FONT_PX, Math.round(maxFont * NOTE_FONT_RATIO));
  const sealBlock = wall ? h * SEAL_RADIUS_RATIO * 1.6 : 0;
  const noteBlock = Math.max(note === "" ? 0 : noteSize * LINE_HEIGHT * 1.4, sealBlock);

  // Room for the wink on every line, so it always fits after the last one.
  const winkSpace = opts.isEasterEgg ? maxFont * 1.4 : 0;
  const textW = Math.max(1, innerW - winkSpace);
  const textH = Math.max(1, innerH - noteBlock);
  const maxChars = opts.style === "wall" ? WALL_QUOTE_MAX_CHARS : Number.MAX_SAFE_INTEGER;

  const fit = fitText(ctx, opts.text, maxChars, opts.fontFamily, textW, textH, maxFont, minFont);
  const size = fit.fontSize;
  const lineH = size * LINE_HEIGHT;
  const rows = Math.max(fit.lines.length, opts.isEasterEgg ? 1 : 0);
  const top = pad + Math.max(0, (textH - rows * lineH) / 2);

  // Parchment text glows in the monster colour; notice ink is plain sepia (the seal carries the glow).
  const glow = wall ? { blur: 0, colour: "rgba(0, 0, 0, 0)" } : glowFor(opts.monsterType, opts.severity, size);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = fontSpec(size, opts.fontFamily);
  ctx.fillStyle = inkColour(opts.monsterType, opts.style);
  ctx.shadowColor = glow.colour;
  ctx.shadowBlur = glow.blur;

  let lastRight = pad;
  fit.lines.forEach((line, i) => {
    // Notice text wobbles a little, like a hand-inked bill. Fixed per line, no randomness.
    const jitter = wall ? (((i * 7) % 3) - 1) * size * 0.06 : 0;
    const x = pad + Math.max(0, jitter);
    ctx.fillText(line, x, top + i * lineH, textW);
    lastRight = x + Math.min(ctx.measureText(line).width, textW);
  });

  if (opts.isEasterEgg) {
    const row = Math.max(0, fit.lines.length - 1);
    const x = fit.lines.length === 0 ? pad : lastRight + size * 0.3;
    ctx.font = fontSpec(size, emojiFamily);
    ctx.fillText(WINK_MARKER, x, top + row * lineH);
  }

  if (note !== "") {
    ctx.font = fontSpec(noteSize, opts.fontFamily);
    ctx.fillStyle = wall ? WALL_NOTE_INK : READING_THEME.muted;
    ctx.shadowBlur = 0;
    ctx.fillText(note, pad, h - pad - noteSize * LINE_HEIGHT, innerW);
  }

  ctx.restore();
  return fit;
}
