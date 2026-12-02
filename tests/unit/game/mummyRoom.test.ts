// Mummy crypt costume (PC-horror Pass B; fine-print-manor Requirements 12.2,
// 12.3, 12.7, 13.2, 13.6, 22.1): the room rules every costume shares, the
// lights and their flicker, the drifting dust, the ghost's wraps and chain,
// and the triangle budget. Only the pure helpers are exercised; no component
// is rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  CHAIN_GAP,
  DUST_BASE_BRIGHTNESS,
  DUST_COUNT,
  FACE_VOID,
  GHOST_CHAIN,
  GHOST_PADLOCK,
  GHOST_WRAP_BANDS,
  LID_TOP,
  MUMMY_SAG_CHAIN,
  ROOM_LINK,
  TORCH_FLICKER_DEPTH,
  WRAP_SEGMENTS,
  wrapGap,
  bodySection,
  chainEdgeEmissive,
  chainLinks,
  dustBounds,
  dustMotes,
  dustPosition,
  ghostBackZAt,
  ghostChainLinks,
  ghostTailAnchor,
  inDustKeepOut,
  linkPitch,
  moteBrightness,
  mummyChains,
  mummyCostume,
  mummyFeatureTriangles,
  mummyLightSpots,
  mummyPlacements,
  mummyPropBoxes,
  mummyTriangleEstimate,
  shaftLightCone,
  torchFlicker,
  wrapEmissive,
  wrapRibbons,
  type LightCone,
} from "@/game/rooms/MummyRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { ROOM_PROP_TRIANGLE_BUDGET } from "@/game/rooms/roomGeometry";
import { GHOST_SHAPE, ghostFrontZAt, ghostHalfWidthAt } from "@/game/ghost/shape";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { checkRoomRules } from "./roomRules";

const L = ROOM_LAYOUT;

describe("the crypt's layout", () => {
  it("passes the shared room rules (inside the room, keep-outs clear, walkways, reach)", () => {
    checkRoomRules(L, mummyPropBoxes(L), mummyCostume.obstacles);
  });

  it("only lets the corner plinths and their urns into the wall-text band, beyond the last wall clause", () => {
    for (const b of mummyPropBoxes(L).filter((p) => p.allowInWallBand)) {
      expect(b.name, b.name).toMatch(/^(corner plinth|urn|urn lid) /);
      expect(b.maxZ, b.name).toBeLessThanOrEqual(-4.2);
    }
  });

  it("keeps both sarcophagi, effigies and straps included, below the wall-text band", () => {
    for (const b of mummyPropBoxes(L).filter((p) => /sarcophagus/.test(p.name))) {
      expect(b.maxY, b.name).toBeLessThan(L.wallTextMinY);
    }
    expect(LID_TOP).toBeLessThan(L.wallTextMinY);
  });

  it("hangs the chain across the vault above the wraith's circle (never below 3.2 m)", () => {
    const sag = mummyChains(L).find((c) => c.name === "chain across the vault");
    expect(sag).toBeDefined();
    const lowest = Math.min(...sag!.links.map((l) => l.position[1]));
    expect(lowest).toBeCloseTo(MUMMY_SAG_CHAIN.y - MUMMY_SAG_CHAIN.sag, 1);
    expect(lowest - (ROOM_LINK.radius * ROOM_LINK.stretch + ROOM_LINK.tube)).toBeGreaterThanOrEqual(3.2);
  });

  it("dresses the room as a crypt: full-height stone walls, stone floor", () => {
    expect(mummyCostume.surfaces.wainscot).toBeNull();
    expect(mummyCostume.surfaces.wall.texture).toBe("old_stone_wall");
    expect(mummyCostume.surfaces.floor.texture).toBe("old_stone_wall");
    expect(mummyCostume.ambientDrone).toBe("mummy");
  });

  it("is the same on every visit", () => {
    expect(mummyPlacements(L)).toEqual(mummyPlacements(L));
  });
});

