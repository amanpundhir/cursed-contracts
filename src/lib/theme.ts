// Theme colour tokens and colour maths (design §7).
// Pure TypeScript with no DOM access, so it can be unit-tested and used on
// the server. globals.css mirrors these values as CSS variables; keep the
// two in sync. Imports only from @/lib/types.

import type { MonsterType, Severity } from "@/lib/types";

/** A colour written as "#RRGGBB". */
export type HexColour = `#${string}`;

export interface ThemeTokens {
  /** Page background. */
  page: HexColour;
  /** Surface (cards, panels). */
  surface: HexColour;
  /** Body text. */
  text: HexColour;
  /** Muted (secondary) text. */
  muted: HexColour;
  /** Keyboard focus outline. */
  focus: HexColour;
  /** Monster colour per type (including the easter egg). */
  monsters: Readonly<Record<MonsterType, HexColour>>;
  /** Sunrise (clean contract) warm gold. */
  sunrise: HexColour;
}

/** Default haunted dark theme. */
export const DARK_THEME: ThemeTokens = {
  page: "#0E0B14",
  surface: "#1A1522",
  text: "#ECE6D9",
  muted: "#B9B0C4",
  focus: "#FFD166",
  monsters: {
    Vampire: "#E5383B",
    Zombie: "#8BC34A",
    Phantom: "#4CC9F0",
    Mummy: "#E8DCC4",
    Werewolf: "#C0C8D8",
    "easter-egg": "#D291FF",
  },
  sunrise: "#F4B942",
};

/** Reading_Mode: light parchment, high contrast, no glow. */
export const READING_THEME: ThemeTokens = {
  page: "#F6F0E1",
  surface: "#FFFFFF",
  text: "#1B1620",
  muted: "#3D3545",
  focus: "#7A4B00",
  monsters: {
    Vampire: "#A4161A",
    Zombie: "#3F6212",
    Phantom: "#0B5F86",
    Mummy: "#6B5B3E",
    Werewolf: "#4A5568",
    "easter-egg": "#7B2CBF",
  },
  sunrise: "#8A5A00",
};

/** Background tint alpha of a highlight, by severity (dark theme). */
export const SEVERITY_TINT_ALPHA: Readonly<Record<Severity, number>> = {
  Haunting: 0.14,
  Curse: 0.24,
  Killer: 0.34,
};

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Parses "#RRGGBB" (or "#RGB") into 0..255 channels. Throws on bad input. */
export function parseHex(colour: string): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour);
  if (!m) throw new Error(`Not a hex colour: ${colour}`);
  let hex = m[1];
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function toHex({ r, g, b }: Rgb): HexColour {
  const part = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0").toUpperCase();
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** WCAG 2.x relative luminance (0 = black, 1 = white). */
export function relativeLuminance(colour: string): number {
  const { r, g, b } = parseHex(colour);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two opaque colours, from 1 to 21. */
export function contrastRatio(fg: string, bg: string): number {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The opaque colour you see when `colour` is drawn at `alpha` (0..1) over
 * `bg`. Blends in sRGB channel space, as browsers do for rgba() over a
 * solid background.
 */
export function blend(colour: string, bg: string, alpha: number): HexColour {
  const a = Math.min(1, Math.max(0, alpha));
  const f = parseHex(colour);
  const b = parseHex(bg);
  return toHex({
    r: f.r * a + b.r * (1 - a),
    g: f.g * a + b.g * (1 - a),
    b: f.b * a + b.b * (1 - a),
  });
}
