// Opening line: one exact sentence per document type (Requirement 7.2).
// The empty/whitespace name case is Property 10.

import { describe, it, expect } from "vitest";
import { buildOpeningLine } from "@/game/logic/openingLine";

describe("buildOpeningLine", () => {
  const name = "Hollow Pines Apartments";

  it.each([
    ["lease", "Hollow Pines Apartments has left you a lease… and a few guests."],
    ["membership", "Hollow Pines Apartments has left you a membership agreement… and a few guests."],
    ["terms-of-service", "Hollow Pines Apartments has left you some terms of service… and a few guests."],
    ["employment", "Hollow Pines Apartments has left you a contract… and a few guests."],
    ["other", "Hollow Pines Apartments has left you a contract… and a few guests."],
  ] as const)("uses the right noun for %s", (documentType, expected) => {
    expect(buildOpeningLine(name, documentType)).toBe(expected);
  });

  it("uses Someone for an empty name", () => {
    expect(buildOpeningLine("", "lease")).toBe("Someone has left you a lease… and a few guests.");
  });
});
