"use client";

// ExitScene: leaving Fine Print Manor (Requirements 17.1, 17.3, 22.3).
//
// - The FrontDoor (variant "exit"): the house front at night, the door
//   already wide open and the entrance hall lit behind it.
// - The camera (EXIT_VIEWPOINT, driven by GuidedCamera) backs out of the
//   doorway and down the path, still facing the house.
// - Every Following_Ghost (a boss the player let be in this playthrough, from
//   followingGhostRooms) comes down the hall after the player, one after
//   another, floats out through the doorway and settles beside the path
//   (exitGhosts.ts). Banished bosses, skipped rooms and rooms never visited
//   have no ghost here. No ghost to follow: the doorway stays empty.
// - The door swings shut behind the last ghost (one creak, through the
//   FrontDoor's sound prop). Under reduced motion it stays open, and the
//   ghosts are at their spots from the first frame with no drift.
// No stinger and no flicker: each ghost fades in with the Ghost's gentle rise.
//
// GameRoot ends the run after PART_BUDGET.exit (15 s); this scene only draws.
// Geometry and materials are declarative JSX, so R3F disposes them when the
// Scene unmounts this subtree (it is keyed "exit"). Per-frame motion runs on
// refs; React state changes at most once per ghost (when it is released) and
// once for the door.

import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import type { LevelDescription, RoomPlan } from "@/lib/types";
import Ghost from "@/game/ghost/Ghost";
import FrontDoor from "@/game/hallway/FrontDoor";
import {
  EXIT_GHOST_FADE_SEC,
  EXIT_GHOST_MAX,
  EXIT_GHOST_SCALE,
  exitDoorCloseSec,
  exitGhostPath,
  exitGhostStartSec,
} from "@/game/hallway/exitGhosts";
import { followingGhostRooms } from "@/game/hallway/hallwayPlaces";
import type { Quality } from "@/game/rooms/costume";
import { buildCostumeContext, costumeFor } from "@/game/rooms/costumes";
import type { PlaythroughState } from "@/game/state/playthrough";
import { SILENT_SOUND, type GameSound } from "@/game/sound/GameSound";

export interface ExitSceneProps {
  level: LevelDescription;
  state: PlaythroughState;
  reducedMotion: boolean;
  reducedScares: boolean;
  quality: Quality;
  /** Plays the door's creak when it swings shut. Default: silent. */
  sound?: GameSound;
}

/** A long pause (tab switch) must not make the ghosts jump. */
const MAX_DELTA_SEC = 0.1;

/** How many of `count` ghosts have been released `t` seconds into the Exit. */
function releasedCount(count: number, t: number, reducedMotion: boolean): number {
  let n = 0;
  for (let i = 0; i < count; i++) if (exitGhostPath(i, t, reducedMotion).released) n = i + 1;
  return n;
}

export default function ExitScene({
  level,
  state,
  reducedMotion,
  reducedScares,
  quality,
  sound = SILENT_SOUND,
}: ExitSceneProps) {
  const following = useMemo(
    () => followingGhostRooms(state.choices, level.rooms.length).slice(0, EXIT_GHOST_MAX),
    [state.choices, level.rooms.length],
  );
  const count = following.length;

  const elapsedRef = useRef(0);
  const ghostRefs = useRef<(Group | null)[]>([]);
  const [released, setReleased] = useState(() => releasedCount(count, 0, reducedMotion));
  const [doorOpen, setDoorOpen] = useState(true);
  // Mirrors of the state above, so useFrame sets each at most once.
  const releasedRef = useRef(released);
  const doorOpenRef = useRef(doorOpen);

  useFrame((_, delta) => {
    elapsedRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const t = elapsedRef.current;

    const n = releasedCount(count, t, reducedMotion);
    if (n > releasedRef.current) {
      releasedRef.current = n;
      setReleased(n);
    }

    for (let i = 0; i < count; i++) {
      const group = ghostRefs.current[i];
      if (!group) continue;
      const pose = exitGhostPath(i, t, reducedMotion);
      group.position.set(...pose.position);
      group.rotation.set(0, pose.yaw, 0);
    }

    const closeAt = exitDoorCloseSec(count, reducedMotion);
    if (doorOpenRef.current && closeAt !== null && t >= closeAt) {
      doorOpenRef.current = false;
      setDoorOpen(false);
    }
  });

  return (
    <group name="exit">
      <FrontDoor
        variant="exit"
        open={doorOpen}
        reducedMotion={reducedMotion}
        reducedScares={reducedScares}
        sound={sound}
      />
      {following.slice(0, released).map((roomIndex, i) => {
        const room = level.rooms[roomIndex];
        if (!room) return null;
        // Its pose at release; useFrame moves it from the next frame on.
        const pose = exitGhostPath(i, exitGhostStartSec(i, reducedMotion), reducedMotion);
        return (
          <group
            key={roomIndex}
            ref={(g) => {
              ghostRefs.current[i] = g;
            }}
            name={`exit-ghost-${room.monsterType}`}
            position={[...pose.position]}
            rotation={[0, pose.yaw, 0]}
            scale={EXIT_GHOST_SCALE}
          >
            <ExitGhost room={room} reducedMotion={reducedMotion} quality={quality} />
          </group>
        );
      })}
    </group>
  );
}

interface ExitGhostProps {
  room: RoomPlan;
  reducedMotion: boolean;
  quality: Quality;
}

/**
 * One let-be Boss_Ghost in its Monster_Colour, with its costume's
 * GhostFeature. It uses the Ghost's "rising" phase as a gentle fade-in. The
 * context always sets reducedScares, because the Exit has no scares: the
 * Ghost then drifts up a little while fading in instead of rising from under
 * the floor. (Only the Ghost's rise and dissolve read that flag; no
 * GhostFeature does.) Once the fade is over, the "rising" pose is the plain
 * visible pose with the idle float and sway (off under reduced motion, where
 * the fade has length 0).
 */
function ExitGhost({ room, reducedMotion, quality }: ExitGhostProps) {
  const severity = room.bossFinding.severity;
  const ctx = useMemo(
    () => buildCostumeContext({ monsterType: room.monsterType, severity, reducedScares: true, reducedMotion, quality }),
    [room.monsterType, severity, reducedMotion, quality],
  );
  const { GhostFeature } = costumeFor(room.monsterType);
  return (
    <Ghost
      ctx={ctx}
      Feature={GhostFeature}
      phase="rising"
      phaseDurationSec={reducedMotion ? 0 : EXIT_GHOST_FADE_SEC}
    />
  );
}
