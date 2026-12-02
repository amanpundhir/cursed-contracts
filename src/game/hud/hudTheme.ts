// HUD colours (Requirement 21.3). Pure data, no React, no Three.js.
//
// Every value comes from DARK_THEME so the HUD matches the rest of the app.
// Subtitles are drawn as `subtitleText` on an opaque `subtitleBackground`
// panel (never over the 3D canvas directly), so the contrast ratio is fixed
// and can be checked with contrastRatio() from src/lib/theme.ts:
//   subtitleText #ECE6D9 on subtitleBackground #0E0B14 ≈ 15.6 : 1 (needs ≥ 4.5).
//
// The full-screen HUD (Requirement 31.1) lays its panels over the canvas as
// dark glass: the same background colours at HUD_GLASS_ALPHA. The scene
// behind can show through, so the contrast is checked against the worst case,
// the glass over pure white (tests/unit/game/hud-contrast.test.ts).

import { DARK_THEME, parseHex, type HexColour } from "@/lib/theme";

/** Opacity of the HUD's glass panels over the 3D scene. */
export const HUD_GLASS_ALPHA = 0.82;

/**
 * The full-screen HUD's borderless "cinema" bands: a dark gradient along the
 * bottom (subtitles, the clause, the choices) and the top (the place name and
 * the controls). Where text sits the band is at least HUD_CINEMA_ALPHA
 * opaque; it fades to clear only in the padding towards the middle of the
 * screen, where no text is drawn. hud-contrast.test.ts checks every HUD text
 * colour at 4.5:1 on the band over pure white.
 */
export const HUD_CINEMA_ALPHA = 0.85;
/** The band colour: the haunted house's night (effects/atmosphere.ts MANOR_NIGHT). */
export const HUD_CINEMA_COLOUR: HexColour = "#050406";
/** How far the band fades out beyond its text, in rem (the padding on that side). */
export const HUD_CINEMA_FADE_REM = 4.5;

/** CSS background for a cinema band that is solid at its `edge` ("bottom" or "top") and fades out towards the middle. */
export function cinemaBand(edge: "bottom" | "top"): string {
  const solid = glass(HUD_CINEMA_COLOUR, HUD_CINEMA_ALPHA);
  const deep = glass(HUD_CINEMA_COLOUR, Math.min(1, HUD_CINEMA_ALPHA + 0.07));
  const towards = edge === "bottom" ? "to top" : "to bottom";
  return `linear-gradient(${towards}, ${deep} 0%, ${solid} calc(100% - ${HUD_CINEMA_FADE_REM}rem), rgb(5 4 6 / 0) 100%)`;
}

/** A CSS colour for `colour` at `alpha` (default HUD_GLASS_ALPHA): the HUD's dark glass. */
export function glass(colour: HexColour, alpha: number = HUD_GLASS_ALPHA): string {
  const { r, g, b } = parseHex(colour);
  const a = Math.min(1, Math.max(0, alpha));
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${a})`;
}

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
  /** Quiet text in the full-screen HUD: idle top-bar controls, the place name, hints. */
  muted: HexColour;
}

export const HUD_THEME: HudTheme = {
  subtitleText: DARK_THEME.text,
  subtitleBackground: DARK_THEME.page,
  buttonBackground: DARK_THEME.surface,
  buttonText: DARK_THEME.text,
  focus: DARK_THEME.focus,
  highlight: DARK_THEME.sunrise,
  muted: DARK_THEME.muted,
};
