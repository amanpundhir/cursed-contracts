"use client";

// Fog: linear distance fog in the page background colour, so far shapes fade
// into the dark instead of ending at a hard edge (Requirement 10.1). The
// distances per Beat live in atmosphere.ts. A Beat without fog (the sunrise
// beats) mounts nothing, and R3F puts scene.fog back to null.
//
// A new Beat with different distances rebuilds the THREE.Fog (new `args`);
// materials keep their compiled shaders, since the fog type stays the same.

import { DARK_THEME } from "@/lib/theme";
import { fogFor } from "@/game/effects/atmosphere";
import type { Beat } from "@/game/state/playthrough";

export interface FogProps {
  beat: Beat;
}

export default function Fog({ beat }: FogProps) {
  const fog = fogFor(beat);
  if (fog === null) return null;
  return <fog attach="fog" args={[DARK_THEME.page, fog.near, fog.far]} />;
}
