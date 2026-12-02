// Costume registry and costume context (fine-print-manor Requirements 12.2, 12.3).
// Importing the registry only evaluates the costume objects; no component is
// rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import { buildCostumeContext, COSTUMES, costumeFor, ROOM_LAYOUT, roomObstacles } from "@/game/rooms/costumes";
import { MANOR_TEXTURE_IDS } from "@/game/effects/assetIds";
import { isPulsing, severityGlow } from "@/game/logic/severityGlow";
import { DARK_THEME } from "@/lib/theme";
import { MONSTER_TYPES, SEVERITIES, type RoomMonsterType } from "@/lib/types";

const ROOM_TYPES = MONSTER_TYPES.filter((t): t is RoomMonsterType => t !== "easter-egg");

describe("costume registry", () => {
  it("has exactly the five room monster types", () => {
    expect(Object.keys(COSTUMES).sort()).toEqual([...ROOM_TYPES].sort());
    expect(ROOM_TYPES).toHaveLength(5);
  });

  it("gives each type its own costume, with the matching ambient drone and slot components", () => {
    for (const type of ROOM_TYPES) {
      const costume = costumeFor(type);
      expect(costume.monsterType).toBe(type);
      expect(costume.ambientDrone).toBe(type.toLowerCase());
      expect(typeof costume.Props).toBe("function");
      expect(typeof costume.Lighting).toBe("function");
      expect(typeof costume.GhostFeature).toBe("function");
    }
    expect(new Set(Object.values(COSTUMES)).size).toBe(5);
  });

  it("dresses every room in real CC0 texture sets and lists its walk-around props", () => {
    for (const type of ROOM_TYPES) {
      const { surfaces, obstacles } = costumeFor(type);
      for (const s of [surfaces.floor, surfaces.wall, surfaces.ceiling, surfaces.trim, surfaces.wainscot, surfaces.beams]) {
        if (s === null) continue;
        expect(MANOR_TEXTURE_IDS).toContain(s.texture);
        expect(s.tint).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
      expect(roomObstacles(type)).toBe(obstacles);
      for (const o of obstacles) {
        expect(o.minX).toBeLessThan(o.maxX);
        expect(o.minZ).toBeLessThan(o.maxZ);
      }
    }
  });
});

describe("buildCostumeContext", () => {
  it("uses the monster colour token, the severity glow and the comfort settings", () => {
    for (const monsterType of ROOM_TYPES) {
      for (const severity of SEVERITIES) {
        const ctx = buildCostumeContext({
          monsterType,
          severity,
          reducedScares: true,
          reducedMotion: false,
          quality: "Low",
        });
        expect(ctx.colour).toBe(DARK_THEME.monsters[monsterType]);
        expect(ctx.glow).toBe(severityGlow(severity));
        expect(ctx.pulsing).toBe(isPulsing(severity));
        expect(ctx.reducedScares).toBe(true);
        expect(ctx.quality).toBe("Low");
        expect(ctx.layout).toBe(ROOM_LAYOUT);
      }
    }
  });

  it("keeps a Killer glow steady under reduced motion", () => {
    const ctx = buildCostumeContext({
      monsterType: "Vampire",
      severity: "Killer",
      reducedScares: false,
      reducedMotion: true,
      quality: "High",
    });
    expect(ctx.pulsing).toBe(false);
    expect(ctx.reducedMotion).toBe(true);
  });
});
