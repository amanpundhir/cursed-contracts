import { describe, expect, it } from "vitest";
import { MAX_FINDINGS, normalise, validate } from "@/analysis/validate";
import type { Severity } from "@/lib/types";

// Zero-padded numbers keep every sentence unique and never a substring of another.
const sentence = (i: number): string =>
  `Clause number ${String(i).padStart(2, "0")} requires the tenant to pay a fee.`;

const DOC = Array.from({ length: 40 }, (_, i) => sentence(i)).join(" ");

function raw(i: number, severity: string): Record<string, unknown> {
  return {
    quote: sentence(i),
    monsterType: "Vampire",
    severity,
    explanation: "It costs you money.",
    whoItHurts: "The tenant.",
    rewrites: ["Remove the fee.", "Cap the fee at a small amount."],
    curseLine: "Pay, mortal!",
  };
}

/** Build raw findings from [clauseIndex, severity] pairs, in the given order. */
function build(pairs: Array<[number, Severity]>): Record<string, unknown>[] {
  return pairs.map(([i, s]) => raw(i, s));
}

const quotesOf = (r: { accepted: { quote: string }[] }): string[] =>
  r.accepted.map((f) => f.quote);

describe("validate: severity sort and 25-finding cap (Req 6.12)", () => {
  it("exports the cap as 25", () => {
    expect(MAX_FINDINGS).toBe(25);
  });

  it("(a) 30 interleaved findings: keeps 10 Killer, 10 Curse, first 5 Haunting", () => {
    const cycle: Severity[] = ["Haunting", "Curse", "Killer"];
    // i = 0..29 -> severity cycles, so the input is fully interleaved.
    const pairs = Array.from({ length: 30 }, (_, i): [number, Severity] => [
      i,
      cycle[i % 3],
    ]);
    const result = validate(build(pairs), DOC);

    const ids = (sev: Severity) =>
      pairs.filter(([, s]) => s === sev).map(([i]) => sentence(i));
    const expected = [
      ...ids("Killer"),
      ...ids("Curse"),
      ...ids("Haunting").slice(0, 5),
    ];
    expect(result.accepted).toHaveLength(25);
    expect(quotesOf(result)).toEqual(expected);
    expect(result.accepted.filter((f) => f.severity === "Killer")).toHaveLength(10);
    expect(result.accepted.filter((f) => f.severity === "Curse")).toHaveLength(10);
    expect(result.accepted.filter((f) => f.severity === "Haunting")).toHaveLength(5);
    expect(result.rejected).toHaveLength(0);
  });

  it("(b) 35 findings (15 Killer, 15 Curse, 5 Haunting): all Haunting truncated away", () => {
    const pairs: Array<[number, Severity]> = [];
    for (let i = 0; i < 35; i++) {
      const sev: Severity = i < 5 ? "Haunting" : i % 2 === 0 ? "Killer" : "Curse";
      pairs.push([i, sev]);
    }
    // i=5..34: 30 items alternating Curse (odd) / Killer (even) = 15 each.
    const result = validate(build(pairs), DOC);

    const ids = (sev: Severity) =>
      pairs.filter(([, s]) => s === sev).map(([i]) => sentence(i));
    expect(ids("Killer")).toHaveLength(15);
    expect(ids("Curse")).toHaveLength(15);
    expect(ids("Haunting")).toHaveLength(5);

    expect(result.accepted).toHaveLength(25);
    expect(quotesOf(result)).toEqual([...ids("Killer"), ...ids("Curse").slice(0, 10)]);
    expect(result.accepted.some((f) => f.severity === "Haunting")).toBe(false);
  });

  it("keeps all findings when there are fewer than 25, sorted by severity", () => {
    const result = validate(
      build([
        [0, "Haunting"],
        [1, "Killer"],
        [2, "Curse"],
        [3, "Haunting"],
        [4, "Killer"],
      ]),
      DOC,
    );
    expect(result.accepted.map((f) => f.severity)).toEqual([
      "Killer",
      "Killer",
      "Curse",
      "Haunting",
      "Haunting",
    ]);
  });

  it("is stable: insertion order is preserved inside each severity tier", () => {
    const result = validate(
      build([
        [9, "Curse"],
        [3, "Killer"],
        [7, "Curse"],
        [1, "Killer"],
        [5, "Haunting"],
        [2, "Haunting"],
      ]),
      DOC,
    );
    expect(quotesOf(result)).toEqual(
      [3, 1, 9, 7, 5, 2].map(sentence),
    );
  });

  it("boundary: exactly 25 are all kept, 26 drops only the last (lowest) one", () => {
    const make = (n: number) =>
      build(Array.from({ length: n }, (_, i): [number, Severity] => [i, "Curse"]));

    const at25 = validate(make(25), DOC);
    expect(at25.accepted).toHaveLength(25);

    const at26 = validate(make(26), DOC);
    expect(at26.accepted).toHaveLength(25);
    expect(quotesOf(at26)).toEqual(Array.from({ length: 25 }, (_, i) => sentence(i)));
  });

  it("26 findings where the last is Killer: the Killer is kept, a Haunting is dropped", () => {
    const pairs = Array.from({ length: 25 }, (_, i): [number, Severity] => [i, "Haunting"]);
    pairs.push([25, "Killer"]);
    const result = validate(build(pairs), DOC);
    expect(result.accepted).toHaveLength(25);
    expect(result.accepted[0].quote).toBe(sentence(25));
    expect(result.accepted[0].severity).toBe("Killer");
    expect(quotesOf(result)).not.toContain(sentence(24));
  });

  it("returns an empty list for zero findings", () => {
    expect(validate([], DOC)).toEqual({ accepted: [], rejected: [] });
  });

  it("rejected findings do not count toward the cap, and the cap adds no rejections", () => {
    const valid = build(Array.from({ length: 30 }, (_, i): [number, Severity] => [i, "Curse"]));
    const bad = [
      { ...raw(31, "Curse"), quote: "This sentence is not in the document at all." },
      { ...raw(32, "Nonsense") },
      null,
    ];
    const withBad = validate([...bad.slice(0, 1), ...valid.slice(0, 10), ...bad.slice(1), ...valid.slice(10)], DOC);
    expect(withBad.accepted).toHaveLength(25);
    expect(withBad.rejected.map((r) => r.reason)).toEqual([
      "quote-not-found",
      "unknown-severity",
      "missing-fields",
    ]);

    const withoutBad = validate(valid, DOC);
    expect(withoutBad.accepted).toHaveLength(25);
    expect(withoutBad.rejected).toHaveLength(0);
  });

  it("positions of kept findings still round-trip to their quotes", () => {
    const cycle: Severity[] = ["Haunting", "Curse", "Killer"];
    const pairs = Array.from({ length: 30 }, (_, i): [number, Severity] => [i, cycle[i % 3]]);
    const result = validate(build(pairs), DOC);
    expect(result.accepted).toHaveLength(25);
    for (const f of result.accepted) {
      expect(normalise(DOC.slice(f.startIndex, f.endIndex))).toBe(normalise(f.quote));
    }
  });
});
