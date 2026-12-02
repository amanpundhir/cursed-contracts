"use client";

// The game HUD: subtitles, place announcements and a native <button> for
// every action the player can take (Requirements 7.1, 7.5, 8.2, 8.4, 14.2–14.5,
// 14.9, 15.4, 15.6, 16, 17.2, 18.4, 20, 21, 25.3).
//
// The HUD sends the exact same Game_Actions as the 3D Scene, through the same
// GameRoot dispatcher (design "Two ways to do everything"). With no Scene
// mounted it IS the text-only house.
//
// The encounter phase comes from GameRoot (`encounter`): while the ghost is
// "rising" the HUD shows a short placeholder line; once it is "choosing" it
// shows the curse line, the exact quote and the encounterMenu() buttons; during
// the outro ("dissolving" / "attaching") it shows what the ghost does and no
// choice buttons. The "Banish it" → rewrites sub-menu is local HUD state that
// resets whenever the room or phase changes.
//
// The quality toggle (High / Low, Requirement 11.1) is shown in every beat
// while the 3D Scene is on screen, and hidden in the text-only house, which
// has nothing to render. It sits outside the choice row, so focus never jumps
// to it when a new choice set appears.
//
// Sunrise (Requirement 19): the dim bedroom offers "Open the curtains"; once
// they are open, "Drink the coffee" (hidden after one sip, which the reducer
// would ignore anyway) and "Go to the computer"; the computer shows the
// Approve_Screen question and two "[YES]" buttons that both send "approve".
// "Skip to The Reckoning" stays in every sunrise beat.
//
// No Three.js here: src/game/hud must stay importable without the 3D chunk.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type ReactNode,
} from "react";
import { buildExitLine } from "@/game/logic/exitLine";
import { buildOpeningLine } from "@/game/logic/openingLine";
import type { GameAction } from "@/game/state/actions";
import {
  encounterMenu,
  isOutroPhase,
  type EncounterMenuEffect,
  type EncounterView,
} from "@/game/state/encounter";
import { timeCapReached, type PlaythroughState } from "@/game/state/playthrough";
import { monsterDisplay } from "@/lib/monsters";
import type { Finding, LevelDescription } from "@/lib/types";
import type { Quality } from "@/game/effects/quality";
import { HUD_THEME } from "./hudTheme";
import QualityToggle from "./QualityToggle";
import ReadTheWalls from "./ReadTheWalls";

export const HOUSE_NAME = "Fine Print Manor";
export const TEXT_ONLY_NOTICE =
  "Your browser can't show the 3D house, so here is the text version.";
export const TIME_CAP_NUDGE = "The sun is nearly up. You may leave whenever you like.";
/** Subtitle while the ghost rises (before its curse line). */
export const RISING_LINE = "Something stirs in the dark…";
/** Subtitle while a banished ghost dissolves. */
export const DISSOLVING_LINE = "The ghost dissolves into light.";
/** Subtitle while a let-be ghost attaches to the player. */
export const ATTACHING_LINE = "The ghost grins and follows you.";
/** Subtitle in the dim bedroom at the start of the Sunrise_Ending (Requirement 19.2). */
export const SUNRISE_ALARM_LINE = "Morning. Your alarm is ticking.";
/** Subtitle after the coffee (Requirement 19.5). */
export const SUNRISE_SIP_LINE = "*sip* Much better.";
/** The Approve_Screen question (Requirement 19.6). */
export const APPROVE_QUESTION = "Approve this contract?";
/** The label of both Approve_Screen buttons. */
export const APPROVE_LABEL = "[YES]";
export const OPEN_CURTAINS_LABEL = "Open the curtains";
export const DRINK_COFFEE_LABEL = "Drink the coffee";
export const GO_TO_COMPUTER_LABEL = "Go to the computer";
export const SKIP_TO_RECKONING_LABEL = "Skip to The Reckoning";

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

/** The Wall_Clauses of the current place, or null where there are no walls to read. */
export function wallFindingsFor(
  state: PlaythroughState,
  level: LevelDescription,
): readonly Finding[] | null {
  if (state.beat === "hallway") return level.hallwayFindings;
  if (state.beat === "room" && state.currentRoomIndex !== null) {
    return level.rooms[state.currentRoomIndex]?.wallFindings ?? null;
  }
  return null;
}

