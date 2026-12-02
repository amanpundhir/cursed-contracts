// HUD text contrast (Requirement 21.3).
//
// Checks every text/background pair that Hud.tsx actually renders:
// - subtitleText on subtitleBackground: the subtitle panel (place name,
//   opening line, exit line, time-cap nudge) and the text-only notice.
// - buttonText on buttonBackground: every normal HudButton.
// - highlight on subtitleBackground: the highlighted "Leave house early"
//   button shown with the time-cap nudge.
//
// WCAG AA for normal-size text needs at least 4.5 : 1.

import { describe, it, expect } from "vitest";
import {
  HUD_CINEMA_ALPHA,
  HUD_CINEMA_COLOUR,
  HUD_GLASS_ALPHA,
  HUD_THEME,
  cinemaBand,
  glass,
  type HudTheme,
} from "@/game/hud/hudTheme";
import { blend, contrastRatio } from "@/lib/theme";

const AA_TEXT = 4.5;

const RENDERED_PAIRS: readonly {
  name: string;
  text: keyof HudTheme;
  background: keyof HudTheme;
}[] = [
  { name: "subtitle panel", text: "subtitleText", background: "subtitleBackground" },
  { name: "HUD buttons", text: "buttonText", background: "buttonBackground" },
  { name: "highlighted button", text: "highlight", background: "subtitleBackground" },
];

describe("HUD contrast", () => {
  it.each(RENDERED_PAIRS)("$name: $text on $background is at least 4.5 : 1", (pair) => {
    const ratio = contrastRatio(HUD_THEME[pair.text], HUD_THEME[pair.background]);
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

// The full-screen HUD (Requirement 31.1) draws the same pairs on dark glass
// (HUD_GLASS_ALPHA) over the 3D scene. The worst case is the brightest scene
// behind it: pure white. Every pair must still reach 4.5 : 1 there.
describe("HUD contrast on glass over the scene", () => {
  it.each(RENDERED_PAIRS)("$name: $text on glass $background over white is at least 4.5 : 1", (pair) => {
    const worstBackground = blend(HUD_THEME[pair.background], "#ffffff", HUD_GLASS_ALPHA);
    const ratio = contrastRatio(HUD_THEME[pair.text], worstBackground);
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT);
  });

  // The borderless cinema bands at the top and bottom of the full-screen HUD:
  // every text colour drawn on them, over the brightest possible scene.
  it.each(["subtitleText", "buttonText", "highlight", "muted", "focus"] as const)(
    "%s on the cinema band over white is at least 4.5 : 1",
    (key) => {
      const worst = blend(HUD_CINEMA_COLOUR, "#ffffff", HUD_CINEMA_ALPHA);
      expect(contrastRatio(HUD_THEME[key], worst)).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it("draws the cinema band at least HUD_CINEMA_ALPHA opaque where text sits", () => {
    const band = cinemaBand("bottom");
    expect(band).toContain("to top");
    expect(band).toContain(`/ ${HUD_CINEMA_ALPHA})`);
    expect(cinemaBand("top")).toContain("to bottom");
  });

  it("writes the glass colour as the theme colour at HUD_GLASS_ALPHA", () => {
    expect(glass("#0e0b14")).toBe(`rgb(14 11 20 / ${HUD_GLASS_ALPHA})`);
    expect(glass("#ffffff", 2)).toBe("rgb(255 255 255 / 1)");
  });
});
