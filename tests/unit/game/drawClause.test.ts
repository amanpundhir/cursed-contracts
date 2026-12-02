// Canvas clause drawing with a fake 2D context (Requirements 15.2, 15.3, 15.6, 26.2).
// Node environment: no canvas package, the fake records fillText calls.

import { describe, it, expect } from "vitest";
import {
  drawClause,
  EMOJI_FONT_STACK,
  fontStackFromVar,
  glowFor,
  inkColour,
  NOTICE_PAPER_DARK,
  PARCHMENT_DARK,
  sealGlowBlur,
  WALL_INK,
  WALL_NOTE_INK,
  resolveBodyFontStack,
  SYSTEM_FONT_STACK,
  WINK_MARKER,
  type ClauseContext,
  type DrawClauseOptions,
} from "@/game/text/drawClause";
import { contrastRatio } from "@/lib/theme";
import { MONSTER_TYPES, type Severity } from "@/lib/types";

interface FillCall {
  text: string;
  x: number;
  y: number;
  font: string;
  fillStyle: unknown;
  shadowBlur: number;
  shadowColor: string;
}

/** Records fillText calls with the state at the time; measureText ≈ 0.5 em per character. */
function fakeContext(): { ctx: ClauseContext; calls: FillCall[] } {
  const calls: FillCall[] = [];
  const gradient = { addColorStop: () => undefined } as unknown as CanvasGradient;
  const state = {
    font: "10px sans-serif",
    fillStyle: "#000" as string | CanvasGradient | CanvasPattern,
    strokeStyle: "#000" as string | CanvasGradient | CanvasPattern,
    lineWidth: 1,
    shadowBlur: 0,
    shadowColor: "rgba(0, 0, 0, 0)",
    textAlign: "start" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
  };
  const fontPx = () => Number(/(\d+)px/.exec(state.font)?.[1] ?? 10);
  const ctx: ClauseContext = Object.assign(state, {
    save: () => undefined,
    restore: () => undefined,
    clearRect: () => undefined,
    fillRect: () => undefined,
    strokeRect: () => undefined,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    closePath: () => undefined,
    arc: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    clip: () => undefined,
    measureText: (t: string) => ({ width: Array.from(t).length * fontPx() * 0.5 }) as TextMetrics,
    fillText: (text: string, x: number, y: number) => {
      calls.push({
        text,
        x,
        y,
        font: state.font,
        fillStyle: state.fillStyle,
        shadowBlur: state.shadowBlur,
        shadowColor: state.shadowColor,
      });
    },
  });
  return { ctx, calls };
}

const base: DrawClauseOptions = {
  width: 800,
  height: 400,
  text: "The Tenant shall pay a late fee of $50 per day, compounding daily, with no cap.",
  monsterType: "Vampire",
  severity: "Curse",
  style: "wall",
  isEasterEgg: false,
  fontFamily: "'Atkinson Hyperlegible Next', system-ui, sans-serif",
};

function draw(opts: Partial<DrawClauseOptions> = {}) {
  const { ctx, calls } = fakeContext();
  const result = drawClause(ctx, { ...base, ...opts });
  return { result, calls };
}

