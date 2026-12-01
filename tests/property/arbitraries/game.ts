// fast-check generators for the playthrough reducer property tests.
// Built on the shared level generators in ./level.ts.

import fc from "fast-check";
import type { LevelDescription } from "@/lib/types";
import { generateLevel } from "@/level/generate";
import type { GameAction } from "@/game/state/actions";
import { initialState, type PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { arbAnalysis, arbLevelDescription, arbRichAnalysis } from "./level";

/** Sunrise levels: every real finding is Haunting (or there are none). */
export const arbSunriseLevel: fc.Arbitrary<LevelDescription> = arbAnalysis.map((a) =>
  generateLevel({
    ...a,
    findings: a.findings.map((f) => ({ ...f, severity: "Haunting" as const })),
  }),
);

/**
 * Haunted-house levels with zero rooms. generateLevel never builds these, but
 * Requirement 6.7 covers them, so they are made by emptying `rooms`.
 */
export const arbZeroRoomHauntedLevel: fc.Arbitrary<LevelDescription> =
  arbLevelDescription.map((l) => ({ ...l, path: "haunted-house" as const, rooms: [] }));

/** Mixed levels: 0–4 rooms, 2 and 3 rewrites, both paths, zero-room haunted houses. */
export const arbGameLevel: fc.Arbitrary<LevelDescription> = fc.oneof(
  { arbitrary: arbLevelDescription, weight: 3 },
  { arbitrary: arbRichAnalysis.map(generateLevel), weight: 3 },
  { arbitrary: arbSunriseLevel, weight: 2 },
  { arbitrary: arbZeroRoomHauntedLevel, weight: 1 },
);

/**
 * Any Game_Action, valid or not for the level: room indices and rewrite
 * numbers stray one step outside the valid range, ticks include zero,
 * negative and non-finite values.
 */
export function arbGameAction(level: LevelDescription): fc.Arbitrary<GameAction> {
  const rooms = level.rooms.length;
  const haunted = level.path === "haunted-house";
  // Actions of the level's own path are common so folds reach deep states
  // (finished rooms, the computer); the other path's actions stay in as noise.
  // Actions that end or shorten the run are rare for the same reason.
  const w = (arbitrary: fc.Arbitrary<GameAction>, weight: number) => ({ arbitrary, weight });
  const own = (h: number, s: number) => (haunted ? h : s);
  return fc.oneof(
    w(
      fc.record({
        type: fc.constant("tick" as const),
        seconds: fc.oneof(
          fc.integer({ min: -5, max: 120 }),
          fc.constantFrom(0.5, Number.NaN, Number.POSITIVE_INFINITY),
        ),
      }),
      3,
    ),
    w(fc.constant<GameAction>({ type: "arrival-timeout" }), own(2, 1)),
    w(fc.constant<GameAction>({ type: "skip-intro" }), own(2, 1)),
    w(
      fc.record({
        type: fc.constant("enter-room" as const),
        roomIndex: fc.oneof(
          { arbitrary: fc.integer({ min: -1, max: rooms }), weight: 5 },
          { arbitrary: fc.constant(0.5), weight: 1 },
        ),
      }),
      own(8, 1),
    ),
    w(
      fc.record({
        type: fc.constant("banish" as const),
        rewriteNumber: fc.oneof(
          { arbitrary: fc.integer({ min: 0, max: 4 }), weight: 5 },
          { arbitrary: fc.constant(1.5), weight: 1 },
        ),
      }),
      own(6, 1),
    ),
    w(fc.constant<GameAction>({ type: "let-it-be" }), own(3, 1)),
    w(fc.constant<GameAction>({ type: "skip-room" }), own(3, 1)),
    w(fc.constant<GameAction>({ type: "leave-early" }), 1),
    w(fc.constant<GameAction>({ type: "exit-timeout" }), 1),
    w(fc.constant<GameAction>({ type: "open-curtains" }), own(1, 4)),
    w(fc.constant<GameAction>({ type: "drink-coffee" }), own(1, 4)),
    w(fc.constant<GameAction>({ type: "go-to-computer" }), own(1, 4)),
    w(fc.constant<GameAction>({ type: "approve" }), 1),
    w(fc.constant<GameAction>({ type: "end" }), 1),
  );
}

/** 0 to 40 actions for the given level. */
export function arbGameActionSequence(
  level: LevelDescription,
  maxLength = 40,
): fc.Arbitrary<GameAction[]> {
  return fc.array(arbGameAction(level), { maxLength, size: "max" });
}

export interface Fold {
  /** states[0] is initialState(level); states[k + 1] follows actions[k]. */
  states: PlaythroughState[];
  final: PlaythroughState;
}

/** Folds the actions over initialState(level), keeping every intermediate state. */
export function foldActions(level: LevelDescription, actions: readonly GameAction[]): Fold {
  const states: PlaythroughState[] = [initialState(level)];
  for (const action of actions) {
    states.push(playthroughReducer(states[states.length - 1], action));
  }
  return { states, final: states[states.length - 1] };
}

export interface LevelRun {
  level: LevelDescription;
  actions: GameAction[];
}

/**
 * A purposeful run: the actions a player would take to visit some or all rooms
 * (haunted house) or walk through the bedroom (sunrise). Random sequences alone
 * rarely resolve every room, so this keeps "all rooms done" states common.
 */
export function arbPurposefulPrefix(level: LevelDescription): fc.Arbitrary<GameAction[]> {
  if (level.path === "sunrise") {
    return fc
      .tuple(fc.boolean(), fc.boolean())
      .map(([coffee, computer]): GameAction[] => [
        { type: "open-curtains" },
        ...(coffee ? [{ type: "drink-coffee" } as const] : []),
        ...(computer ? [{ type: "go-to-computer" } as const] : []),
      ]);
  }
  const roomIndices = level.rooms.map((_, i) => i);
  const arbResolve = (i: number): fc.Arbitrary<GameAction> =>
    fc.oneof(
      fc
        .integer({ min: 1, max: level.rooms[i].bossFinding.rewrites.length })
        .map((rewriteNumber): GameAction => ({ type: "banish", rewriteNumber })),
      fc.constant<GameAction>({ type: "let-it-be" }),
      fc.constant<GameAction>({ type: "skip-room" }),
    );
  return fc
    .tuple(
      fc.constantFrom<GameAction>({ type: "skip-intro" }, { type: "arrival-timeout" }),
      fc.shuffledSubarray(roomIndices),
    )
    .chain(([intro, order]) =>
      fc
        .tuple(...order.map(arbResolve))
        .map((resolutions): GameAction[] => [
          intro,
          ...order.flatMap((roomIndex, k): GameAction[] => [
            { type: "enter-room", roomIndex },
            resolutions[k],
          ]),
        ]),
    );
}

/**
 * A level plus an action sequence for it: either fully random, or a
 * purposeful prefix followed by a random tail.
 */
export function arbLevelRun(
  levels: fc.Arbitrary<LevelDescription> = arbGameLevel,
): fc.Arbitrary<LevelRun> {
  return levels.chain((level) =>
    fc
      .oneof(
        arbGameActionSequence(level),
        fc
          .tuple(arbPurposefulPrefix(level), arbGameActionSequence(level, 10))
          .map(([prefix, tail]) => [...prefix, ...tail]),
      )
      .map((actions) => ({ level, actions })),
  );
}

/** A level plus a random reachable state (the fold of a random action sequence). */
export function arbReachableState(
  levels: fc.Arbitrary<LevelDescription> = arbGameLevel,
): fc.Arbitrary<{ level: LevelDescription; state: PlaythroughState }> {
  return arbLevelRun(levels).map(({ level, actions }) => ({
    level,
    state: foldActions(level, actions).final,
  }));
}
