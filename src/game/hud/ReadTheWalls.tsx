"use client";

// "Read the walls": the full text of every Wall_Clause in the current place
// (Requirements 15.3, 15.4, 15.6, 20.1, 20.2, 31.6).
//
// A native disclosure button opens a plain list. Each entry shows the clause's
// monster icon (decorative, so aria-hidden, with the monster name as screen
// reader text), its severity label and its FULL quote, even when the wall in
// the 3D scene cuts it at 240 characters. Easter eggs get the 😉 Wink_Marker
// and the words "(easter egg)" so the marker is never the only cue, and no
// severity label (as on the Reckoning's ClauseCard: it means nothing there).
//
// A place with no wall clauses still offers the button (Requirement 15.4 asks
// for the list in every Hallway and Room); opening it says "Nothing is written here."
//
// Two looks:
// - "inline" (the Text_Only_House): the list opens below the button.
// - "drawer" (the full-screen house): the list opens as an overlay panel
//   under the top-bar button, so it never pushes the layout around. Esc
//   closes it and gives focus back to the button.
// The list is a WALK_BLOCK area: while focus is inside it, the movement keys
// scroll the list instead of walking.
//
// `focusRequest` (Requirement 31.6): when the player activates a wall clause
// in the 3D scene, GameRoot sends its wall-place index with a new `nonce`. The
// list opens, that entry is highlighted, scrolled into view and focused.
//
// No Three.js here: src/game/hud must stay importable without the 3D chunk.
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { MONSTERS, SEVERITY_LABELS } from "@/lib/monsters";
import type { Finding } from "@/lib/types";
import { WALK_BLOCK_ATTRIBUTE } from "@/game/camera/pointerLock";
import { HUD_CINEMA_COLOUR, HUD_THEME, glass } from "./hudTheme";

export const READ_THE_WALLS_LABEL = "Read the walls";
export const EMPTY_WALLS_TEXT = "Nothing is written here.";
export const WINK_MARKER = "😉";
export const EASTER_EGG_TEXT = "(easter egg)";

/** A request to open the list at one clause; a new `nonce` is a new request. */
export interface WallFocusRequest {
  index: number;
  nonce: number;
}

export interface ReadTheWallsProps {
  /** The Wall_Clauses of the current place, in wall order. */
  findings: readonly Finding[];
  /** "inline" (default) opens below the button; "drawer" opens as an overlay panel. */
  variant?: "inline" | "drawer";
  /** Open the list at this clause (from the 3D wall). */
  focusRequest?: WallFocusRequest | null;
}

const BUTTON_CLASS = {
  inline: "flex min-h-12 items-center justify-center gap-2 rounded-md border px-5 py-2 text-lg hover:brightness-125",
  // A quiet text control in the full-screen top band, underlined while open.
  drawer:
    "cc-body flex min-h-8 items-center justify-center border-b px-1.5 py-1 text-xs uppercase tracking-[0.18em] transition-colors hover:text-[#ECE6D9]",
} as const;

const PANEL_CLASS = {
  inline: "cc-body w-full rounded-md border border-white/10 px-4 py-3",
  // A dark, sharp-edged sheet under the top band: no rounded card, no coloured frame.
  drawer:
    "cc-body absolute right-0 top-full z-20 mt-3 max-h-[65vh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto border-l border-white/15 px-5 py-4 shadow-2xl",
} as const;

export default function ReadTheWalls({ findings, variant = "inline", focusRequest = null }: ReadTheWallsProps) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);
  const listId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // A new request opens the list at its clause. React's "adjust state while
  // rendering" pattern: one extra render, no effect.
  const [seenNonce, setSeenNonce] = useState<number | null>(null);
  if (focusRequest !== null && focusRequest.nonce !== seenNonce) {
    setSeenNonce(focusRequest.nonce);
    setOpen(true);
    setHighlight(focusRequest.index);
  }

  // Once open at a highlighted clause, bring it into view and give it focus.
  useEffect(() => {
    if (!open || highlight === null) return;
    const entry = panelRef.current?.querySelector<HTMLElement>(`[data-wall-index="${highlight}"]`);
    if (!entry) return;
    entry.scrollIntoView?.({ block: "nearest" });
    entry.focus({ preventScroll: true });
  }, [open, highlight, seenNonce]);

  const panelStyle: CSSProperties = {
    color: HUD_THEME.subtitleText,
    backgroundColor: variant === "drawer" ? glass(HUD_CINEMA_COLOUR, 0.94) : HUD_THEME.subtitleBackground,
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || !open || variant !== "drawer") return;
    e.stopPropagation();
    setOpen(false);
    setHighlight(null);
    buttonRef.current?.focus();
  };

  return (
    <div
      className={variant === "drawer" ? "relative flex flex-col items-end" : "flex flex-col items-start gap-2"}
      onKeyDown={onKeyDown}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          setOpen((o) => !o);
          setHighlight(null);
        }}
        className={BUTTON_CLASS[variant]}
        style={
          variant === "drawer"
            ? {
                color: open ? HUD_THEME.subtitleText : HUD_THEME.muted,
                borderColor: open ? HUD_THEME.subtitleText : "transparent",
                backgroundColor: "transparent",
              }
            : {
                color: HUD_THEME.buttonText,
                borderColor: open ? HUD_THEME.highlight : "rgb(255 255 255 / 0.25)",
                backgroundColor: HUD_THEME.buttonBackground,
              }
        }
      >
        {READ_THE_WALLS_LABEL}
      </button>

      <div
        id={listId}
        ref={panelRef}
        hidden={!open}
        tabIndex={-1}
        {...{ [WALK_BLOCK_ATTRIBUTE]: "" }}
        className={PANEL_CLASS[variant]}
        style={panelStyle}
      >
        {findings.length === 0 ? (
          <p className="text-lg">{EMPTY_WALLS_TEXT}</p>
        ) : (
          <ul aria-label="Wall clauses" className="flex flex-col gap-3">
            {findings.map((finding, i) => (
              <WallEntry
                key={`${finding.startIndex}:${finding.endIndex}`}
                finding={finding}
                index={i}
                highlighted={highlight === i}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function WallEntry({ finding, index, highlighted }: { finding: Finding; index: number; highlighted: boolean }) {
  const egg = finding.monsterType === "easter-egg";
  const monster = MONSTERS[finding.monsterType];
  return (
    <li
      className="flex flex-col gap-1 rounded-md border px-2 py-1 outline-none"
      style={{ borderColor: highlighted ? HUD_THEME.highlight : "transparent" }}
      data-testid="wall-clause"
      data-wall-index={index}
      data-highlighted={highlighted ? "true" : undefined}
      tabIndex={-1}
    >
      <p className="flex flex-wrap items-center gap-2 text-base">
        {egg ? (
          <>
            <span aria-hidden="true">{WINK_MARKER}</span>
            <span>{EASTER_EGG_TEXT}</span>
          </>
        ) : (
          <>
            <span aria-hidden="true">{monster.icon}</span>
            <span className="sr-only">{monster.name}</span>
          </>
        )}
        {/* Same rule as the Reckoning's ClauseCard: a severity means nothing on the joke clause. */}
        {!egg && <span className="font-semibold">{SEVERITY_LABELS[finding.severity].label}</span>}
      </p>
      <p className="text-lg" data-testid="wall-clause-quote">
        {finding.quote}
      </p>
    </li>
  );
}
