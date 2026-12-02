// ACES tone mapping and the readable surfaces (PC-horror Pass A). On High
// quality the composer tone-maps the whole frame, readable parchment and
// plaques included, so every ink pair must keep 4.5:1 raw AND after ACES at
// MANOR_EXPOSURE. Pure module, node environment.
import { describe, expect, it } from "vitest";
import { MANOR_EXPOSURE, acesFilmic, acesFilmicHex, linearToSrgb, srgbToLinear } from "@/game/effects/toneMapping";
import {
  NAMEPLATE_BRASS_DARK,
  NAMEPLATE_BRASS_LIGHT,
  NAMEPLATE_INK,
} from "@/game/hallway/hallwayPlaces";
import {
  NOTICE_PAPER_DARK,
  NOTICE_PAPER_LIGHT,
  PARCHMENT_DARK,
  PARCHMENT_LIGHT,
  WALL_INK,
  WALL_NOTE_INK,
  inkColour,
} from "@/game/text/drawClause";
import { PLAQUE_INK, PLAQUE_SLATE_DARK, PLAQUE_SLATE_LIGHT } from "@/game/ghost/encounterLayout";
import { contrastRatio } from "@/lib/theme";
import { MONSTER_TYPES } from "@/lib/types";

const AA = 4.5;
const both = (ink: string, paper: string) => ({
  raw: contrastRatio(ink, paper),
  aces: contrastRatio(acesFilmicHex(ink as `#${string}`), acesFilmicHex(paper as `#${string}`)),
});

describe("acesFilmic", () => {
  it("matches three.js's fit: black stays black, bright values roll off below 1", () => {
    expect(acesFilmic([0, 0, 0])).toEqual([0, 0, 0].map(() => expect.closeTo(0, 3)));
    for (const c of acesFilmic([10, 10, 10])) expect(c).toBeLessThanOrEqual(1);
    const mid = acesFilmic([0.18, 0.18, 0.18], 1)[1];
    expect(mid).toBeGreaterThan(0.18);
    expect(mid).toBeLessThan(0.5);
  });

  it("is monotonic in brightness and exposure", () => {
    expect(acesFilmic([0.2, 0.2, 0.2])[0]).toBeLessThan(acesFilmic([0.4, 0.4, 0.4])[0]);
    expect(acesFilmic([0.2, 0.2, 0.2], 1)[0]).toBeLessThan(acesFilmic([0.2, 0.2, 0.2], 1.2)[0]);
  });

  it("round-trips the sRGB transfer functions", () => {
    for (const v of [0, 0.002, 0.04, 0.5, 1]) expect(linearToSrgb(srgbToLinear(v))).toBeCloseTo(v, 6);
  });

  it("uses a calibrated exposure between 1.05 and 1.15", () => {
    expect(MANOR_EXPOSURE).toBeGreaterThanOrEqual(1.05);
    expect(MANOR_EXPOSURE).toBeLessThanOrEqual(1.15);
  });
});

describe("readable surfaces keep 4.5:1 raw and after ACES", () => {
  it.each(MONSTER_TYPES.map((t) => [t]))("boss parchment ink for %s, on both paper stops", (type) => {
    for (const paper of [PARCHMENT_DARK, PARCHMENT_LIGHT]) {
      const r = both(inkColour(type, "parchment"), paper);
      expect(r.raw, `raw on ${paper}`).toBeGreaterThanOrEqual(AA);
      expect(r.aces, `ACES on ${paper}`).toBeGreaterThanOrEqual(AA);
    }
  });

  it("wall notice ink and note ink, on both paper stops", () => {
    for (const ink of [WALL_INK, WALL_NOTE_INK]) {
      for (const paper of [NOTICE_PAPER_DARK, NOTICE_PAPER_LIGHT]) {
        const r = both(ink, paper);
        expect(r.raw).toBeGreaterThanOrEqual(AA);
        expect(r.aces).toBeGreaterThanOrEqual(AA);
      }
    }
  });

  it("the engraved nameplate ink on both brass stops", () => {
    for (const brass of [NAMEPLATE_BRASS_DARK, NAMEPLATE_BRASS_LIGHT]) {
      const r = both(NAMEPLATE_INK, brass);
      expect(r.raw).toBeGreaterThanOrEqual(AA);
      expect(r.aces).toBeGreaterThanOrEqual(AA);
    }
  });

  it("the encounter's slate choice plaques, on both slate stops", () => {
    for (const slate of [PLAQUE_SLATE_LIGHT, PLAQUE_SLATE_DARK]) {
      const r = both(PLAQUE_INK, slate);
      expect(r.raw).toBeGreaterThanOrEqual(AA);
      expect(r.aces).toBeGreaterThanOrEqual(AA);
    }
  });
});
