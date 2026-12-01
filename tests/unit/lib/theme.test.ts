// Contrast tests for the theme tokens (design §7; Requirements 9.4, 17.3, 30.7).
// Also checks that globals.css uses the same hex values as theme.ts, so the
// contrast numbers tested here match what users actually see.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DARK_THEME,
  READING_THEME,
  SEVERITY_TINT_ALPHA,
  blend,
  contrastRatio,
  type ThemeTokens,
} from "@/lib/theme";

const monsterEntries = (t: ThemeTokens) => Object.entries(t.monsters);

describe("contrastRatio", () => {
  it("is 21 for black on white", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  });

  it("is 1 for a colour on itself", () => {
    expect(contrastRatio("#4CC9F0", "#4CC9F0")).toBeCloseTo(1, 10);
  });

  it("is symmetric", () => {
    expect(contrastRatio("#E5383B", "#0E0B14")).toBeCloseTo(
      contrastRatio("#0E0B14", "#E5383B"),
      10,
    );
  });
});

describe("blend", () => {
  it("returns the background at alpha 0", () => {
    expect(blend("#E5383B", "#0E0B14", 0)).toBe("#0E0B14");
  });

  it("returns the colour at alpha 1", () => {
    expect(blend("#E5383B", "#0E0B14", 1)).toBe("#E5383B");
  });
});

describe("dark theme contrast (≥ 4.5:1)", () => {
  const { page, surface, text, muted } = DARK_THEME;
  it.each([
    ["text on page", text, page],
    ["text on surface", text, surface],
    ["muted on page", muted, page],
    ["muted on surface", muted, surface],
  ])("%s", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("Reading_Mode contrast (≥ 7:1)", () => {
  const { page, surface, text, muted } = READING_THEME;
  it.each([
    ["text on page", text, page],
    ["text on surface", text, surface],
    ["muted on page", muted, page],
    ["muted on surface", muted, surface],
  ])("%s", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(7);
  });
});

describe("body text on Killer highlight tints (≥ 4.5:1)", () => {
  const alpha = SEVERITY_TINT_ALPHA.Killer;
  const { page, surface, text } = DARK_THEME;
  it.each(monsterEntries(DARK_THEME))("%s tint over page", (_type, colour) => {
    expect(contrastRatio(text, blend(colour, page, alpha))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(monsterEntries(DARK_THEME))("%s tint over surface", (_type, colour) => {
    expect(contrastRatio(text, blend(colour, surface, alpha))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("Reading_Mode monster colours on parchment (≥ 3:1)", () => {
  it.each([...monsterEntries(READING_THEME), ["sunrise", READING_THEME.sunrise]])(
    "%s",
    (_type, colour) => {
      expect(contrastRatio(colour, READING_THEME.page)).toBeGreaterThanOrEqual(3);
    },
  );
});

describe("globals.css matches theme.ts", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

  /** Reads `--cc-*: #hex;` declarations from the first block after `selector`. */
  function cssVars(selector: string): Record<string, string> {
    const start = css.indexOf(selector);
    expect(start, `selector ${selector} not found in globals.css`).toBeGreaterThanOrEqual(0);
    const open = css.indexOf("{", start);
    const close = css.indexOf("}", open);
    const block = css.slice(open + 1, close);
    const vars: Record<string, string> = {};
    for (const m of block.matchAll(/--cc-([a-z-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/g)) {
      vars[m[1]] = m[2].toUpperCase();
    }
    return vars;
  }

  function expected(t: ThemeTokens): Record<string, string> {
    return {
      bg: t.page,
      surface: t.surface,
      text: t.text,
      muted: t.muted,
      focus: t.focus,
      vampire: t.monsters.Vampire,
      zombie: t.monsters.Zombie,
      phantom: t.monsters.Phantom,
      mummy: t.monsters.Mummy,
      werewolf: t.monsters.Werewolf,
      "easter-egg": t.monsters["easter-egg"],
      sunrise: t.sunrise,
    };
  }

  it("dark theme (:root) uses the DARK_THEME hex values", () => {
    expect(cssVars(":root")).toEqual(expected(DARK_THEME));
  });

  it("Reading_Mode block uses the READING_THEME hex values", () => {
    expect(cssVars('html[data-reading="true"] .cc-document {')).toEqual(
      expected(READING_THEME),
    );
  });
});