export interface HudProps {
  state: PlaythroughState;
  level: LevelDescription;
  /** GameRoot's wrapped dispatcher, the same one the Scene gets. */
  dispatch: Dispatch<GameAction>;
  /** The ghost encounter in the current room, or null outside a room. */
  encounter: EncounterView | null;
  /** True when no Scene is mounted (Text_Only_House, Requirement 25). */
  textOnly: boolean;
  /** The current Quality_Setting (GameRoot state, Decision D4). */
  quality: Quality;
  /** Called when the player picks the other quality. */
  onQualityChange: (quality: Quality) => void;
}

const BUTTON_CLASS =
  "flex min-h-12 items-center justify-center gap-2 rounded-md border px-5 py-2 text-lg";
const REWRITE_BUTTON_CLASS =
  "flex min-h-12 w-full flex-col items-start gap-1 rounded-md border px-5 py-3 text-left text-lg";

interface HudButtonProps {
  onClick: () => void;
  children: ReactNode;
  highlighted?: boolean;
  describedBy?: string;
  /** "rewrite": a full-width, left-aligned button for a long rewrite text. */
  variant?: "normal" | "rewrite";
}

function HudButton({
  onClick,
  children,
  highlighted = false,
  describedBy,
  variant = "normal",
}: HudButtonProps) {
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
  const className = variant === "rewrite" ? REWRITE_BUTTON_CLASS : BUTTON_CLASS;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-describedby={describedBy}
      className={`${className} hover:brightness-125`}
      style={style}
    >
      {children}
    </button>
  );
}

