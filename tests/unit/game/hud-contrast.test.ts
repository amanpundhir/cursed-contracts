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
import { HUD_THEME, type HudTheme } from "@/game/hud/hudTheme";
import { contrastRatio } from "@/lib/theme";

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
