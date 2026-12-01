// Finding lists with Finding_Key collisions, for the findFindingIndex tests.
// The shared arbFindings gives every finding a unique quote, so on its own it
// never exercises "smallest index" or "same quote, different position".
import fc from "fast-check";
import type { Finding } from "@/lib/types";
import { arbFindings } from "../arbitraries/level";

type Derivation = {
  source: number;
  kind: "duplicate" | "sameQuoteMoved" | "samePositionNewQuote";
  shift: number;
};

const arbDerivation: fc.Arbitrary<Derivation> = fc.record({
  source: fc.nat(),
  kind: fc.constantFrom("duplicate", "sameQuoteMoved", "samePositionNewQuote"),
  shift: fc.integer({ min: 1, max: 1_000 }),
});

function derive(base: Finding[], d: Derivation, i: number): Finding {
  const src = base[d.source % base.length];
  switch (d.kind) {
    case "duplicate":
      // Identical Finding_Key; another field differs so it is a distinct entry.
      return { ...src, explanation: `${src.explanation} (dup ${i})` };
    case "sameQuoteMoved":
      return {
        ...src,
        startIndex: src.startIndex + d.shift,
        endIndex: src.endIndex + d.shift,
      };
    case "samePositionNewQuote":
      return { ...src, quote: `${src.quote} variant ${i}` };
  }
}

/**
 * 0 to 35 findings: arbFindings plus up to 10 entries derived from them that
 * share a quote at a different position, share a position with a new quote,
 * or duplicate a Finding_Key exactly. Shuffled so duplicates land anywhere.
 */
export const arbCollidingFindings: fc.Arbitrary<Finding[]> = arbFindings.chain(
  (base) => {
    if (base.length === 0) return fc.constant<Finding[]>([]);
    return fc
      .array(arbDerivation, { maxLength: 10 })
      .map((ds) => [...base, ...ds.map((d, i) => derive(base, d, i))])
      .chain((list) => fc.shuffledSubarray(list, { minLength: list.length }));
  },
);
