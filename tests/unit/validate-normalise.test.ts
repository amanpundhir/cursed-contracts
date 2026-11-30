import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { normalise, buildNormToOrig } from "../../src/analysis/validate";

const samples = [
  "hello world foo",
  "  hello   world\t\tfoo\n\nbar  ",
  "line one\nline two\r\n  line three",
  "\u00A0lead\u00A0\u00A0mid\u2003end\u00A0",
  "a",
  "",
  "   \n\t ",
];

describe("normalise", () => {
  it("collapses multiple spaces", () => {
    expect(normalise("a    b")).toBe("a b");
  });
  it("collapses tabs", () => {
    expect(normalise("a\t\tb")).toBe("a b");
  });
  it("collapses newlines", () => {
    expect(normalise("a\n\nb\r\nc")).toBe("a b c");
  });
  it("collapses mixed whitespace", () => {
    expect(normalise("a \t\n b")).toBe("a b");
  });
  it("trims leading and trailing whitespace", () => {
    expect(normalise("  \n a b \t ")).toBe("a b");
  });
  it("handles NBSP and Unicode spaces", () => {
    expect(normalise("\u00A0a\u00A0\u00A0b\u2003c\u00A0")).toBe("a b c");
  });
});

describe("buildNormToOrig", () => {
  it("maps a simple three-word example", () => {
    const original = "ab  cd\t\tef";
    const norm = normalise(original);
    expect(norm).toBe("ab cd ef");
    const map = buildNormToOrig(original);
    expect(map).toEqual([0, 1, 2, 4, 5, 6, 8, 9]);
    for (let i = 0; i < norm.length; i++) {
      if (norm[i] === " ") expect(/\s/.test(original[map[i]])).toBe(true);
      else expect(original[map[i]]).toBe(norm[i]);
    }
  });

  it("length matches normalise with leading/trailing whitespace", () => {
    for (const s of ["  a b", "a b  ", "\n\t a  b \n", "\u00A0x\u00A0"]) {
      expect(buildNormToOrig(s).length).toBe(normalise(s).length);
    }
  });

  it("returns empty array for empty and whitespace-only strings", () => {
    expect(buildNormToOrig("")).toEqual([]);
    expect(buildNormToOrig("  \n\t ")).toEqual([]);
    expect(normalise("  \n\t ")).toBe("");
  });

  it("handles NBSP and multi-line text", () => {
    const s = "\u00A0Pay\u00A0\u00A0now\n\n  or\r\nelse ";
    expect(buildNormToOrig(s).length).toBe(normalise(s).length);
    expect(normalise(s)).toBe("Pay now or else");
  });

  it("maps every normalised index to the right original character", () => {
    for (const original of samples) {
      const norm = normalise(original);
      const map = buildNormToOrig(original);
      expect(map.length).toBe(norm.length);
      for (let i = 0; i < norm.length; i++) {
        if (norm[i] === " ") expect(/\s/.test(original[map[i]])).toBe(true);
        else expect(original[map[i]]).toBe(norm[i]);
      }
    }
  });

  it("property: length and character correspondence hold for any string", () => {
    const piece = fc.constantFrom("a", "b", "Z", " ", "\t", "\n", "\u00A0", "\u2003", "é");
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (parts) => {
        const original = parts.join("");
        const norm = normalise(original);
        const map = buildNormToOrig(original);
        if (map.length !== norm.length) return false;
        return [...Array(norm.length).keys()].every((i) =>
          norm[i] === " "
            ? /\s/.test(original[map[i]])
            : original[map[i]] === norm[i],
        );
      }),
    );
  });
});
