"use client";

// NoBloom: keeps its children out of the bloom (see Effects.tsx).
//
// Bloom picks up bright pixels by luminance, but the readable surfaces are
// brighter than the ghosts: the boss parchment (near-white, unlit) has a
// luminance of about 0.8, while a blood-red Vampire ghost is about 0.2-0.3,
// because red counts for only 21 % of luminance. No threshold can bloom the
// ghost and spare the parchment, so the parchment and the plaques are wrapped
// in NoBloom instead and the bloom skips their pixels.
//
// Only opaque, depth-writing meshes can be excluded (the bloom compares
// depths to find their pixels). Outside a <Selection> (and on Low quality,
// where no composer runs) this is just a group.

import type { ReactNode } from "react";
import { Select } from "@react-three/postprocessing";

export default function NoBloom({ children }: { children: ReactNode }) {
  return <Select enabled>{children}</Select>;
}
