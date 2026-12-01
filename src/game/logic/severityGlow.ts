// Glow strength by severity for ghosts, doors and wall clauses
// (Requirement 13.3, 13.4, 13.5). Pure.

import type { Severity } from "@/lib/types";

/** Emissive intensity per severity. Strictly increasing: Haunting < Curse < Killer. */
const GLOW: Record<Severity, number> = {
  Haunting: 0.4,
  Curse: 0.8,
  Killer: 1.4,
};

/** Killer glow pulse rate in pulses per second. Must stay at or below 1. */
export const KILLER_PULSE_HZ = 0.8;

export function severityGlow(severity: Severity): number {
  return GLOW[severity];
}

/** Only Killer findings pulse. */
export function isPulsing(severity: Severity): boolean {
  return severity === "Killer";
}