describe("drawClause", () => {
  it("draws the layout lines top to bottom and the words in order", () => {
    const { result, calls } = draw();
    expect(result.lines.length).toBeGreaterThan(1);
    expect(calls.map((c) => c.text)).toEqual(result.lines);
    const ys = calls.map((c) => c.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(result.lines.join(" ")).toBe(base.text);
  });

  it("writes wall notices in plain sepia ink, with no glow, in the given font", () => {
    const { calls } = draw({ monsterType: "Zombie" });
    for (const c of calls) {
      expect(c.fillStyle).toBe(WALL_INK);
      expect(c.shadowBlur).toBe(0);
      expect(c.font).toContain("Atkinson Hyperlegible Next");
    }
    expect(inkColour("Vampire", "wall")).toBe(WALL_INK);
  });

  it("parchment text glows more for worse severities", () => {
    const blur = (severity: Severity) => draw({ severity, style: "parchment" }).calls[0].shadowBlur;
    expect(blur("Haunting")).toBeGreaterThan(0);
    expect(blur("Haunting")).toBeLessThan(blur("Curse"));
    expect(blur("Curse")).toBeLessThan(blur("Killer"));
  });

  it("a wall notice's wax seal glows more for worse severities (its Severity_Glow)", () => {
    expect(sealGlowBlur("Haunting", 600)).toBeGreaterThan(0);
    expect(sealGlowBlur("Haunting", 600)).toBeLessThan(sealGlowBlur("Curse", 600));
    expect(sealGlowBlur("Curse", 600)).toBeLessThan(sealGlowBlur("Killer", 600));
  });

  it("notice ink keeps 4.5:1 contrast on the darkest notice paper, and so does the note", () => {
    expect(contrastRatio(WALL_INK, NOTICE_PAPER_DARK)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(WALL_NOTE_INK, NOTICE_PAPER_DARK)).toBeGreaterThanOrEqual(4.5);
  });

  it("draws the 😉 wink after the last line with the emoji font, only for easter eggs", () => {
    const egg = draw({ monsterType: "easter-egg", isEasterEgg: true, text: "You give us your firstborn child." });
    const last = egg.calls[egg.calls.length - 1];
    expect(last.text).toBe(WINK_MARKER);
    expect(last.font).toContain(EMOJI_FONT_STACK);
    const lastLine = egg.calls[egg.calls.length - 2];
    expect(last.y).toBe(lastLine.y);
    expect(last.x).toBeGreaterThan(lastLine.x);

    expect(draw().calls.some((c) => c.text === WINK_MARKER)).toBe(false);
  });

  it("cuts wall quotes over 240 characters with …, but not parchment quotes", () => {
    const long = "word ".repeat(70).trim(); // 349 characters
    const wall = draw({ text: long, width: 2048, height: 1024 });
    expect(wall.result.truncated).toBe(true);
    expect(wall.result.lines.join(" ").endsWith("…")).toBe(true);
    const parchment = draw({ text: long, style: "parchment", width: 2048, height: 1024 });
    expect(parchment.result.truncated).toBe(false);
    expect(parchment.result.lines.join(" ")).toBe(long);
  });

  it("draws the overflow note last, below the clause", () => {
    const { calls } = draw({ note: "+2 more in Read the walls" });
    const note = calls[calls.length - 1];
    expect(note.text).toBe("+2 more in Read the walls");
    expect(note.y).toBeGreaterThan(calls[calls.length - 2].y);
    expect(note.shadowBlur).toBe(0);
  });

  it("parchment ink keeps 4.5:1 contrast on the darkest paper colour", () => {
    for (const type of MONSTER_TYPES) {
      expect(contrastRatio(inkColour(type, "parchment"), PARCHMENT_DARK)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("glow colour is the dark-theme monster colour", () => {
    const { r, g, b } = { r: 0xe5, g: 0x38, b: 0x3b };
    expect(glowFor("Vampire", "Killer", 32).colour).toMatch(new RegExp(`^rgba\\(${r}, ${g}, ${b}, `));
  });
});

describe("font resolution", () => {
  it("puts the next/font family first, then the system stack", () => {
    const read = (name: string) =>
      name === "--font-body" ? " 'Atkinson Hyperlegible Next', 'Atkinson Hyperlegible Next Fallback'" : "";
    expect(resolveBodyFontStack(read)).toBe(
      `'Atkinson Hyperlegible Next', 'Atkinson Hyperlegible Next Fallback', ${SYSTEM_FONT_STACK}`,
    );
  });

  it("falls back to the system stack when the variable is missing or odd", () => {
    expect(resolveBodyFontStack(() => "")).toBe(SYSTEM_FONT_STACK);
    expect(fontStackFromVar("var(--x)", SYSTEM_FONT_STACK)).toBe(SYSTEM_FONT_STACK);
    expect(fontStackFromVar("a; b{}", SYSTEM_FONT_STACK)).toBe(SYSTEM_FONT_STACK);
  });

  it("returns the system stack outside a browser", () => {
    expect(resolveBodyFontStack()).toBe(SYSTEM_FONT_STACK);
  });
});
