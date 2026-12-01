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

/** The text colour of a clause in a given style. */
export function inkColour(monsterType: MonsterType, style: ClauseStyle): string {
  // Wall text glows in the dark theme colour. On light parchment the dark-theme
  // colours (bone white, moon silver) would vanish, so ink uses the
  // reading-mode colours, which are made for light backgrounds.
  return style === "wall" ? DARK_THEME.monsters[monsterType] : READING_THEME.monsters[monsterType];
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

function paintBackground(ctx: ClauseContext, w: number, h: number, style: ClauseStyle): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const outer = Math.hypot(cx, cy);
  if (style === "wall") {
    // A soft dark smudge so the glow reads over any wall colour; fades to clear.
    const smudge = ctx.createRadialGradient(cx, cy, 0, cx, cy, outer);
    smudge.addColorStop(0, rgba(DARK_THEME.page, 0.55));
    smudge.addColorStop(0.7, rgba(DARK_THEME.page, 0.35));
    smudge.addColorStop(1, rgba(DARK_THEME.page, 0));
    ctx.fillStyle = smudge;
    ctx.fillRect(0, 0, w, h);
    return;
  }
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
 * Paints the clause: background, word-wrapped lines in the monster colour with
 * a glow that grows with severity, the 😉 Wink_Marker after the last line for
 * easter eggs, and the optional note at the bottom. Wall text is cut at 240
 * characters with "…" (Requirement 15.3); parchment text is not, but either
 * style ends with "…" if it still does not fit at the smallest font size.
 */
export function drawClause(ctx: ClauseContext, opts: DrawClauseOptions): DrawClauseResult {
  const w = Math.max(1, opts.width);
  const h = Math.max(1, opts.height);
  const emojiFamily = opts.emojiFontFamily ?? EMOJI_FONT_STACK;

  ctx.save();
  paintBackground(ctx, w, h, opts.style);

  const pad = Math.round(Math.min(w, h) * PADDING_RATIO);
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const maxFont = Math.max(MIN_FONT_PX, Math.round(h * MAX_FONT_RATIO));
  const minFont = Math.min(maxFont, Math.max(MIN_FONT_PX, Math.round(h * MIN_FONT_RATIO)));

  const note = opts.note?.trim() ?? "";
  const noteSize = Math.max(MIN_FONT_PX, Math.round(maxFont * NOTE_FONT_RATIO));
  const noteBlock = note === "" ? 0 : noteSize * LINE_HEIGHT * 1.4;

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

  const glow = glowFor(opts.monsterType, opts.severity, size);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = fontSpec(size, opts.fontFamily);
  ctx.fillStyle = inkColour(opts.monsterType, opts.style);
  ctx.shadowColor = glow.colour;
  ctx.shadowBlur = glow.blur;

  let lastRight = pad;
  fit.lines.forEach((line, i) => {
    // Wall text wobbles a little, like a hand scrawl. Fixed per line, no randomness.
    const jitter = opts.style === "wall" ? (((i * 7) % 3) - 1) * size * 0.08 : 0;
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
    ctx.fillStyle = opts.style === "wall" ? DARK_THEME.muted : READING_THEME.muted;
    ctx.shadowBlur = 0;
    ctx.fillText(note, pad, h - pad - noteSize * LINE_HEIGHT, innerW);
  }

  ctx.restore();
  return fit;
}
