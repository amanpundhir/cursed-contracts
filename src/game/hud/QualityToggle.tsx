"use client";

// QualityToggle: the HUD's "Quality: High / Low" switch (Requirement 11.1,
// Decision D4). Two native toggle buttons in a labelled group; the chosen one
// has aria-pressed="true". The value lives in GameRoot's state: it starts at
// High on every visit and is never saved.
//
// Plain HTML: no Three.js here (src/game/hud must load without the 3D chunk).

import { useId, type CSSProperties } from "react";
import { QUALITY_OPTIONS, type Quality } from "@/game/effects/quality";
import { HUD_THEME } from "./hudTheme";

export const QUALITY_GROUP_LABEL = "Quality";

export interface QualityToggleProps {
  quality: Quality;
  onChange: (quality: Quality) => void;
}

// Quiet text controls in the full-screen top band (Requirement 31.1): no
// boxes; the chosen option is bright and underlined, the other one muted.
const BUTTON_CLASS =
  "cc-body flex min-h-8 min-w-8 items-center justify-center border-b px-1 py-1 text-xs uppercase tracking-[0.18em] transition-colors hover:text-[#ECE6D9]";

export default function QualityToggle({ quality, onChange }: QualityToggleProps) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-1.5">
      <span
        id={labelId}
        className="cc-body text-[11px] uppercase tracking-[0.18em]"
        style={{ color: HUD_THEME.muted }}
      >
        {QUALITY_GROUP_LABEL}
      </span>
      {QUALITY_OPTIONS.map((option) => {
        const pressed = option === quality;
        const style: CSSProperties = pressed
          ? { color: HUD_THEME.subtitleText, borderColor: HUD_THEME.subtitleText, backgroundColor: "transparent" }
          : { color: HUD_THEME.muted, borderColor: "transparent", backgroundColor: "transparent" };
        return (
          <button
            key={option}
            type="button"
            aria-pressed={pressed}
            onClick={() => {
              if (!pressed) onChange(option);
            }}
            className={BUTTON_CLASS}
            style={style}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