describe("chains", () => {
  it("spaces links one pitch apart along the path", () => {
    const links = chainLinks([[0, 1, 0], [1, 1, 0]], ROOM_LINK, () => new Vector3(0, 1, 0));
    const pitch = linkPitch(ROOM_LINK);
    expect(links.length).toBe(Math.floor(1 / pitch));
    for (let i = 1; i < links.length; i++) {
      expect(links[i].position[0] - links[i - 1].position[0]).toBeCloseTo(pitch, 6);
    }
  });
});

describe("lights and flicker", () => {
  it("uses at most three lights on High and fewer on Low, with the pale shaft on both", () => {
    const high = mummyLightSpots("High");
    const low = mummyLightSpots("Low");
    expect(high.length).toBeLessThanOrEqual(3);
    expect(low.length).toBeLessThan(high.length);
    expect(high.filter((s) => s.kind === "shaft")).toHaveLength(1);
    expect(low.filter((s) => s.kind === "shaft")).toHaveLength(1);
    for (const s of high) expect(s.intensity).toBeLessThanOrEqual(10);
  });

  it("is exactly 1 when steady, and only ever dims otherwise", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(torchFlicker(t, 1.3, true)).toBe(1);
    const values = Array.from({ length: 900 }, (_, i) => torchFlicker(i / 60, 2.1, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1 - TORCH_FLICKER_DEPTH - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + 1e-12);
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});

describe("crypt dust", () => {
  it("uses fewer motes on Low", () => {
    expect(DUST_COUNT.Low).toBeLessThan(DUST_COUNT.High);
    expect(dustMotes(DUST_COUNT.High, L)).toHaveLength(DUST_COUNT.High);
  });

  it("is the same on every visit", () => {
    expect(dustMotes(50, L)).toEqual(dustMotes(50, L));
  });

  it("stays in the room and out of the lines of sight to the text at any time", () => {
    const b = dustBounds(L);
    const motes = dustMotes(DUST_COUNT.High, L);
    for (const t of [0, 1.7, 13, 95.5, 600]) {
      for (const m of motes) {
        const [x, y, z] = dustPosition(m, t, L);
        expect(y).toBeGreaterThanOrEqual(b.minY);
        expect(y).toBeLessThanOrEqual(b.maxY);
        expect(Math.abs(x)).toBeLessThan(L.width / 2);
        expect(Math.abs(z)).toBeLessThan(L.depth / 2);
        expect(inDustKeepOut(x, z)).toBe(false);
      }
    }
  });

  it("drifts over time and wraps back to the top", () => {
    const [m] = dustMotes(1, L);
    expect(dustPosition(m, 2, L)).not.toEqual(dustPosition(m, 0, L));
    const b = dustBounds(L);
    const cycle = (b.maxY - b.minY) / m.speed;
    expect(dustPosition(m, cycle, L)[1]).toBeCloseTo(dustPosition(m, 0, L)[1], 6);
  });

  it("lights up in the flashlight's cone and in the pale shaft, and is faint elsewhere", () => {
    const beam: LightCone = { position: [0, 1.7, 1.3], direction: [0, 0, -1], cosAngle: Math.cos(0.37) };
    const shaft = shaftLightCone();
    const inBeam = moteBrightness([0, 1.7, -1], beam, shaft);
    const dark = moteBrightness([3, 0.5, 3], beam, shaft);
    expect(dark).toBeCloseTo(DUST_BASE_BRIGHTNESS, 6);
    expect(inBeam).toBeGreaterThan(dark * 5);
    // On the shaft's axis, halfway down.
    const [sx, sy, sz] = shaft.position;
    const [dx, dy, dz] = shaft.direction;
    expect(moteBrightness([sx + dx * 2, sy + dy * 2, sz + dz * 2], null, shaft)).toBeGreaterThan(DUST_BASE_BRIGHTNESS * 5);
  });
});

describe("the ghost's wraps", () => {
  const ribbons = wrapRibbons(GHOST_WRAP_BANDS, WRAP_SEGMENTS.High);
  const vertex = (i: number) => [ribbons.positions[i * 3], ribbons.positions[i * 3 + 1], ribbons.positions[i * 3 + 2]] as const;

  it("leaves both pinpoint eyes uncovered", () => {
    // Around each eye glint (radius 0.01) keep a clear window: ±0.05 m across, ±0.03 m up and down.
    const eyeBottom = GHOST_SHAPE.eyeY - 0.03;
    const eyeTop = GHOST_SHAPE.eyeY + 0.03;
    const tri = ribbons.indices;
    for (let t = 0; t < tri.length; t += 3) {
      const vs = [vertex(tri[t]), vertex(tri[t + 1]), vertex(tri[t + 2])];
      if (vs.every(([, , z]) => z < 0)) continue; // behind the head
      if (vs.every(([x]) => Math.abs(x) > GHOST_SHAPE.eyeSpacing + 0.05)) continue; // off to the side
      const lo = Math.min(...vs.map(([, y]) => y));
      const hi = Math.max(...vs.map(([, y]) => y));
      expect(hi < eyeBottom || lo > eyeTop, `wrap triangle at y ${lo.toFixed(3)}…${hi.toFixed(3)}`).toBe(true);
    }
  });

  it("gags the mouth, in front of the face void", () => {
    const gagIndex = GHOST_WRAP_BANDS.findIndex((b) => b.y === GHOST_SHAPE.mouth[1]);
    expect(gagIndex).toBeGreaterThanOrEqual(0);
    const [first, count] = ribbons.bands[gagIndex];
    // The front-centre vertex of the gag (theta 0, middle row) sits in front of the void and the mouth.
    const front = Math.max(...Array.from({ length: count }, (_, k) => vertex(first + k)[2]));
    expect(front).toBeGreaterThan(FACE_VOID.z + FACE_VOID.halfZ * 0.85);
    expect(front).toBeGreaterThan(GHOST_SHAPE.mouth[2]);
  });

  it("hugs the body: every vertex sits just outside the measured outline, never far from it", () => {
    GHOST_WRAP_BANDS.forEach((band, bi) => {
      const sec = bodySection(band.y, wrapGap(bi), band.face);
      const [first, count] = ribbons.bands[bi];
      for (let k = 0; k < count; k++) {
        const [x, , z] = vertex(first + k);
        expect(Math.abs(x)).toBeLessThanOrEqual(sec.halfWidth * 1.005 + 1e-9);
        expect(z).toBeLessThanOrEqual(sec.front + 0.003);
        expect(z).toBeGreaterThanOrEqual(sec.back - 0.003);
      }
      // And the band reaches the outline at the front and the sides.
      const xs = Array.from({ length: count }, (_, k) => Math.abs(vertex(first + k)[0]));
      expect(Math.max(...xs)).toBeGreaterThan(ghostHalfWidthAt(band.y));
    });
  });

  it("never crosses the hands and book (1.05 … 1.37 m), and every band is on the body's height", () => {
    GHOST_WRAP_BANDS.forEach((b, bi) => {
      const sec = bodySection(b.y, wrapGap(bi), b.face);
      const reach = b.height / 2 * 1.2 + Math.abs(b.slopeX) * sec.halfWidth + Math.abs(b.slopeZ) * (sec.front - sec.back) / 2;
      expect(b.y + reach < 1.05 || b.y - reach > 1.37, `band at ${b.y}`).toBe(true);
      expect(b.y + reach).toBeLessThan(GHOST_SHAPE.height);
    });
  });

  it("hangs the loose end from the lowest wrap, on the front of the robe", () => {
    const { position } = ghostTailAnchor();
    expect(position[2]).toBeGreaterThan(0);
    expect(position[1]).toBeGreaterThan(0.3);
  });

  it("keeps the linen glow steady when not pulsing and in range when pulsing", () => {
    const glow = 1.4;
    expect(wrapEmissive(glow, false, 0)).toBe(wrapEmissive(glow, false, 3.3));
    const steady = wrapEmissive(glow, false, 0);
    for (let i = 0; i < 100; i++) {
      const v = wrapEmissive(glow, true, i / 20);
      expect(v).toBeGreaterThanOrEqual(0.015 + 0.04 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(steady + 1e-9);
    }
    // Stronger with severity.
    expect(wrapEmissive(0.4, false, 0)).toBeLessThan(wrapEmissive(0.8, false, 0));
  });
});

describe("the ghost's chain and padlock", () => {
  const links = ghostChainLinks();

  it("winds round the body, just outside it", () => {
    expect(links.length).toBeGreaterThanOrEqual(25);
    for (const l of links) {
      const [x, y, z] = l.position;
      expect(y).toBeGreaterThanOrEqual(GHOST_CHAIN.yEnd - 0.01);
      expect(y).toBeLessThanOrEqual(GHOST_CHAIN.yStart + 0.01);
      expect(Math.abs(x)).toBeLessThanOrEqual(ghostHalfWidthAt(y) + CHAIN_GAP + 0.01);
      expect(z).toBeLessThanOrEqual(ghostFrontZAt(y) + CHAIN_GAP + 0.01);
      expect(z).toBeGreaterThanOrEqual(ghostBackZAt(y) - CHAIN_GAP - 0.01);
    }
    // It goes all the way round: links on the front, the back and both sides.
    expect(links.some((l) => l.position[2] > 0.05)).toBe(true);
    expect(links.some((l) => l.position[2] < -0.2)).toBe(true);
    expect(links.some((l) => l.position[0] > 0.25)).toBe(true);
    expect(links.some((l) => l.position[0] < -0.25)).toBe(true);
  });

  it("crosses the front only above or below the hands and book", () => {
    for (const l of links) {
      const [x, y, z] = l.position;
      if (z > 0.05 && Math.abs(x) < 0.2) expect(y < 1.05 || y > 1.37, `front link at y ${y.toFixed(2)}`).toBe(true);
    }
  });

  it("hangs the padlock in front of the robe, below the chain's end", () => {
    const [x, y, z] = GHOST_PADLOCK.position;
    expect(z).toBeGreaterThan(0);
    expect(y).toBeLessThan(GHOST_CHAIN.yEnd);
    expect(Math.abs(x)).toBeLessThan(ghostHalfWidthAt(y) + 0.1);
  });

  it("keeps the edge glint steady when not pulsing, and pulses at the Killer rate when pulsing", () => {
    const glow = 1.4;
    expect(chainEdgeEmissive(glow, false, 0)).toBe(chainEdgeEmissive(glow, false, 7.1));
    const max = chainEdgeEmissive(glow, false, 0);
    const period = 1 / KILLER_PULSE_HZ;
    for (let i = 0; i < 100; i++) {
      const t = i / 25;
      const v = chainEdgeEmissive(glow, true, t);
      expect(v).toBeGreaterThanOrEqual(0.05 + 0.25 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(max + 1e-9);
      expect(chainEdgeEmissive(glow, true, t + period)).toBeCloseTo(v, 9);
    }
  });
});

describe("triangle budget", () => {
  it("stays under the room prop budget", () => {
    expect(mummyTriangleEstimate(L)).toBeLessThanOrEqual(ROOM_PROP_TRIANGLE_BUDGET);
  });

  it("keeps the ghost feature to about 4,000 triangles, fewer on Low", () => {
    expect(mummyFeatureTriangles("High")).toBeLessThanOrEqual(4_000);
    expect(mummyFeatureTriangles("Low")).toBeLessThan(mummyFeatureTriangles("High"));
  });
});
