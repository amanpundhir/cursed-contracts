// Property 10 (fine-print-manor): an empty or whitespace other-party name becomes "Someone".

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { buildOpeningLine } from "@/game/logic/openingLine";
import { DOCUMENT_TYPES } from "@/lib/types";

const NUM_RUNS = 100;

/** Strings made only of whitespace characters that String.prototype.trim removes (including ""). */
const arbWhitespace = fc
  .array(fc.constantFrom(" ", "\t", "\n", "\r", "\u00a0", "\u2003", "\u3000", "\ufeff"), {
    maxLength: 20,
  })
  .map((chars) => chars.join(""));

describe("Property 10: An empty or whitespace other-party name becomes \"Someone\"", () => {
  /** **Validates: Requirements 7.3** */
  it("starts with \"Someone has left you\" for any whitespace-only name", () => {
    fc.assert(
      fc.property(arbWhitespace, fc.constantFrom(...DOCUMENT_TYPES), (name, documentType) => {
        expect(buildOpeningLine(name, documentType).startsWith("Someone has left you")).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
