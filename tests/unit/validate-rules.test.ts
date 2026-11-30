import { describe, it, expect } from "vitest";
import { validate } from "../../src/analysis/validate";

const QUOTE = "The tenant shall pay a late fee of $50 per day";
const TEXT =
  "RENTAL AGREEMENT\n\nSection 4.\tThe tenant shall pay a late fee of $50 per day\nfor every day rent is overdue.\n\nSection 5. Pets are not allowed.";

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    quote: QUOTE,
    monsterType: "Vampire",
    severity: "Curse",
    explanation: "Late fees add up quickly.",
    whoItHurts: "The renter",
    rewrites: ["Cap the fee at $50 total.", "Add a 5-day grace period."],
    curseLine: "Your gold drains away...",
    ...overrides,
  };
}

function reasonOf(f: unknown): string | undefined {
  return validate([f], TEXT).rejected[0]?.reason;
}

describe("validate: accepted finding", () => {
  it("accepts a fully valid finding and computes positions", () => {
    const input = raw();
    const { accepted, rejected } = validate([input], TEXT);
    expect(rejected).toEqual([]);
    expect(accepted).toHaveLength(1);
    const f = accepted[0];
    expect(f.quote).toBe(QUOTE);
    expect(f.monsterType).toBe("Vampire");
    expect(f.startIndex).toBe(TEXT.indexOf(QUOTE));
    expect(f.endIndex).toBe(TEXT.indexOf(QUOTE) + QUOTE.length);
  });

  it("overwrites LLM-supplied positions", () => {
    const { accepted } = validate([raw({ startIndex: 999, endIndex: 1000 })], TEXT);
    expect(accepted[0].startIndex).toBe(TEXT.indexOf(QUOTE));
  });

  it("accepts easter-egg as a monster type", () => {
    expect(validate([raw({ monsterType: "easter-egg" })], TEXT).accepted).toHaveLength(1);
  });

  it("accepts 3 rewrites", () => {
    expect(validate([raw({ rewrites: ["a b", "c d", "e f"] })], TEXT).accepted).toHaveLength(1);
  });

  it("finds a quote whose whitespace differs from the document", () => {
    const q = "The tenant shall pay\na late fee of\t$50 per day";
    expect(validate([raw({ quote: q })], TEXT).accepted).toHaveLength(1);
  });
});

describe("validate: Rule 1 missing-fields", () => {
  it.each([null, 42, "text", [], undefined])("rejects non-object element %p", (el) => {
    const { accepted, rejected } = validate([el], TEXT);
    expect(accepted).toEqual([]);
    expect(rejected[0].reason).toBe("missing-fields");
    expect(rejected[0].quote).toBe("");
  });

  it.each(["quote", "monsterType", "severity", "explanation", "whoItHurts", "curseLine", "rewrites"])(
    "rejects when %s is absent",
    (field) => {
      const f = raw();
      delete f[field];
      expect(reasonOf(f)).toBe("missing-fields");
    },
  );

  it.each(["quote", "explanation", "whoItHurts", "curseLine", "monsterType", "severity"])(
    "rejects empty and whitespace-only %s",
    (field) => {
      expect(reasonOf(raw({ [field]: "" }))).toBe("missing-fields");
      expect(reasonOf(raw({ [field]: " \t\n " }))).toBe("missing-fields");
    },
  );

  it("rejects rewrites with 1 entry", () => {
    expect(reasonOf(raw({ rewrites: ["only one"] }))).toBe("missing-fields");
  });
  it("rejects rewrites with 4 entries", () => {
    expect(reasonOf(raw({ rewrites: ["a", "b", "c", "d"] }))).toBe("missing-fields");
  });
  it("rejects rewrites with a blank entry", () => {
    expect(reasonOf(raw({ rewrites: ["good one", "  "] }))).toBe("missing-fields");
  });
  it("rejects rewrites that is not an array", () => {
    expect(reasonOf(raw({ rewrites: "a, b" }))).toBe("missing-fields");
  });

  it("records the quote string when present", () => {
    const { rejected } = validate([raw({ explanation: "" })], TEXT);
    expect(rejected[0].quote).toBe(QUOTE);
  });

  it("does not throw on an element with a throwing getter", () => {
    const evil = {
      get quote(): string {
        throw new Error("boom");
      },
    };
    const { rejected } = validate([evil], TEXT);
    expect(rejected[0].reason).toBe("missing-fields");
  });
});

