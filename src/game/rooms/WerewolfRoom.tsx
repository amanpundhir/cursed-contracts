// Werewolf costume: a moonlit library where decorative words on an open book
// rearrange, lit by moonlight in the Werewolf Monster_Colour; the ghost's
// feature is a wolf silhouette (Requirements 12.3, 12.8, 12.9, 13.2, 22.4).
//
// Clause text is never touched here. The wall clauses, the boss parchment and
// the HUD are drawn by the shell and the HUD exactly as quoted. The book shows
// only the fixed WEREWOLF_WORDS list (werewolfWords.ts), and only those words
// move.
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance at
// z = +depth/2, the player looks towards -z. The shell owns the ghost spot
// (0, 0, -3), the parchment (1.6, 1.5, -2.0), the choice plaques (about
// x ±1.75, y 0.6–1.0, z -1.7) and six wall-clause planes on the side walls
// (x ±3.97, z 3.2 … -4.2, y 1.05–2.55). Props keep clear of all of them:
//
// - Three tall bookcases stand against the back wall (z -5 … -4.65), where
//   there are no clause planes, and stop at |x| 3.45, outside the side walls'
//   keep-clear strip. Between the left two is a tall arched window with the
//   full moon behind the glass.
// - Low bookcases (top at y 0.82, under the wall-text band) stand against the
//   side walls under the middle and far clause planes.
// - The lectern with the open book stands at (-2.1, -2.95), left of the ghost,
//   outside its clear circle and behind the plaques, turned to face the
//   encounter viewpoint. Everything stays out of the camera's glide corridor.
//
// Performance: the books and the wooden parts are two InstancedMeshes (about
// 800 book spines), about 11k triangles in total. No shadows.
//
// Disposal: geometry and materials are declared in JSX, so React Three Fiber
// disposes them. The book's CanvasTexture is created here (passed as a `map`,
// so R3F does not own it) and is disposed in the effect cleanup on unmount.

import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Object3D,
  Quaternion,
  SRGBColorSpace,
  Shape,
  Vector3,
  type InstancedMesh,
  type MeshStandardMaterial,
  type SpotLight,
} from "three";
import { blend, type HexColour } from "@/lib/theme";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import NoBloom from "@/game/effects/NoBloom";
import { resolveBodyFontStack } from "@/game/text/drawClause";
import { ROWS_PER_PAGE, arrangeWords, mulberry32, shuffleStep, type WordSpot } from "@/game/rooms/werewolfWords";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, Vec3 } from "@/game/rooms/costume";

// ── Pure placement data (unit tested) ────────────────────────────────

/** One box-shaped part (a book spine, a shelf board…): centre, size and colour, in the room frame. */
export interface Box {
  readonly position: Vec3;
  readonly size: Vec3;
  readonly colour: HexColour;
}

/** Tall bookcase sizes. `boards` are the shelf-board centre heights; books stand on each one. */
export const WEREWOLF_CASE = {
  depth: 0.35,
  height: 3.3,
  boards: [0.06, 0.58, 1.1, 1.62, 2.14, 2.66],
  topBoardY: 3.18,
  board: 0.03,
  side: 0.04,
  back: 0.02,
} as const;

/** The tall bookcases on the back wall, by x range. The window is in the gap at x -2.65 … -1.35. */
export const WEREWOLF_BACK_CASES: readonly { readonly x0: number; readonly x1: number }[] = [
  { x0: -3.45, x1: -2.65 },
  { x0: -1.35, x1: 1.35 },
  { x0: 1.45, x1: 3.45 },
];

/** Low bookcases against the side walls (top under the wall-text band), centred at these z. */
export const WEREWOLF_LOW_CASE = {
  depth: 0.38,
  height: 0.82,
  length: 1.8,
  zs: [-0.5, -3.1],
  boards: [0.04, 0.42],
  board: 0.03,
} as const;

/** The tall arched window on the back wall: centre x, width, sill and the arch's centre height. */
export const WEREWOLF_WINDOW = { x: -2.0, width: 1.0, sillY: 1.1, archY: 3.0 } as const;
/** The full moon behind the glass, a little left of the centre mullion. */
export const WEREWOLF_MOON = { x: -2.2, y: 2.72, radius: 0.27 } as const;

