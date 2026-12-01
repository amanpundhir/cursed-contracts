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

const BUTTON_CLASS = "flex min-h-12 min-w-16 items-center justify-center rounded-md border px-4 py-2 text-lg hover:brightness-125";

export default function QualityToggle({ quality, onChange }: QualityToggleProps) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-2">
      <span id={labelId} className="cc-body text-base" style={{ color: HUD_THEME.subtitleText }}>
        {QUALITY_GROUP_LABEL}
      </span>
      {QUALITY_OPTIONS.map((option) => {
        const pressed = option === quality;
        const style: CSSProperties = pressed
          ? {
              color: HUD_THEME.highlight,
              borderColor: HUD_THEME.highlight,
              backgroundColor: HUD_THEME.subtitleBackground,
            }
          : {
              color: HUD_THEME.buttonText,
              borderColor: "rgb(255 255 255 / 0.25)",
              backgroundColor: HUD_THEME.buttonBackground,
            };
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
