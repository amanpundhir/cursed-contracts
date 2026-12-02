"use client";

// "Read the walls": the full text of every Wall_Clause in the current place
// (Requirements 15.3, 15.4, 15.6, 20.1, 20.2).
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
// No Three.js here: src/game/hud must stay importable without the 3D chunk.
import { useId, useState, type CSSProperties } from "react";
import { MONSTERS, SEVERITY_LABELS } from "@/lib/monsters";
import type { Finding } from "@/lib/types";
import { HUD_THEME } from "./hudTheme";

export const READ_THE_WALLS_LABEL = "Read the walls";
export const EMPTY_WALLS_TEXT = "Nothing is written here.";
export const WINK_MARKER = "😉";
export const EASTER_EGG_TEXT = "(easter egg)";

export interface ReadTheWallsProps {
  /** The Wall_Clauses of the current place, in wall order. */
  findings: readonly Finding[];
}

export default function ReadTheWalls({ findings }: ReadTheWallsProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  const panelStyle: CSSProperties = {
    color: HUD_THEME.subtitleText,
    backgroundColor: HUD_THEME.subtitleBackground,
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 items-center justify-center gap-2 rounded-md border px-5 py-2 text-lg hover:brightness-125"
        style={{
          color: HUD_THEME.buttonText,
          borderColor: "rgb(255 255 255 / 0.25)",
          backgroundColor: HUD_THEME.buttonBackground,
        }}
      >
        {READ_THE_WALLS_LABEL}
      </button>

      <div
        id={listId}
        hidden={!open}
        className="cc-body w-full rounded-md border border-white/10 px-4 py-3"
        style={panelStyle}
      >
        {findings.length === 0 ? (
          <p className="text-lg">{EMPTY_WALLS_TEXT}</p>
        ) : (
          <ul aria-label="Wall clauses" className="flex flex-col gap-3">
            {findings.map((finding) => (
              <WallEntry key={`${finding.startIndex}:${finding.endIndex}`} finding={finding} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function WallEntry({ finding }: { finding: Finding }) {
  const egg = finding.monsterType === "easter-egg";
  const monster = MONSTERS[finding.monsterType];
  return (
    <li className="flex flex-col gap-1" data-testid="wall-clause">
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
