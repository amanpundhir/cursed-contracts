"use client";

// The game HUD: subtitles, place announcements and a native <button> for
// every action the player can take (Requirements 7.1, 7.5, 8.2, 8.4, 16, 17.2,
// 18.4, 20, 21, 25.3).
//
// The HUD sends the exact same Game_Actions as the 3D Scene, into the same
// reducer (design "Two ways to do everything"). With no Scene mounted it IS
// the text-only house.
//
// Encounter buttons ("Banish it", "Let it be", rewrites, "Back") and
// "Read the walls" come in task 7.8; the sunrise buttons come in task 12.2;
// the quality toggle comes in task 9.5.
//
// No Three.js here: src/game/hud must stay importable without the 3D chunk.
import { useEffect, useId, useRef, type CSSProperties, type Dispatch, type ReactNode } from "react";
import { buildExitLine } from "@/game/logic/exitLine";
import { buildOpeningLine } from "@/game/logic/openingLine";
import type { GameAction } from "@/game/state/actions";
import { timeCapReached, type PlaythroughState } from "@/game/state/playthrough";
import { monsterDisplay } from "@/lib/monsters";
import type { LevelDescription } from "@/lib/types";
import { HUD_THEME } from "./hudTheme";

export const HOUSE_NAME = "Fine Print Manor";
export const TEXT_ONLY_NOTICE =
  "Your browser can't show the 3D house, so here is the text version.";
export const TIME_CAP_NUDGE = "The sun is nearly up. You may leave whenever you like.";

/** The name announced for the current place (Requirement 21.4). */
export function placeName(state: PlaythroughState, level: LevelDescription): string {
  switch (state.beat) {
    case "arrival":
      return HOUSE_NAME;
    case "hallway":
      return "Hallway";
    case "room": {
      const room = state.currentRoomIndex === null ? undefined : level.rooms[state.currentRoomIndex];
      return room ? `The ${monsterDisplay(room.monsterType).name} room` : "A room";
    }
    case "exit":
      return "Exit";
    case "bedroomDim":
      return "Bedroom";
    case "bedroomLit":
      return "Bedroom at sunrise";
    case "computer":
      return "The computer";
  }
}

/** Number of Following_Ghosts: rooms whose boss the player let be. */
export function followingCount(state: PlaythroughState): number {
  return Object.values(state.choices).filter((c) => c.kind === "let-it-be").length;
}

export interface HudProps {
  state: PlaythroughState;
  level: LevelDescription;
  dispatch: Dispatch<GameAction>;
  /** True when no Scene is mounted (Text_Only_House, Requirement 25). */
  textOnly: boolean;
}

const BUTTON_CLASS =
  "flex min-h-12 items-center justify-center gap-2 rounded-md border px-5 py-2 text-lg";

interface HudButtonProps {
  onClick: () => void;
  children: ReactNode;
  highlighted?: boolean;
  describedBy?: string;
}

function HudButton({ onClick, children, highlighted = false, describedBy }: HudButtonProps) {
  const style: CSSProperties = highlighted
    ? {
        color: HUD_THEME.highlight,
        borderColor: HUD_THEME.highlight,
        backgroundColor: HUD_THEME.subtitleBackground,
        boxShadow: `0 0 10px ${HUD_THEME.highlight}`,
      }
    : {
        color: HUD_THEME.buttonText,
        borderColor: "rgb(255 255 255 / 0.25)",
        backgroundColor: HUD_THEME.buttonBackground,
      };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-describedby={describedBy}
      className={`${BUTTON_CLASS} hover:brightness-125`}
      style={style}
    >
      {children}
    </button>
  );
}

export default function Hud({ state, level, dispatch, textOnly }: HudProps) {
  const nudgeId = useId();
  const choicesRef = useRef<HTMLDivElement>(null);

  // Focus moves to the first new choice button whenever the beat or the room
  // changes (Requirement 20.3). Not on first mount: the page heading takes
  // focus then (PageHeading, Requirement 27.3 of the app shell).
  const choiceKey = `${state.beat}:${state.currentRoomIndex ?? "-"}`;
  const lastChoiceKey = useRef<string | null>(null);
  useEffect(() => {
    const previous = lastChoiceKey.current;
    lastChoiceKey.current = choiceKey;
    if (previous === null || previous === choiceKey) return;
    choicesRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [choiceKey]);

  const inHouse = state.beat === "hallway" || state.beat === "room";
  const nudge = inHouse && timeCapReached(state);

  const subtitles: { id?: string; text: string }[] = [];
  if (state.beat === "arrival") {
    subtitles.push({ text: buildOpeningLine(level.otherPartyName, level.documentType) });
  }
  if (state.beat === "exit") {
    subtitles.push({ text: buildExitLine(followingCount(state)) });
  }
  if (nudge) subtitles.push({ id: nudgeId, text: TIME_CAP_NUDGE });

  const rootStyle = { "--cc-focus": HUD_THEME.focus } as CSSProperties;
  const panelStyle: CSSProperties = {
    color: HUD_THEME.subtitleText,
    backgroundColor: HUD_THEME.subtitleBackground,
  };

  const leaveEarly = (
    <HudButton
      onClick={() => dispatch({ type: "leave-early" })}
      highlighted={nudge}
      describedBy={nudge ? nudgeId : undefined}
    >
      Leave house early
    </HudButton>
  );
  const skipToReckoning = (
    <HudButton onClick={() => dispatch({ type: "end" })}>Skip to The Reckoning</HudButton>
  );

  let choices: ReactNode = null;
  if (!state.ended) {
    switch (state.beat) {
      case "arrival":
        choices = <HudButton onClick={() => dispatch({ type: "skip-intro" })}>Skip intro</HudButton>;
        break;
      case "hallway":
        choices = (
          <>
            {level.rooms.map((room, roomIndex) => {
              if (state.roomStatus[roomIndex] !== "not-visited") return null;
              const display = monsterDisplay(room.monsterType);
              return (
                <HudButton
                  key={room.monsterType}
                  onClick={() => dispatch({ type: "enter-room", roomIndex })}
                >
                  <span aria-hidden="true">{display.icon}</span>
                  {`Enter the ${display.name} room`}
                </HudButton>
              );
            })}
            {leaveEarly}
          </>
        );
        break;
      case "room":
        choices = (
          <>
            <HudButton onClick={() => dispatch({ type: "skip-room" })}>Skip room</HudButton>
            {leaveEarly}
          </>
        );
        break;
      case "exit":
      case "bedroomDim":
      case "bedroomLit":
      case "computer":
        choices = skipToReckoning;
        break;
    }
  }

  return (
    <section aria-label="Game controls" className="flex w-full flex-col gap-4" style={rootStyle}>
      {textOnly && (
        <p
          className="cc-body rounded-md border px-4 py-3"
          style={{ ...panelStyle, borderColor: HUD_THEME.highlight }}
        >
          {TEXT_ONLY_NOTICE}
        </p>
      )}

      <div
        aria-live="polite"
        className="cc-body flex flex-col gap-2 rounded-md border border-white/10 px-4 py-3"
        style={panelStyle}
      >
        <h2 className="text-2xl">{placeName(state, level)}</h2>
        {state.beat === "arrival" && <p className="cc-body text-lg">{level.documentTitle}</p>}
        {subtitles.map((line) => (
          <p key={line.text} id={line.id} className="cc-body text-lg">
            {line.text}
          </p>
        ))}
      </div>

      <div ref={choicesRef} className="flex flex-wrap gap-3">
        {choices}
      </div>
    </section>
  );
}