/**
 * The lectern: floor position, height of its sloped top, the slope (radians,
 * the near edge lower) and `reach`, the largest horizontal distance of any of
 * its parts (the open book) from (x, z).
 */
export const WEREWOLF_LECTERN = { x: -2.1, z: -2.95, topY: 1.05, tilt: 0.42, reach: 0.53 } as const;
/**
 * Where the camera rests for the encounter, in x/z (camera/viewpoints.ts):
 * the lectern turns to face it so the book reads.
 */
const ENCOUNTER_VIEW_XZ = [0.3, 0.35] as const;
export const WEREWOLF_LECTERN_YAW = Math.atan2(
  ENCOUNTER_VIEW_XZ[0] - WEREWOLF_LECTERN.x,
  ENCOUNTER_VIEW_XZ[1] - WEREWOLF_LECTERN.z,
);

/** Open book (two-page spread) size on the lectern, in metres. */
const SPREAD = { width: 0.82, depth: 0.56 } as const;

const SPINE_COLOURS: readonly HexColour[] = [
  "#5A2626",
  "#26443A",
  "#2E3354",
  "#5A4628",
  "#46304A",
  "#6B5A44",
  "#2A3A44",
  "#3F3F3F",
  "#704C2C",
];
const CASE_WOOD: HexColour = "#3A281C";
const CASE_BACK: HexColour = "#1E1510";

export interface WerewolfPlacements {
  /** Bookcase frames, backs and shelf boards. */
  wood: Box[];
  /** Book spines. */
  books: Box[];
}

/** Fills one shelf with books from `from` to `to` along its length; `place` turns (along, size) into a Box. */
function fillShelf(
  rand: () => number,
  from: number,
  to: number,
  minH: number,
  maxH: number,
  place: (along: number, thickness: number, height: number, depth: number, colour: HexColour) => Box,
  out: Box[],
): void {
  let at = from;
  for (;;) {
    if (rand() < 0.07) at += 0.05 + rand() * 0.15; // a gap on the shelf
    const thickness = 0.03 + rand() * 0.035;
    if (at + thickness > to) return;
    const height = minH + rand() * (maxH - minH);
    const depth = 0.17 + rand() * 0.07;
    const colour = SPINE_COLOURS[Math.floor(rand() * SPINE_COLOURS.length)];
    out.push(place(at + thickness / 2, thickness, height, depth, colour));
    at += thickness + 0.002;
  }
}

