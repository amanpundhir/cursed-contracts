// HUD colours (Requirement 21.3). Pure data, no React, no Three.js.
//
// Every value comes from DARK_THEME so the HUD matches the rest of the app.
// Subtitles are drawn as `subtitleText` on an opaque `subtitleBackground`
// panel (never over the 3D canvas directly), so the contrast ratio is fixed
// and can be checked with contrastRatio() from src/lib/theme.ts:
//   subtitleText #ECE6D9 on subtitleBackground #0E0B14 ≈ 15.6 : 1 (needs ≥ 4.5).

import { DARK_THEME, type HexColour } from "@/lib/theme";

export interface HudTheme {
  /** Subtitle and announcement text. */
  subtitleText: HexColour;
  /** Opaque background behind the subtitles. */
  subtitleBackground: HexColour;
  /** Background of the HUD buttons. */
  buttonBackground: HexColour;
  /** Text of the HUD buttons. */
  buttonText: HexColour;
  /** Keyboard focus outline (Requirement 20.4). */
  focus: HexColour;
  /** Colour of the highlighted "Leave house early" button and the time-cap nudge border. */
  highlight: HexColour;
}

export const HUD_THEME: HudTheme = {
  subtitleText: DARK_THEME.text,
  subtitleBackground: DARK_THEME.page,
  buttonBackground: DARK_THEME.surface,
  buttonText: DARK_THEME.text,
  focus: DARK_THEME.focus,
  highlight: DARK_THEME.sunrise,
};
