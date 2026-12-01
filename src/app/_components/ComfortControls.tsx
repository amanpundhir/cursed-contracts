"use client";

// Comfort_Controls (Requirement 7): "Reduced scares", "Mute" and "Volume".
//
// Preferences come from the Session_Store. While Next.js prerenders the page
// (and during the first hydration render) useSessionState() returns null, so
// the controls render disabled with the default values. Nothing here touches
// sessionStorage during render (Requirements 29.2, 29.3).
import type { ChangeEvent } from "react";
import { useSessionActions, useSessionState } from "@/lib/useSession";

const DEFAULT_VOLUME_PERCENT = 80;
const VOLUME_STEP = 5;

/** 0..1 → 0..100 in steps of 5. */
function toPercent(volume: number): number {
  return Math.round((volume * 100) / VOLUME_STEP) * VOLUME_STEP;
}

const toggleClass =
  "rounded-md border border-white/20 px-3 py-1 text-sm transition-colors " +
  "aria-pressed:border-[var(--cc-focus)] aria-pressed:bg-white/10 " +
  "disabled:cursor-not-allowed disabled:opacity-60";

export default function ComfortControls() {
  const session = useSessionState();
  const { updatePreferences } = useSessionActions();

  const ready = session !== null;
  const reducedScares = session?.preferences.reducedScares ?? false;
  const muted = session?.preferences.muted ?? false;
  const volumePercent =
    session === null ? DEFAULT_VOLUME_PERCENT : toPercent(session.preferences.volume);

  function onVolume(e: ChangeEvent<HTMLInputElement>): void {
    updatePreferences({ volume: Number(e.target.value) / 100 });
  }

  return (
    <div role="group" aria-label="Comfort controls" className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={toggleClass}
        aria-pressed={reducedScares}
        disabled={!ready}
        onClick={() => updatePreferences({ reducedScares: !reducedScares })}
      >
        Reduced scares
      </button>
      <button
        type="button"
        className={toggleClass}
        aria-pressed={muted}
        disabled={!ready}
        onClick={() => updatePreferences({ muted: !muted })}
      >
        Mute
      </button>
      <label className="flex items-center gap-2 text-sm">
        <span className="cc-display">Volume</span>
        <input
          type="range"
          min={0}
          max={100}
          step={VOLUME_STEP}
          value={volumePercent}
          aria-valuetext={`${volumePercent} percent`}
          disabled={!ready}
          onChange={onVolume}
          className="w-28 accent-[var(--cc-focus)] disabled:opacity-60"
        />
      </label>
    </div>
  );
}