/** All prop boxes for the library. Pure and deterministic; depends only on the layout. */
export function werewolfPlacements(layout: RoomLayout): WerewolfPlacements {
  const rand = mulberry32(0x5f3759df);
  const wood: Box[] = [];
  const books: Box[] = [];
  const backZ = -layout.depth / 2;
  const halfW = layout.width / 2;

  // Tall cases on the back wall.
  const c = WEREWOLF_CASE;
  const shelfGap = c.boards[1] - c.boards[0];
  for (const { x0, x1 } of WEREWOLF_BACK_CASES) {
    const w = x1 - x0;
    const cx = (x0 + x1) / 2;
    const midZ = backZ + c.depth / 2;
    wood.push({ position: [cx, c.height / 2, backZ + c.back / 2], size: [w, c.height, c.back], colour: CASE_BACK });
    wood.push({ position: [x0 + c.side / 2, c.height / 2, midZ], size: [c.side, c.height, c.depth], colour: CASE_WOOD });
    wood.push({ position: [x1 - c.side / 2, c.height / 2, midZ], size: [c.side, c.height, c.depth], colour: CASE_WOOD });
    for (const y of [...c.boards, c.topBoardY]) {
      wood.push({
        position: [cx, y, midZ + c.back / 2],
        size: [w - 2 * c.side, c.board, c.depth - c.back],
        colour: CASE_WOOD,
      });
    }
    // Crown moulding on top.
    wood.push({ position: [cx, c.height - 0.03, backZ + (c.depth + 0.03) / 2], size: [w + 0.06, 0.06, c.depth + 0.03], colour: CASE_WOOD });
    for (const by of c.boards) {
      const baseY = by + c.board / 2;
      fillShelf(
        rand,
        x0 + c.side + 0.01,
        x1 - c.side - 0.01,
        shelfGap * 0.5,
        shelfGap - c.board - 0.05,
        (along, t, h, d, colour) => ({
          position: [along, baseY + h / 2, backZ + c.back + 0.01 + d / 2 + rand() * 0.04],
          size: [t, h, d],
          colour,
        }),
        books,
      );
    }
  }

  // Low cases against the side walls.
  const lc = WEREWOLF_LOW_CASE;
  for (const sign of [-1, 1] as const) {
    const cx = sign * (halfW - lc.depth / 2);
    for (const zc of lc.zs) {
      const z0 = zc - lc.length / 2;
      const z1 = zc + lc.length / 2;
      wood.push({ position: [sign * (halfW - 0.01), lc.height / 2, zc], size: [0.02, lc.height, lc.length], colour: CASE_BACK });
      wood.push({ position: [cx, lc.height / 2, z0 + 0.02], size: [lc.depth, lc.height, 0.04], colour: CASE_WOOD });
      wood.push({ position: [cx, lc.height / 2, z1 - 0.02], size: [lc.depth, lc.height, 0.04], colour: CASE_WOOD });
      for (const y of lc.boards) {
        wood.push({ position: [cx, y, zc], size: [lc.depth - 0.02, lc.board, lc.length - 0.08], colour: CASE_WOOD });
      }
      wood.push({ position: [cx, lc.height - 0.02, zc], size: [lc.depth, 0.04, lc.length + 0.04], colour: CASE_WOOD });
      for (const by of lc.boards) {
        const baseY = by + lc.board / 2;
        fillShelf(
          rand,
          z0 + 0.05,
          z1 - 0.05,
          0.2,
          0.3,
          (along, t, h, d, colour) => ({
            position: [sign * (halfW - 0.03 - d / 2 - rand() * 0.03), baseY + h / 2, along],
            size: [d, h, t],
            colour,
          }),
          books,
        );
      }
    }
  }

  return { wood, books };
}

/** One room light: a spot (the moon through the window) or a point (dim fill). */
export interface MoonLightSpot {
  readonly kind: "spot" | "point";
  readonly position: Vec3;
  /** Where a spot points. */
  readonly target?: Vec3;
  readonly intensity: number;
  readonly distance: number;
}

const MOON_SPOT: Omit<MoonLightSpot, "intensity"> = {
  kind: "spot",
  position: [WEREWOLF_WINDOW.x, 3.0, -4.75],
  target: [-1.1, 0, -1.8],
  distance: 11,
};

/**
 * The room's lights. "High": the moon spot through the window, a dim silver
 * fill from above and a faint glow at the window (3 lights). "Low": the moon
 * spot only, a little brighter. Intensities are physical (candela, decay 2).
 */
export function werewolfLightSpots(quality: Quality): readonly MoonLightSpot[] {
  if (quality === "Low") return [{ ...MOON_SPOT, intensity: 46 }];
  return [
    { ...MOON_SPOT, intensity: 38 },
    { kind: "point", position: [0.6, 3.3, -1.0], intensity: 4.5, distance: 9 },
    { kind: "point", position: [WEREWOLF_WINDOW.x, 2.4, -4.55], intensity: 2.2, distance: 3.5 },
  ];
}

/** Dim silver fill so the room reads outside the moonbeam. Low has fewer lights, so a little more fill. */
export function werewolfFillIntensity(quality: Quality): number {
  return quality === "Low" ? 0.6 : 0.42;
}

/** Largest dip in the moonlight as a cloud drifts past, as a fraction (−14 %). */
export const MOON_DRIFT_DEPTH = 0.14;

/**
 * Brightness multiplier for the moonlight at `timeSec`: a slow, smooth dip as
 * clouds drift past (period about 18 s, no steps, so no flashes), within
 * [1 − MOON_DRIFT_DEPTH, 1]. Exactly 1 when `steady` (reduced scares or reduced motion).
 */
export function moonDrift(timeSec: number, steady: boolean): number {
  if (steady) return 1;
  const s = 0.5 + 0.5 * Math.sin((timeSec * 2 * Math.PI) / 18);
  return 1 - MOON_DRIFT_DEPTH * s * s;
}

