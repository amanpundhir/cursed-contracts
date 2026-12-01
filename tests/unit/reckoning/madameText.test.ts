// Unit tests for the Madame Clause wording helpers in src/reckoning/madameText.ts.
// Requirements: 18.12, 21.3, 25.4, 28.5
import { describe, expect, it } from "vitest";
import { DISCLAIMER_LINE, MADAME_MAX_QUESTION_CHARS } from "@/lib/constants";
import {
  answerParagraphs,
  cardQuestion,
  cutWithEllipsis,
  rateLimitedMessage,
  starterQuestions,
  withDisclaimer,
} from "@/reckoning/madameText";

describe("starterQuestions", () => {
  it("uses the design wording and the other party's name", () => {
    expect(starterQuestions("Hollow Pines Property Management")).toEqual([
      "Rank the Killer clauses for me, worst first.",
      "What should I ask Hollow Pines Property Management before I sign?",
      "Which clause could cost me the most money?",
    ]);
  });

  it("falls back to 'the other party' when the name is blank", () => {
    expect(starterQuestions("   ")[1]).toBe("What should I ask the other party before I sign?");
  });
});

describe("cardQuestion", () => {
  it("follows the design template for a short quote", () => {
    expect(cardQuestion({ monsterType: "Vampire", quote: "Late fees compound." })).toBe(
      'Tell me about this Vampire clause: "Late fees compound.". What should I do about it?',
    );
  });

  it("names the easter egg", () => {
    expect(cardQuestion({ monsterType: "easter-egg", quote: "Your firstborn." })).toContain(
      "this Easter egg clause",
    );
  });

  it("cuts a long quote to 300 characters with an ellipsis and stays under 500", () => {
    const quote = "x".repeat(1000);
    const question = cardQuestion({ monsterType: "Werewolf", quote });
    const inner = question.slice(question.indexOf('"') + 1, question.lastIndexOf('"'));
    expect(inner).toHaveLength(300);
    expect(inner.endsWith("…")).toBe(true);
    expect(question.length).toBeLessThanOrEqual(MADAME_MAX_QUESTION_CHARS);
  });

  it("stays under 500 characters even for emoji-only quotes", () => {
    const question = cardQuestion({ monsterType: "Phantom", quote: "👁️".repeat(400) });
    expect(question.length).toBeLessThanOrEqual(MADAME_MAX_QUESTION_CHARS);
  });
});

describe("cutWithEllipsis", () => {
  it("leaves short text alone", () => {
    expect(cutWithEllipsis("abc", 3)).toBe("abc");
  });

  it("never splits a surrogate pair", () => {
    // "a😀b": the cut would fall inside the emoji.
    const cut = cutWithEllipsis("a😀bcd", 3);
    expect(cut).toBe("a…");
  });
});

describe("withDisclaimer", () => {
  it("keeps an answer that already has both phrases", () => {
    const answer = "I am NOT A LAWYER and this is Not Legal Advice.";
    expect(withDisclaimer(answer)).toBe(answer);
  });

  it("appends the Disclaimer_Line when a phrase is missing", () => {
    expect(withDisclaimer("Beware the late fee.")).toBe(`Beware the late fee.\n\n${DISCLAIMER_LINE}`);
    expect(withDisclaimer("")).toBe(DISCLAIMER_LINE);
  });
});

describe("answerParagraphs and rateLimitedMessage", () => {
  it("splits on line breaks and drops blank lines", () => {
    expect(answerParagraphs("One.\n\n  Two.\r\nThree.\n")).toEqual(["One.", "Two.", "Three."]);
  });

  it("states the wait in seconds, singular for 1", () => {
    expect(rateLimitedMessage(42)).toBe(
      "Patience, dearie. The crystal ball needs 42 seconds to cool. Please try again then.",
    );
    expect(rateLimitedMessage(1)).toContain("needs 1 second to cool");
  });
});