describe("validate: Rule 2 quote-too-short", () => {
  it("rejects a quote under 20 characters", () => {
    expect(reasonOf(raw({ quote: "late fee of $50" }))).toBe("quote-too-short");
  });
  it("rejects a quote under 4 words", () => {
    expect(reasonOf(raw({ quote: "Supercalifragilistic expialidocious thing" }))).toBe(
      "quote-too-short",
    );
  });
  it("measures length after normalising whitespace", () => {
    expect(reasonOf(raw({ quote: "a   b   c   d   e" }))).toBe("quote-too-short");
  });
});

describe("validate: Rule 3 quote-not-found", () => {
  it("rejects a quote that is not in the document", () => {
    expect(reasonOf(raw({ quote: "The landlord shall bake cookies every Friday" }))).toBe(
      "quote-not-found",
    );
  });
  it("is case sensitive (word for word)", () => {
    expect(reasonOf(raw({ quote: QUOTE.toUpperCase() }))).toBe("quote-not-found");
  });
});

describe("validate: Rules 4 and 5", () => {
  it("rejects an unknown monster type", () => {
    expect(reasonOf(raw({ monsterType: "Dragon" }))).toBe("unknown-type");
  });
  it("rejects an unknown severity", () => {
    expect(reasonOf(raw({ severity: "Catastrophe" }))).toBe("unknown-severity");
  });
});

describe("validate: rule order", () => {
  it("Rule 1 beats Rules 2-5", () => {
    expect(reasonOf(raw({ monsterType: "Dragon", curseLine: "" }))).toBe("missing-fields");
    expect(reasonOf(raw({ quote: "short", explanation: "" }))).toBe("missing-fields");
  });
  it("Rule 2 beats Rule 4", () => {
    expect(reasonOf(raw({ monsterType: "Dragon", quote: "too short here" }))).toBe(
      "quote-too-short",
    );
  });
  it("Rule 3 beats Rule 4", () => {
    expect(
      reasonOf(raw({ monsterType: "Dragon", quote: "The landlord shall bake cookies every Friday" })),
    ).toBe("quote-not-found");
  });
  it("Rule 4 beats Rule 5", () => {
    expect(reasonOf(raw({ monsterType: "Dragon", severity: "Catastrophe" }))).toBe("unknown-type");
  });
});

describe("validate: independence and robustness", () => {
  it("a bad finding does not stop a good one", () => {
    const bad = raw({ monsterType: "Dragon" });
    const good = raw();
    const { accepted, rejected } = validate([null, bad, good], TEXT);
    expect(accepted).toHaveLength(1);
    expect(rejected.map((r) => r.reason)).toEqual(["missing-fields", "unknown-type"]);
  });

  it("keeps the original object as rawFinding", () => {
    const bad = raw({ severity: "Nope" });
    const { rejected } = validate([bad], TEXT);
    expect(rejected[0].rawFinding).toBe(bad);
  });

  it("returns empty results when rawFindings is not an array", () => {
    expect(validate(null as unknown as unknown[], TEXT)).toEqual({ accepted: [], rejected: [] });
  });

  it("treats a non-string document as empty text", () => {
    const { accepted, rejected } = validate([raw()], undefined as unknown as string);
    expect(accepted).toEqual([]);
    expect(rejected[0].reason).toBe("quote-not-found");
  });
});