/**
 * Emissive intensity of the wolf ears and snout. Steady at `0.3 + 0.5 * glow`;
 * when `pulsing` (a Killer with reduced motion off) it swells at
 * KILLER_PULSE_HZ between 75 % and 100 % of the glow part, with the body.
 */
export function wolfEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.3 + 0.5 * g;
}

/** Wolf ears in the ghost's local frame: half spacing, cone size and outward tilt. */
export const WOLF_EAR = { halfSpacing: 0.21, radius: 0.1, height: 0.26, tilt: 0.28 } as const;
/** Height of the head surface above an ear's x, so the ear base sinks a few cm into the head. */
export const WOLF_EAR_Y =
  GHOST_SHAPE.headCentre[1] +
  Math.sqrt(GHOST_SHAPE.headRadius ** 2 - WOLF_EAR.halfSpacing ** 2) +
  WOLF_EAR.height / 2 -
  0.04;
/**
 * Snout: a cone between the eyes and the mouth, pointing forward and
 * `droop` radians down (so it reads as a muzzle, not a button nose), tip above the mouth.
 */
export const WOLF_SNOUT = { y: 1.67, radius: 0.07, length: 0.22, droop: 0.6 } as const;
/**
 * Flat howling-wolf silhouette (its true shape) rising behind the ghost's
 * right shoulder, snout to the sky: centre and scale (the outline is about
 * 1.3 units tall). Its top stays under the encounter view's upper edge.
 */
export const WOLF_SILHOUETTE = { x: 0.5, y: 2.05, z: -0.3, scale: 0.75 } as const;

/** Outline of a howling wolf's head and neck in profile, snout up and to the right. Closed, no teeth. */
const WOLF_OUTLINE: readonly (readonly [number, number])[] = [
  // Neck and chest.
  [-0.25, -0.5],
  [0.2, -0.5],
  [0.18, -0.25],
  [0.22, -0.05],
  // Underside of the jaw up to the lower jaw tip, a small open-mouth notch (howling), the nose.
  [0.32, 0.12],
  [0.45, 0.3],
  [0.55, 0.45],
  [0.5, 0.47],
  [0.45, 0.43],
  [0.56, 0.55],
  [0.54, 0.6],
  // Bridge of the muzzle back to the brow, one pointed ear, the back of the skull and the mane.
  [0.4, 0.55],
  [0.25, 0.5],
  [0.15, 0.5],
  [0.08, 0.56],
  [0.04, 0.78],
  [-0.08, 0.55],
  [-0.16, 0.48],
  [-0.24, 0.36],
  [-0.3, 0.2],
  [-0.36, 0.0],
  [-0.34, -0.25],
];

// ── The open book's canvas ───────────────────────────────────────────

const BOOK_PX_W = 1024;
const BOOK_PX_H = 700;
const PAGE_MARGIN_X = 52;
const PAGE_MARGIN_Y = 58;
const WORD_FONT_PX = 66;
const PAGE_LIGHT = "#E2D9C2";
const PAGE_DARK = "#B9AE94";
const INK = "#2A2030";
const RULE = "rgba(60, 48, 36, 0.16)";
const MAX_ANISOTROPY = 8;

interface WordBookTexture {
  texture: CanvasTexture;
  /** Paints these word spots and flags the texture for upload. */
  paint(spots: readonly WordSpot[]): void;
  /** Paints the last spots again (after the page fonts load). */
  repaint(): void;
  dispose(): void;
}

