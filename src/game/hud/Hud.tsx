"use client";

// The game HUD: subtitles, place announcements and a native <button> for
// every action the player can take (Requirements 7.1, 7.5, 8.2, 8.4, 14.2–14.5,
// 14.9, 15.4, 15.6, 16, 17.2, 18.4, 20, 21, 25.3, 31).
//
// The HUD sends the exact same Game_Actions as the 3D Scene, through the same
// GameRoot dispatcher (design "Two ways to do everything"). With no Scene
// mounted it IS the text-only house.
//
// Two layouts, the same buttons with the same accessible names:
// - Page (the Text_Only_House, and the instant before the 3D house starts): a
//   plain, scrollable column of panels and buttons.
// - Overlay (`immersive`, the full-screen 3D house, Requirement 31.1): a
//   transparent layer over the canvas. The layer itself ignores the mouse
//   (pointer-events-none) so the canvas gets every click and drag; only its
//   panels and button strips take the mouse (pointer-events-auto).
//   - Centre: the crosshair, the aim prompt ("[E] Enter the Vampire room")
//     and a short controls hint that fades once the player has engaged.
//   - Bottom centre: the place name, the subtitle strip, the boss quote card
//     and the choice buttons.
//   - Top bar: the house name, "Read the walls" (a drawer), "Leave house
//     early" / "Skip to The Reckoning", the quality toggle and the
//     Comfort_Controls (handed in by the app, so src/game/ never imports src/app/).
//   The top bar comes after the bottom strip in the DOM, so Tab reaches the
//   choices first and then the escape hatch, as before.
//
// The encounter phase comes from GameRoot (`encounter`): while the ghost is
// "rising" the HUD shows a short placeholder line; once it is "choosing" it
// shows the curse line, the exact quote and the encounterMenu() buttons; during
// the outro ("dissolving" / "attaching") it shows what the ghost does and no
// choice buttons. The "Banish it" → rewrites sub-menu is local HUD state that
// resets whenever the room or phase changes. While the rewrites are open their
// list owns the movement keys (WALK_BLOCK), so arrow keys never walk then.
//
// The quality toggle (High / Low, Requirement 11.1) is shown while the 3D
// Scene is on screen, and hidden in the text-only house, which has nothing to
// render. It sits outside the choice row, so focus never jumps to it when a
// new choice set appears.
//
// Sunrise (Requirement 19): the dim bedroom offers "Open the curtains"; once
// they are open, "Drink the coffee" (hidden after one sip, which the reducer
// would ignore anyway) and "Go to the computer"; the computer shows the
// Approve_Screen question and two "[YES]" buttons that both send "approve".
// "Skip to The Reckoning" stays in every sunrise beat.
//
// No Three.js here: src/game/hud must stay importable without the 3D chunk.
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type ReactNode,
  type RefObject,
} from "react";
import { aimPromptText } from "@/game/camera/aim";
import { WALK_BLOCK_ATTRIBUTE } from "@/game/camera/pointerLock";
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
import { HUD_CINEMA_FADE_REM, HUD_THEME, cinemaBand } from "./hudTheme";
import QualityToggle from "./QualityToggle";
import ReadTheWalls, { type WallFocusRequest } from "./ReadTheWalls";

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
export const LEAVE_EARLY_LABEL = "Leave house early";
/** First-person controls hint, until the player has looked, walked or locked the pointer. */
export const CONTROLS_HINT = "Click scene to look · WASD move · E interact";
/** Hint while the pointer is locked. */
export const LOCKED_HINT = "Esc frees the cursor";
/** Hint once engaged, with the pointer free again. */
export const UNLOCKED_HINT = "Click scene to look";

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

