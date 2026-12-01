// Severity glow (Requirement 13.3, 13.4).

import { describe, it, expect } from "vitest";
import { isPulsing, KILLER_PULSE_HZ, severityGlow } from "@/game/logic/severityGlow";
import { SEVERITIES } from "@/lib/types";

describe("severityGlow", () => {
  it("strictly increases Haunting < Curse < Killer", () => {
    expect(severityGlow("Haunting")).toBeGreaterThan(0);
    expect(severityGlow("Haunting")).toBeLessThan(severityGlow("Curse"));
    expect(severityGlow("Curse")).toBeLessThan(severityGlow("Killer"));
  });

  it("pulses only for Killer", () => {
    expect(SEVERITIES.filter(isPulsing)).toEqual(["Killer"]);
  });

  it("pulses at most once per second", () => {
    expect(KILLER_PULSE_HZ).toBeGreaterThan(0);
    expect(KILLER_PULSE_HZ).toBeLessThanOrEqual(1);
  });
});