function paintSpread(ctx: CanvasRenderingContext2D, spots: readonly WordSpot[], fontFamily: string): void {
  const w = BOOK_PX_W;
  const h = BOOK_PX_H;
  const pageW = w / 2;
  ctx.clearRect(0, 0, w, h);
  for (let p = 0; p < 2; p += 1) {
    const x0 = p * pageW;
    // Each page darkens towards the gutter (the spine in the middle).
    const g = ctx.createLinearGradient(x0, 0, x0 + pageW, 0);
    g.addColorStop(0, p === 0 ? PAGE_LIGHT : PAGE_DARK);
    g.addColorStop(p === 0 ? 0.8 : 0.2, PAGE_LIGHT);
    g.addColorStop(1, p === 0 ? PAGE_DARK : PAGE_LIGHT);
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, pageW, h);
  }
  // Gutter line.
  ctx.fillStyle = "rgba(40, 30, 20, 0.35)";
  ctx.fillRect(pageW - 2, 0, 4, h);

  const rowH = (h - 2 * PAGE_MARGIN_Y) / ROWS_PER_PAGE;
  const innerW = pageW - 2 * PAGE_MARGIN_X;
  ctx.fillStyle = RULE;
  for (let p = 0; p < 2; p += 1) {
    for (let r = 0; r < ROWS_PER_PAGE; r += 1) {
      const y = PAGE_MARGIN_Y + (r + 1) * rowH - rowH * 0.22;
      ctx.fillRect(p * pageW + PAGE_MARGIN_X, y, innerW, 2);
    }
  }

  ctx.font = `italic 700 ${WORD_FONT_PX}px ${fontFamily}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = INK;
  for (const s of spots) {
    const wordW = ctx.measureText(s.word).width;
    const x = s.page * pageW + PAGE_MARGIN_X + s.indent * Math.max(0, innerW - wordW);
    const y = PAGE_MARGIN_Y + (s.row + 1) * rowH - rowH * 0.3;
    ctx.fillText(s.word, x, y);
  }
}

function createWordBookTexture(maxAnisotropy: number): WordBookTexture {
  const canvas = document.createElement("canvas");
  canvas.width = BOOK_PX_W;
  canvas.height = BOOK_PX_H;
  const ctx = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = Math.min(MAX_ANISOTROPY, Math.max(1, maxAnisotropy));
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  let last: readonly WordSpot[] = [];
  const paint = (spots: readonly WordSpot[]) => {
    last = spots;
    if (!ctx) return; // No 2D context: the pages stay blank (they are decoration only).
    paintSpread(ctx, spots, resolveBodyFontStack());
    texture.needsUpdate = true;
  };
  return {
    texture,
    paint,
    repaint: () => paint(last),
    dispose: () => texture.dispose(),
  };
}

// ── Components ───────────────────────────────────────────────────────

/** Keeps the latest value in a ref, so useFrame reads live settings every frame. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** One InstancedMesh of unit boxes, scaled, placed and coloured per Box. */
function InstancedBoxes({ boxes, roughness, name }: { boxes: readonly Box[]; roughness: number; name: string }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    const colour = new Color();
    boxes.forEach((b, i) => {
      position.set(b.position[0], b.position[1], b.position[2]);
      scale.set(b.size[0], b.size[1], b.size[2]);
      mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
      mesh.setColorAt(i, colour.set(b.colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boxes]);
  return (
    <instancedMesh name={name} ref={ref} args={[undefined, undefined, boxes.length]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#ffffff" roughness={roughness} metalness={0} />
    </instancedMesh>
  );
}

/**
 * The open book's two-page spread. The decorative words rearrange every
 * WORD_SHUFFLE_PERIOD_SEC (a repaint only when the step changes); under
 * reduced motion they stay still in their original order and never repaint.
 */
function WordSpread({ seed, colour, reducedMotion }: { seed: number; colour: HexColour; reducedMotion: boolean }) {
  const maxAnisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy());
  const book = useMemo(() => createWordBookTexture(maxAnisotropy), [maxAnisotropy]);
  const live = useLatest(reducedMotion);
  /** The arrangement on the pages: a step number, or -1 for the still (reduced-motion) order. */
  const shown = useRef<number | null>(null);

  useLayoutEffect(() => {
    let alive = true;
    // Paint now so the pages are never blank, then again once the page fonts load.
    book.paint(arrangeWords(0, seed, live.current));
    shown.current = live.current ? -1 : 0;
    document.fonts?.ready.then(
      () => {
        if (alive) book.repaint();
      },
      () => undefined,
    );
    return () => {
      alive = false; // A late fonts.ready must not paint a disposed texture.
      book.dispose();
    };
  }, [book, seed, live]);

  useFrame(({ clock }) => {
    const still = live.current;
    const key = still ? -1 : shuffleStep(clock.elapsedTime);
    if (key === shown.current) return;
    shown.current = key;
    book.paint(arrangeWords(Math.max(0, key), seed, still));
  });

  return (
    <NoBloom>
      <mesh name="werewolf-book-pages" rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[SPREAD.width, SPREAD.depth]} />
        <meshStandardMaterial
          map={book.texture}
          emissiveMap={book.texture}
          emissive={colour}
          emissiveIntensity={0.28}
          roughness={0.95}
          metalness={0}
        />
      </mesh>
    </NoBloom>
  );
}

const LECTERN_WOOD: HexColour = "#33231A";
const LEATHER: HexColour = "#3B1E1A";
const PAGE_EDGE: HexColour = "#B8AE96";
const IRON: HexColour = "#2A2D33";
const NIGHT_SKY: HexColour = "#0C1424";

function Lectern({ colour, reducedMotion }: { colour: HexColour; reducedMotion: boolean }) {
  const L = WEREWOLF_LECTERN;
  return (
    <group name="werewolf-lectern" position={[L.x, 0, L.z]} rotation={[0, WEREWOLF_LECTERN_YAW, 0]}>
      <mesh position={[0, 0.025, 0]}>
        <boxGeometry args={[0.5, 0.05, 0.42]} />
        <meshStandardMaterial color={LECTERN_WOOD} roughness={0.85} />
      </mesh>
      <mesh position={[0, L.topY / 2, -0.05]}>
        <boxGeometry args={[0.1, L.topY - 0.05, 0.1]} />
        <meshStandardMaterial color={LECTERN_WOOD} roughness={0.85} />
      </mesh>
      {/* Sloped top: a positive turn about x lowers the near (+z) edge towards the reader. */}
      <group position={[0, L.topY, 0]} rotation={[L.tilt, 0, 0]}>
        <mesh>
          <boxGeometry args={[0.7, 0.03, 0.5]} />
          <meshStandardMaterial color={LECTERN_WOOD} roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.025, 0]}>
          <boxGeometry args={[SPREAD.width + 0.04, 0.02, SPREAD.depth + 0.04]} />
          <meshStandardMaterial color={LEATHER} roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.045, 0]}>
          <boxGeometry args={[SPREAD.width, 0.025, SPREAD.depth]} />
          <meshStandardMaterial color={PAGE_EDGE} roughness={0.95} />
        </mesh>
        <group position={[0, 0.059, 0]}>
          <WordSpread seed={7} colour={colour} reducedMotion={reducedMotion} />
        </group>
      </group>
    </group>
  );
}

/** The arched window on the back wall: night sky, the full moon behind the glass, frame and mullions. */
function MoonWindow({ colour }: { colour: HexColour }) {
  const W = WEREWOLF_WINDOW;
  const M = WEREWOLF_MOON;
  const z = -5;
  const r = W.width / 2;
  const rectH = W.archY - W.sillY;
  const rectY = (W.sillY + W.archY) / 2;
  const moonColour = blend(colour, "#FFFFFF", 0.45);
  const glass = blend(colour, NIGHT_SKY, 0.25);
  return (
    <group name="werewolf-window">
      {/* Night sky (unfogged, so it stays deep blue rather than fog grey). */}
      <mesh position={[W.x, rectY, z + 0.004]}>
        <planeGeometry args={[W.width, rectH]} />
        <meshBasicMaterial color={NIGHT_SKY} fog={false} />
      </mesh>
      <mesh position={[W.x, W.archY, z + 0.004]}>
        <circleGeometry args={[r, 16, 0, Math.PI]} />
        <meshBasicMaterial color={NIGHT_SKY} fog={false} />
      </mesh>
      {/* The full moon: flat, unlit and not tone mapped, so the bloom gives it a halo. */}
      <mesh position={[M.x, M.y, z + 0.01]}>
        <circleGeometry args={[M.radius, 28]} />
        <meshBasicMaterial color={moonColour} toneMapped={false} fog={false} />
      </mesh>
      {/* Glass: a faint cold sheen in front of the moon. */}
      <mesh position={[W.x, rectY, z + 0.03]}>
        <planeGeometry args={[W.width, rectH]} />
        <meshBasicMaterial color={glass} transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <mesh position={[W.x, W.archY, z + 0.03]}>
        <circleGeometry args={[r, 16, 0, Math.PI]} />
        <meshBasicMaterial color={glass} transparent opacity={0.12} depthWrite={false} />
      </mesh>
      {/* Frame: two jambs, the arch, a deep sill; mullions: one upright and two cross bars. */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[W.x + s * (r + 0.035), rectY, z + 0.05]}>
          <boxGeometry args={[0.07, rectH, 0.1]} />
          <meshStandardMaterial color={IRON} roughness={0.7} metalness={0.4} />
        </mesh>
      ))}
      <mesh position={[W.x, W.archY, z + 0.05]}>
        <torusGeometry args={[r + 0.035, 0.035, 4, 14, Math.PI]} />
        <meshStandardMaterial color={IRON} roughness={0.7} metalness={0.4} />
      </mesh>
      <mesh position={[W.x, W.sillY - 0.035, z + 0.09]}>
        <boxGeometry args={[W.width + 0.24, 0.07, 0.18]} />
        <meshStandardMaterial color={LECTERN_WOOD} roughness={0.85} />
      </mesh>
      <mesh position={[W.x, (W.sillY + W.archY + r) / 2, z + 0.05]}>
        <boxGeometry args={[0.035, W.archY + r - W.sillY, 0.05]} />
        <meshStandardMaterial color={IRON} roughness={0.7} metalness={0.4} />
      </mesh>
      {[1.75, 2.42].map((y) => (
        <mesh key={y} position={[W.x, y, z + 0.05]}>
          <boxGeometry args={[W.width, 0.03, 0.05]} />
          <meshStandardMaterial color={IRON} roughness={0.7} metalness={0.4} />
        </mesh>
      ))}
    </group>
  );
}

/** A faint shaft of moonlight from the window down to the lectern (additive, never brighter than a veil). */
function MoonBeam({ colour }: { colour: HexColour }) {
  const { position, quaternion, length } = useMemo(() => {
    const top = new Vector3(WEREWOLF_WINDOW.x, 2.3, -4.9);
    const bottom = new Vector3(-2.2, 0, -2.75);
    const dir = top.clone().sub(bottom);
    const len = dir.length();
    return {
      position: bottom.clone().add(top).multiplyScalar(0.5),
      quaternion: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize()),
      length: len,
    };
  }, []);
  return (
    <mesh name="werewolf-moonbeam" position={position} quaternion={quaternion}>
      <cylinderGeometry args={[0.3, 0.45, length, 10, 1, true]} />
      <meshBasicMaterial
        color={colour}
        transparent
        opacity={0.018}
        fog={false}
        blending={AdditiveBlending}
        depthWrite={false}
        side={DoubleSide}
      />
    </mesh>
  );
}

function WerewolfProps({ colour, layout, reducedMotion }: RoomCostumeContext) {
  const p = useMemo(() => werewolfPlacements(layout), [layout]);
  return (
    <group name="werewolf-props">
      <InstancedBoxes name="werewolf-wood" boxes={p.wood} roughness={0.85} />
      <InstancedBoxes name="werewolf-books" boxes={p.books} roughness={0.8} />
      <MoonWindow colour={colour} />
      <MoonBeam colour={colour} />
      <Lectern colour={colour} reducedMotion={reducedMotion} />
    </group>
  );
}

/** The moon's spotlight through the window; dims slowly as clouds pass, steady while `steady`. */
function MoonSpot({ spot, colour, steady }: { spot: MoonLightSpot; colour: HexColour; steady: boolean }) {
  const ref = useRef<SpotLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const steadyRef = useLatest(steady);
  useFrame(({ clock }) => {
    if (ref.current !== null) ref.current.intensity = spot.intensity * moonDrift(clock.elapsedTime, steadyRef.current);
  });
  const t = spot.target ?? [0, 0, 0];
  return (
    <>
      <primitive object={target} position={[t[0], t[1], t[2]]} />
      <spotLight
        ref={ref}
        color={colour}
        target={target}
        intensity={spot.intensity}
        distance={spot.distance}
        decay={2}
        angle={0.62}
        penumbra={0.75}
        position={spot.position as [number, number, number]}
      />
    </>
  );
}

function FillLight({ spot, colour }: { spot: MoonLightSpot; colour: HexColour }) {
  return (
    <pointLight
      color={colour}
      intensity={spot.intensity}
      distance={spot.distance}
      decay={2}
      position={spot.position as [number, number, number]}
    />
  );
}

function WerewolfLighting({ colour, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const spots = werewolfLightSpots(quality);
  const steady = reducedScares || reducedMotion;
  return (
    <group name="werewolf-lighting">
      <ambientLight color={colour} intensity={werewolfFillIntensity(quality)} />
      {spots.map((spot) =>
        spot.kind === "spot" ? (
          <MoonSpot key={`${quality}-moon`} spot={spot} colour={colour} steady={steady} />
        ) : (
          <FillLight key={`${quality}-${spot.position.join(",")}`} spot={spot} colour={colour} />
        ),
      )}
    </group>
  );
}

/**
 * Wolf silhouette: pointed ears on the head, a short snout and a flat howling
 * wolf's head rising behind the ghost like its true shape. Transparent, so the
 * Ghost can fade it; mouth closed on the snout, no teeth (PG-13).
 */
function WerewolfGhostFeature({ colour, glow, pulsing }: RoomCostumeContext) {
  const leftEar = useRef<MeshStandardMaterial>(null);
  const rightEar = useRef<MeshStandardMaterial>(null);
  const snout = useRef<MeshStandardMaterial>(null);
  const live = useLatest({ glow, pulsing });
  useFrame(({ clock }) => {
    const intensity = wolfEmissive(live.current.glow, live.current.pulsing, clock.elapsedTime);
    if (leftEar.current !== null) leftEar.current.emissiveIntensity = intensity;
    if (rightEar.current !== null) rightEar.current.emissiveIntensity = intensity;
    if (snout.current !== null) snout.current.emissiveIntensity = intensity;
  });
  const shape = useMemo(() => {
    const s = new Shape();
    WOLF_OUTLINE.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
    s.closePath();
    return s;
  }, []);
  const start = wolfEmissive(glow, false, 0);
  const E = WOLF_EAR;
  const S = WOLF_SNOUT;
  const W = WOLF_SILHOUETTE;
  const snoutZ = Math.sqrt(GHOST_SHAPE.headRadius ** 2 - (S.y - GHOST_SHAPE.headCentre[1]) ** 2) + S.length / 2 - 0.05;
  const featureMaterial = (ref: RefObject<MeshStandardMaterial | null>) => (
    <meshStandardMaterial
      ref={ref}
      color={colour}
      emissive={colour}
      emissiveIntensity={start}
      roughness={0.5}
      transparent
      opacity={0.8}
      depthWrite={false}
    />
  );
  return (
    <group name="werewolf-wolf">
      {/* Ears: four-sided cones, tilted outwards (a positive turn about z leans +y towards -x). */}
      {(
        [
          { s: -1, ref: leftEar },
          { s: 1, ref: rightEar },
        ] as const
      ).map(({ s, ref }) => (
        <mesh key={s} position={[s * E.halfSpacing, WOLF_EAR_Y, -0.03]} rotation={[0, 0, -s * E.tilt]}>
          <coneGeometry args={[E.radius, E.height, 4]} />
          {featureMaterial(ref)}
        </mesh>
      ))}
      {/* Snout: a quarter turn about x points the cone at the player (+z); `droop` tips it down. Small dark nose at the tip. */}
      <mesh position={[0, S.y, snoutZ]} rotation={[Math.PI / 2 + S.droop, 0, 0]}>
        <coneGeometry args={[S.radius, S.length, 6]} />
        {featureMaterial(snout)}
      </mesh>
      <mesh position={[0, S.y - Math.sin(S.droop) * (S.length / 2 - 0.01), snoutZ + Math.cos(S.droop) * (S.length / 2 - 0.01)]}>
        <sphereGeometry args={[0.028, 8, 6]} />
        <meshBasicMaterial color="#0B0B10" transparent opacity={0.9} depthWrite={false} />
      </mesh>
      {/* The howling wolf behind the head. */}
      <mesh position={[W.x, W.y, W.z]} scale={W.scale}>
        <shapeGeometry args={[shape]} />
        <meshBasicMaterial color={colour} transparent opacity={0.4} depthWrite={false} side={DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}

export const werewolfCostume: RoomCostume = {
  monsterType: "Werewolf",
  Props: WerewolfProps,
  Lighting: WerewolfLighting,
  GhostFeature: WerewolfGhostFeature,
  ambientDrone: "werewolf",
};