/** The control hint for the overlay, or null when none should show. */
export function controlsHint(engaged: boolean, pointerLocked: boolean): string {
  if (pointerLocked) return LOCKED_HINT;
  return engaged ? UNLOCKED_HINT : CONTROLS_HINT;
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
  /** The full-screen 3D house is running: use the overlay layout (Requirement 31.1). */
  immersive?: boolean;
  /** The Comfort_Controls, shown in the overlay's top bar (the site header is hidden then). */
  comfortControls?: ReactNode;
  /** The aimed object's action ("Enter the Vampire room"), or null. */
  aimPrompt?: string | null;
  /** True while the pointer is locked to the scene. */
  pointerLocked?: boolean;
  /** True once the player has walked, dragged or locked the pointer. */
  engaged?: boolean;
  /** Open "Read the walls" at this clause (sent when a wall clause is activated in 3D). */
  wallFocus?: WallFocusRequest | null;
  /**
   * The "Banish it" rewrites sub-menu, owned by GameRoot and shared with the
   * 3D plaques, so either one opens or closes both. Omitted: the HUD keeps
   * its own state (tied to the room and phase).
   */
  rewritesOpen?: boolean;
  /** Opens (true) or closes (false) the shared rewrites sub-menu. */
  onRewritesOpenChange?: (open: boolean) => void;
}

/** True in the overlay: buttons are drawn smaller and on dark glass. */
const CompactContext = createContext(false);

const BUTTON_CLASS =
  "flex min-h-12 items-center justify-center gap-2 rounded-md border px-5 py-2 text-lg";
const REWRITE_BUTTON_CLASS =
  "flex min-h-12 w-full flex-col items-start gap-1 rounded-md border px-5 py-3 text-left text-lg";
// The full-screen HUD: sharp, flat buttons on the dark cinema band (no rounded cards, no glow).
const COMPACT_BUTTON_CLASS =
  "cc-body flex min-h-10 items-center justify-center gap-2 border px-5 py-1.5 text-sm uppercase tracking-[0.16em] transition-colors hover:bg-white/10";
const COMPACT_REWRITE_BUTTON_CLASS =
  "cc-body flex min-h-10 w-full flex-col items-start gap-1 border px-4 py-2 text-left text-base transition-colors hover:bg-white/10";
/** Quiet text controls in the top band: no box, an underline when pressed, hovered or highlighted. */
export const TOPBAR_BUTTON_CLASS =
  "cc-body flex min-h-8 items-center justify-center border-b px-1.5 py-1 text-xs uppercase tracking-[0.18em] transition-colors hover:text-[#ECE6D9]";

interface HudButtonProps {
  onClick: () => void;
  children: ReactNode;
  highlighted?: boolean;
  describedBy?: string;
  /** "rewrite": a full-width, left-aligned button for a long rewrite text. "topbar": small, in the top bar. */
  variant?: "normal" | "rewrite" | "topbar";
  buttonRef?: RefObject<HTMLButtonElement | null>;
}