export default function Hud({
  state,
  level,
  dispatch,
  encounter,
  textOnly,
  quality,
  onQualityChange,
}: HudProps) {
  const nudgeId = useId();
  const approveQuestionId = useId();
  const choicesRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const room =
    state.beat === "room" && state.currentRoomIndex !== null
      ? level.rooms[state.currentRoomIndex]
      : undefined;
  // The encounter only counts when it belongs to the room on screen.
  const activeEncounter =
    room && encounter && encounter.roomIndex === state.currentRoomIndex ? encounter : null;
  const phase = activeEncounter?.phase ?? null;
  const outro = phase !== null && isOutroPhase(phase);

  // "Banish it" opens the rewrites; "Back" closes them. Tied to one room and
  // phase, so it is closed again whenever either changes.
  const menuKey = `${state.currentRoomIndex ?? "-"}:${phase ?? "-"}`;
  const [submenu, setSubmenu] = useState<{ key: string; rewritesOpen: boolean }>({
    key: "",
    rewritesOpen: false,
  });
  const rewritesOpen = submenu.key === menuKey && submenu.rewritesOpen;

  // Focus moves to the first new choice button whenever a new choice set
  // appears: a new beat or room, the encounter choice, the rewrite list, or
  // back (Requirement 20.3). Not on first mount: the page heading takes focus
  // then (PageHeading, Requirement 27.3 of the app shell). During the outro
  // there is no new choice, so focus goes to the subtitle panel instead: a
  // second Enter must never land on "Leave house early" by accident.
  // In the sunlit bedroom, drinking the coffee removes "Drink the coffee", so
  // the coffee flag is part of the key and focus moves on to "Go to the
  // computer" instead of being lost with the removed button.
  const coffeeKey = state.beat === "bedroomLit" && state.coffeeDrunk ? "coffee" : "-";
  const choiceKey = `${state.beat}:${menuKey}:${rewritesOpen ? "rewrites" : "main"}:${coffeeKey}`;
  const lastChoiceKey = useRef<string | null>(null);
  useEffect(() => {
    const previous = lastChoiceKey.current;
    lastChoiceKey.current = choiceKey;
    if (previous === null || previous === choiceKey) return;
    if (outro) {
      panelRef.current?.focus();
      return;
    }
    choicesRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [choiceKey, outro]);

  const inHouse = state.beat === "hallway" || state.beat === "room";
  const nudge = inHouse && timeCapReached(state);
  const choosing = room !== undefined && phase === "choosing";

  const subtitles: { id?: string; text: string }[] = [];
  if (state.beat === "arrival") {
    subtitles.push({ text: buildOpeningLine(level.otherPartyName, level.documentType) });
  }
  if (room) {
    if (phase === "rising") subtitles.push({ text: RISING_LINE });
    if (phase === "choosing") subtitles.push({ text: room.bossFinding.curseLine });
    if (phase === "dissolving") subtitles.push({ text: DISSOLVING_LINE });
    if (phase === "attaching") subtitles.push({ text: ATTACHING_LINE });
  }
  if (state.beat === "exit") {
    subtitles.push({ text: buildExitLine(followingCount(state)) });
  }
  if (state.beat === "bedroomDim") subtitles.push({ text: SUNRISE_ALARM_LINE });
  if (state.beat === "bedroomLit" && state.coffeeDrunk) subtitles.push({ text: SUNRISE_SIP_LINE });
  if (state.beat === "computer") subtitles.push({ id: approveQuestionId, text: APPROVE_QUESTION });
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
    <HudButton onClick={() => dispatch({ type: "end" })}>{SKIP_TO_RECKONING_LABEL}</HudButton>
  );

  const selectMenuItem = (effect: EncounterMenuEffect) => {
    if (effect.kind === "open-rewrites") setSubmenu({ key: menuKey, rewritesOpen: true });
    else if (effect.kind === "back") setSubmenu({ key: menuKey, rewritesOpen: false });
    else dispatch(effect.action);
  };

  let choices: ReactNode = null;
  if (!state.ended) {
    switch (state.beat) {
      case "arrival":
        choices = <HudButton onClick={() => dispatch({ type: "skip-intro" })}>Skip intro</HudButton>;
        break;
      case "hallway":
        choices = (
          <>
            {level.rooms.map((r, roomIndex) => {
              if (state.roomStatus[roomIndex] !== "not-visited") return null;
              const display = monsterDisplay(r.monsterType);
              return (
                <HudButton
                  key={r.monsterType}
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
      case "room": {
        const boss = room?.bossFinding;
        const menu = choosing && boss ? encounterMenu(boss.rewrites.length, rewritesOpen) : [];
        choices = (
          <>
            {boss &&
              menu.map((item) => {
                const action = item.effect.kind === "action" ? item.effect.action : null;
                const rewriteText =
                  action?.type === "banish" ? boss.rewrites[action.rewriteNumber - 1] : undefined;
                if (rewriteText !== undefined) {
                  return (
                    <HudButton
                      key={item.label}
                      variant="rewrite"
                      onClick={() => selectMenuItem(item.effect)}
                    >
                      <span className="font-semibold">{item.label}</span>
                      <span className="sr-only">: </span>
                      <span className="cc-body">{rewriteText}</span>
                    </HudButton>
                  );
                }
                return (
                  <HudButton key={item.label} onClick={() => selectMenuItem(item.effect)}>
                    {item.label}
                  </HudButton>
                );
              })}
            {!outro && (
              <HudButton onClick={() => dispatch({ type: "skip-room" })}>Skip room</HudButton>
            )}
            {leaveEarly}
          </>
        );
        break;
      }
      case "exit":
        choices = skipToReckoning;
        break;
      case "bedroomDim":
        choices = (
          <>
            <HudButton onClick={() => dispatch({ type: "open-curtains" })}>
              {OPEN_CURTAINS_LABEL}
            </HudButton>
            {skipToReckoning}
          </>
        );
        break;
      case "bedroomLit":
        choices = (
          <>
            {!state.coffeeDrunk && (
              <HudButton onClick={() => dispatch({ type: "drink-coffee" })}>
                {DRINK_COFFEE_LABEL}
              </HudButton>
            )}
            <HudButton onClick={() => dispatch({ type: "go-to-computer" })}>
              {GO_TO_COMPUTER_LABEL}
            </HudButton>
            {skipToReckoning}
          </>
        );
        break;
      case "computer":
        // Two buttons, one answer: both are "[YES]" and both approve (§5.4).
        choices = (
          <>
            {[1, 2].map((n) => (
              <HudButton
                key={n}
                onClick={() => dispatch({ type: "approve" })}
                describedBy={approveQuestionId}
              >
                {APPROVE_LABEL}
              </HudButton>
            ))}
            {skipToReckoning}
          </>
        );
        break;
    }
  }

  const walls = state.ended ? null : wallFindingsFor(state, level);
  const wallsKey = `${state.beat}:${state.currentRoomIndex ?? "-"}`;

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
        ref={panelRef}
        tabIndex={-1}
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

      {choosing && room && (
        <figure
          className="cc-body flex flex-col gap-1 rounded-md border px-4 py-3"
          style={{ ...panelStyle, borderColor: "rgb(255 255 255 / 0.25)" }}
        >
          <figcaption className="text-base">The clause</figcaption>
          <blockquote data-testid="boss-quote" className="whitespace-pre-wrap text-lg">
            {room.bossFinding.quote}
          </blockquote>
        </figure>
      )}

      <div ref={choicesRef} className="flex flex-wrap gap-3">
        {choices}
      </div>

      {walls && <ReadTheWalls key={wallsKey} findings={walls} />}

      {!textOnly && <QualityToggle quality={quality} onChange={onQualityChange} />}
    </section>
  );
}