function HudButton({
  onClick,
  children,
  highlighted = false,
  describedBy,
  variant = "normal",
  buttonRef,
}: HudButtonProps) {
  const compact = useContext(CompactContext);
  let style: CSSProperties;
  if (variant === "topbar") {
    style = highlighted
      ? { color: HUD_THEME.highlight, borderColor: HUD_THEME.highlight, backgroundColor: "transparent" }
      : { color: HUD_THEME.muted, borderColor: "transparent", backgroundColor: "transparent" };
  } else if (compact) {
    // On the cinema band: flat, with a thin rule; the band behind keeps the contrast.
    style = highlighted
      ? { color: HUD_THEME.highlight, borderColor: HUD_THEME.highlight, backgroundColor: "transparent" }
      : { color: HUD_THEME.buttonText, borderColor: "rgb(236 230 217 / 0.24)", backgroundColor: "rgb(5 4 6 / 0.3)" };
  } else {
    style = highlighted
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
  }
  const className =
    variant === "topbar"
      ? TOPBAR_BUTTON_CLASS
      : variant === "rewrite"
        ? compact
          ? COMPACT_REWRITE_BUTTON_CLASS
          : REWRITE_BUTTON_CLASS
        : compact
          ? COMPACT_BUTTON_CLASS
          : BUTTON_CLASS;
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      aria-describedby={describedBy}
      className={compact || variant === "topbar" ? className : `${className} hover:brightness-125`}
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
  immersive = false,
  comfortControls,
  aimPrompt = null,
  pointerLocked = false,
  engaged = false,
  wallFocus = null,
  rewritesOpen: sharedRewritesOpen,
  onRewritesOpenChange,
}: HudProps) {
  const nudgeId = useId();
  const approveQuestionId = useId();
  const choicesRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const escapeRef = useRef<HTMLButtonElement>(null);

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
  const rewritesOpen =
    sharedRewritesOpen !== undefined
      ? sharedRewritesOpen && phase === "choosing"
      : submenu.key === menuKey && submenu.rewritesOpen;
  // True while the HUD itself opened or closed the rewrites; a change that
  // came from the 3D plaques leaves focus where it is (in the scene), so E
  // and the movement keys keep working there.
  const hudToggledRef = useRef(false);
  const setRewritesOpen = (open: boolean) => {
    hudToggledRef.current = true;
    if (sharedRewritesOpen === undefined) setSubmenu({ key: menuKey, rewritesOpen: open });
    onRewritesOpenChange?.(open);
  };

  // Focus moves to the first new choice button whenever a new choice set
  // appears: a new beat or room, the encounter choice, the rewrite list, or
  // back (Requirement 20.3). With no choice button (the Exit), it moves to the
  // escape hatch ("Skip to The Reckoning"). Not on first mount: the page
  // heading takes focus then (PageHeading, Requirement 27.3 of the app shell).
  // During the outro there is no new choice, so focus goes to the subtitle
  // panel instead: a second Enter must never land on "Leave house early" by
  // accident. In the sunlit bedroom, drinking the coffee removes "Drink the
  // coffee", so the coffee flag is part of the key and focus moves on to "Go
  // to the computer" instead of being lost with the removed button.
  const coffeeKey = state.beat === "bedroomLit" && state.coffeeDrunk ? "coffee" : "-";
  const choiceKey = `${state.beat}:${menuKey}:${rewritesOpen ? "rewrites" : "main"}:${coffeeKey}`;
  const lastChoiceKey = useRef<string | null>(null);
  useEffect(() => {
    const previous = lastChoiceKey.current;
    lastChoiceKey.current = choiceKey;
    const toggledHere = hudToggledRef.current;
    hudToggledRef.current = false;
    if (previous === null || previous === choiceKey) return;
    const base = (key: string) => key.replace(/:(rewrites|main):/, ":");
    if (!toggledHere && base(previous) === base(choiceKey)) return;
    if (outro) {
      panelRef.current?.focus();
      return;
    }
    const first = choicesRef.current?.querySelector<HTMLButtonElement>("button") ?? escapeRef.current;
    first?.focus();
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
  // The full-screen HUD draws its text straight on the cinema band (no panel).
  const panelStyle: CSSProperties = immersive
    ? { color: HUD_THEME.subtitleText }
    : { color: HUD_THEME.subtitleText, backgroundColor: HUD_THEME.subtitleBackground };
  const textShadow = "0 1px 3px rgb(0 0 0 / 0.9)";

  const selectMenuItem = (effect: EncounterMenuEffect) => {
    if (effect.kind === "open-rewrites") setRewritesOpen(true);
    else if (effect.kind === "back") setRewritesOpen(false);
    else dispatch(effect.action);
  };

  // The way out of the current beat, kept apart from the choices: "Leave
  // house early" in the Hallway and the Rooms, "Skip to The Reckoning" at the
  // Exit and in every sunrise beat. Never a trap (Requirement 16).
  let escapeHatch: ReactNode = null;
  if (!state.ended) {
    if (inHouse) {
      escapeHatch = (
        <HudButton
          buttonRef={escapeRef}
          variant={immersive ? "topbar" : "normal"}
          onClick={() => dispatch({ type: "leave-early" })}
          highlighted={nudge}
          describedBy={nudge ? nudgeId : undefined}
        >
          {LEAVE_EARLY_LABEL}
        </HudButton>
      );
    } else if (state.beat !== "arrival") {
      escapeHatch = (
        <HudButton
          buttonRef={escapeRef}
          variant={immersive ? "topbar" : "normal"}
          onClick={() => dispatch({ type: "end" })}
        >
          {SKIP_TO_RECKONING_LABEL}
        </HudButton>
      );
    }
  }

  let choices: ReactNode = null;
  if (!state.ended) {
    switch (state.beat) {
      case "arrival":
        choices = <HudButton onClick={() => dispatch({ type: "skip-intro" })}>Skip intro</HudButton>;
        break;
      case "hallway":
        choices = level.rooms.map((r, roomIndex) => {
          if (state.roomStatus[roomIndex] !== "not-visited") return null;
          const display = monsterDisplay(r.monsterType);
          return (
            <HudButton key={r.monsterType} onClick={() => dispatch({ type: "enter-room", roomIndex })}>
              {/* The text-only house keeps the monster icon; the full-screen HUD stays emoji-free. */}
              {!immersive && <span aria-hidden="true">{display.icon}</span>}
              {`Enter the ${display.name} room`}
            </HudButton>
          );
        });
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
          </>
        );
        break;
      }
      case "exit":
        break;
      case "bedroomDim":
        choices = (
          <HudButton onClick={() => dispatch({ type: "open-curtains" })}>{OPEN_CURTAINS_LABEL}</HudButton>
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
          </>
        );
        break;
      case "computer":
        // Two buttons, one answer: both are "[YES]" and both approve (§5.4).
        choices = [1, 2].map((n) => (
          <HudButton
            key={n}
            onClick={() => dispatch({ type: "approve" })}
            describedBy={approveQuestionId}
          >
            {APPROVE_LABEL}
          </HudButton>
        ));
        break;
    }
  }

  const walls = state.ended ? null : wallFindingsFor(state, level);
  const wallsKey = `${state.beat}:${state.currentRoomIndex ?? "-"}`;
  // While the rewrites are open, their list owns the movement keys.
  const walkBlock = rewritesOpen ? { [WALK_BLOCK_ATTRIBUTE]: "" } : {};

  const subtitlePanel = (
    <div
      ref={panelRef}
      tabIndex={-1}
      aria-live="polite"
      className={
        immersive
          ? "cc-body flex w-full flex-col items-center gap-1 px-4 text-center outline-none"
          : "cc-body flex flex-col gap-2 rounded-md border border-white/10 px-4 py-3"
      }
      style={panelStyle}
    >
      {/* Full screen: the place name is a quiet whisper in the top-left corner,
          still inside this live region so a new place is announced (21.4).
          No ancestor up to the overlay section is positioned, so it pins to the section. */}
      <h2
        className={
          immersive
            ? "cc-body pointer-events-none absolute left-6 top-5 z-20 text-xs uppercase tracking-[0.4em]"
            : "text-2xl"
        }
        style={immersive ? { color: HUD_THEME.muted, textShadow } : undefined}
      >
        {placeName(state, level)}
      </h2>
      {state.beat === "arrival" && (
        <p
          className={immersive ? "cc-body text-xs uppercase tracking-[0.3em]" : "cc-body text-lg"}
          style={immersive ? { color: HUD_THEME.muted } : undefined}
        >
          {level.documentTitle}
        </p>
      )}
      {subtitles.map((line) => (
        <p
          key={line.text}
          id={line.id}
          className={immersive ? "cc-body text-lg leading-snug" : "cc-body text-lg"}
          style={immersive ? { textShadow } : undefined}
        >
          {line.text}
        </p>
      ))}
    </div>
  );

  const bossQuote = choosing && room && (
    <figure
      className={
        immersive
          ? "cc-body flex max-h-[22vh] w-full flex-col gap-1 overflow-y-auto border-l-2 py-1 pl-4 pr-2 text-left"
          : "cc-body flex flex-col gap-1 rounded-md border px-4 py-3"
      }
      style={{ ...panelStyle, borderColor: immersive ? "rgb(232 220 196 / 0.45)" : "rgb(255 255 255 / 0.25)" }}
    >
      <figcaption
        className={immersive ? "text-xs uppercase tracking-[0.3em]" : "text-base"}
        style={immersive ? { color: HUD_THEME.muted } : undefined}
      >
        The clause
      </figcaption>
      <blockquote data-testid="boss-quote" className={immersive ? "whitespace-pre-wrap text-base" : "whitespace-pre-wrap text-lg"}>
        {room.bossFinding.quote}
      </blockquote>
    </figure>
  );

  if (!immersive) {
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
        {subtitlePanel}
        {bossQuote}
        <div ref={choicesRef} className="flex flex-wrap gap-3" {...walkBlock}>
          {choices}
        </div>
        {escapeHatch && <div className="flex flex-wrap gap-3">{escapeHatch}</div>}
        {walls && <ReadTheWalls key={wallsKey} findings={walls} focusRequest={wallFocus} />}
        {!textOnly && <QualityToggle quality={quality} onChange={onQualityChange} />}
      </section>
    );
  }

  const hint = state.ended ? null : controlsHint(engaged, pointerLocked);

  return (
    <CompactContext.Provider value={true}>
      <section
        aria-label="Game controls"
        className="pointer-events-none absolute inset-0 z-10 flex flex-col"
        style={rootStyle}
      >
        {/* Centre: crosshair, aim prompt and the controls hint (decorative for screen readers: every action has a button) */}
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
        >
          {/* A 2 px dot; a faint ring appears around it while it rests on something to use. */}
          <span
            data-testid="crosshair"
            data-aimed={aimPrompt ? "true" : "false"}
            className="relative flex h-5 w-5 items-center justify-center"
          >
            <span
              className="absolute inset-0 rounded-full border transition-opacity duration-150"
              style={{ borderColor: "rgb(236 230 217 / 0.5)", opacity: aimPrompt ? 1 : 0 }}
            />
            <span
              className="block h-[2px] w-[2px] rounded-full"
              style={{ backgroundColor: "rgb(236 230 217 / 0.9)", boxShadow: "0 0 2px rgb(0 0 0 / 0.9)" }}
            />
          </span>
        </div>
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-[calc(50%+1.4rem)] flex -translate-x-1/2 flex-col items-center gap-1"
        >
          {aimPrompt && (
            <p
              data-testid="aim-prompt"
              className="cc-body whitespace-nowrap text-sm tracking-wide"
              style={{ color: HUD_THEME.subtitleText, textShadow: "0 0 6px rgb(0 0 0 / 0.95), 0 1px 2px rgb(0 0 0 / 0.95)" }}
            >
              {aimPromptText(aimPrompt)}
            </p>
          )}
          {hint && (
            <p
              data-testid="controls-hint"
              className="cc-body whitespace-nowrap text-[11px] uppercase tracking-[0.2em] transition-opacity duration-700"
              style={{ color: HUD_THEME.muted, opacity: engaged ? 0.5 : 0.85, textShadow }}
            >
              {hint}
            </p>
          )}
        </div>

        {/* Bottom: the borderless cinema band with subtitles, the clause and the choices.
            Its faded top edge is padding that lets the mouse through to the canvas. */}
        <div
          data-testid="hud-cinema-band"
          className="mt-auto w-full"
          style={{ background: cinemaBand("bottom"), paddingTop: `${HUD_CINEMA_FADE_REM}rem` }}
        >
          <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-col items-center gap-3 px-4 pb-5">
            {subtitlePanel}
            {bossQuote}
            <div
              ref={choicesRef}
              className={
                rewritesOpen
                  ? "flex max-h-[34vh] w-full flex-col gap-2 overflow-y-auto"
                  : "flex flex-wrap justify-center gap-2"
              }
              {...walkBlock}
            >
              {choices}
            </div>
          </div>
        </div>

        {/* Top band (after the bottom strip in the DOM: Tab reaches the choices first).
            Quiet text controls on the right; the place name whispers on the left (in the subtitle panel). */}
        <div
          className="absolute inset-x-0 top-0 flex items-start justify-end px-5 pt-3"
          style={{ background: cinemaBand("top"), paddingBottom: `${HUD_CINEMA_FADE_REM}rem` }}
        >
          <div
            data-hud-topbar=""
            className="cc-hud-topbar pointer-events-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-1"
            style={{ color: HUD_THEME.muted }}
          >
            {walls && (
              <ReadTheWalls key={wallsKey} findings={walls} variant="drawer" focusRequest={wallFocus} />
            )}
            {escapeHatch}
            <QualityToggle quality={quality} onChange={onQualityChange} />
            {comfortControls}
          </div>
        </div>
      </section>
    </CompactContext.Provider>
  );
}
