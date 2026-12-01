// Unit tests for the Exorcism_Kit text builders (design §10, Exorcism_Kit).
// Validates: Requirements 20.1, 20.4, 20.5, 20.6, 20.11, 30.2, 30.3
import { describe, expect, it } from "vitest";
import {
  buildChecklist,
  buildKitItems,
  buildNegotiationEmail,
  collapseWhitespace,
  formatChecklist,
  formatRewriteList,
  type KitItem,
} from "@/reckoning/kit";
import type {
  Finding,
  LevelDescription,
  MonsterType,
  Severity,
} from "@/lib/types";

function finding(
  monsterType: MonsterType,
  severity: Severity,
  quote: string,
  rewrites: Finding["rewrites"] = [`${quote} (fair A)`, `${quote} (fair B)`],
): Finding {
  return {
    quote,
    startIndex: 0,
    endIndex: quote.length,
    monsterType,
    severity,
    explanation: "Explanation.",
    whoItHurts: "You.",
    rewrites,
    curseLine: "A theatrical line.",
  };
}

function level(
  allFindings: Finding[],
  overrides: Partial<LevelDescription> = {},
): LevelDescription {
  return {
    documentTitle: "Tenancy Agreement",
    documentType: "lease",
    otherPartyName: "Acme Lettings",
    path: allFindings.length === 0 ? "sunrise" : "haunted-house",
    curseScore: 0,
    verdict: "Safe to sign",
    rooms: [],
    hallwayFindings: [],
    allFindings,
    estimatedDurationSec: 60,
    ...overrides,
  };
}

const GENERAL = [
  "Get every agreed change written into the final document before you sign.",
  "Keep a signed copy of the final version for your records.",
  "Ask about anything you don't understand, and keep the answer in writing.",
];

const TYPE_ITEMS = {
  Vampire:
    "Ask for a full list of fees, deposits and penalties, and the total you could pay.",
  Zombie:
    "Confirm how to cancel, how much notice is needed, and whether it renews automatically.",
  Phantom:
    "Ask what personal data is collected, who it is shared with, and how to opt out.",
  Mummy:
    "Ask whether you keep the right to go to court, and what you are liable for.",
  Werewolf: "Ask that any change to the terms needs your written agreement.",
};

describe("collapseWhitespace", () => {
  it("turns whitespace runs into single spaces and trims", () => {
    expect(collapseWhitespace("  a\n\tb   c \r\n")).toBe("a b c");
  });
});

describe("buildKitItems", () => {
  const findings = [
    finding("Vampire", "Killer", "Late fee of\n  $50 per day.", [
      "Late fee of $5.",
      "No late fee.\n\tAt all.",
    ]),
    finding("easter-egg", "Haunting", "You give us your firstborn.", [
      "No firstborn clause.",
      "Firstborn stays home.",
    ]),
    finding("Zombie", "Curse", "Renews automatically.", [
      "Renews only on request.",
      "Never renews.",
      "Ask before renewing.",
    ]),
    finding("Mummy", "Haunting", "Arbitration only.", [
      "Court allowed.",
      "Either party may sue.",
    ]),
  ];
  const lvl = level(findings);

  it("keeps banished Real_Findings in allFindings order with collapsed whitespace", () => {
    const items = buildKitItems(lvl, { 2: 2, 0: 1 });
    expect(items).toEqual<KitItem[]>([
      {
        findingIndex: 0,
        monsterType: "Vampire",
        quote: "Late fee of $50 per day.",
        rewrite: "No late fee. At all.",
      },
      {
        findingIndex: 2,
        monsterType: "Zombie",
        quote: "Renews automatically.",
        rewrite: "Ask before renewing.",
      },
    ]);
  });

  it("leaves out Easter_Egg_Findings", () => {
    const items = buildKitItems(lvl, { 1: 0 });
    expect(items).toEqual([]);
  });

  it("leaves out invalid rewrite choices", () => {
    const items = buildKitItems(lvl, {
      0: -1, // negative
      2: 3, // out of range
      3: 0.5, // not an integer
      9: 0, // no such finding
    });
    expect(items).toEqual([]);
    const nanItems = buildKitItems(lvl, { 0: Number.NaN, 3: 2 });
    expect(nanItems).toEqual([]);
  });

  it("returns an empty kit when nothing was banished", () => {
    expect(buildKitItems(lvl, {})).toEqual([]);
    expect(buildKitItems(level([]), {})).toEqual([]);
  });
});

describe("formatRewriteList", () => {
  it("formats numbered Original / Fairer version blocks", () => {
    const items: KitItem[] = [
      { findingIndex: 0, monsterType: "Vampire", quote: "Q1", rewrite: "R1" },
      { findingIndex: 4, monsterType: "Mummy", quote: "Q2", rewrite: "R2" },
    ];
    expect(formatRewriteList(items)).toBe(
      '1. Original: "Q1"\n   Fairer version: "R1"\n\n' +
        '2. Original: "Q2"\n   Fairer version: "R2"',
    );
  });

  it("is empty for an empty kit", () => {
    expect(formatRewriteList([])).toBe("");
  });
});

describe("buildNegotiationEmail", () => {
  const findings = [
    finding("Vampire", "Killer", "The tenant pays a fee of\n$50.", [
      "The tenant pays a fee of   $5.",
      "No fee applies.",
    ]),
    finding("easter-egg", "Haunting", "Firstborn clause.", [
      "Unique egg rewrite one.",
      "Unique egg rewrite two.",
    ]),
    finding("Zombie", "Curse", "Notice period is 90 days.", [
      "Notice period is 30 days.",
      "Notice period is 14 days.",
    ]),
  ];
  const lvl = level(findings);
  const banished = { 0: 0, 1: 0, 2: 1 };

  it("uses the other party's name in the greeting", () => {
    const email = buildNegotiationEmail(lvl, buildKitItems(lvl, banished));
    expect(email.body.startsWith("Dear Acme Lettings,\n\n")).toBe(true);
  });

  it.each(["", "   ", "\n\t "])(
    "falls back to 'Dear Sir or Madam,' when the name is %j",
    (name) => {
      const l = level(findings, { otherPartyName: name });
      const email = buildNegotiationEmail(l, buildKitItems(l, banished));
      expect(email.body.startsWith("Dear Sir or Madam,\n\n")).toBe(true);
    },
  );

  it("puts the title in the subject and opening", () => {
    const email = buildNegotiationEmail(lvl, []);
    expect(email.subject).toBe("Proposed changes to Tenancy Agreement");
    expect(email.body).toContain(
      "Thank you for sending the Tenancy Agreement. Before I sign,",
    );
    expect(email.text.startsWith(`Subject: ${email.subject}\n\n`)).toBe(true);
    expect(email.text).toBe(`Subject: ${email.subject}\n\n${email.body}`);
  });

  it.each(["", "  \n "])(
    "uses 'the agreement' when the title is %j",
    (title) => {
      const email = buildNegotiationEmail(
        level(findings, { documentTitle: title }),
        [],
      );
      expect(email.subject).toBe("Proposed changes to the agreement");
      expect(email.body).toContain("Thank you for sending the agreement.");
    },
  );

  it("numbers items in allFindings order, leaves out easter eggs, and ends with [Your name]", () => {
    const email = buildNegotiationEmail(lvl, buildKitItems(lvl, banished));
    expect(email.body).toContain(
      '1. The clause that reads: "The tenant pays a fee of $50."\n' +
        '   I propose: "The tenant pays a fee of $5."',
    );
    expect(email.body).toContain(
      '2. The clause that reads: "Notice period is 90 days."\n' +
        '   I propose: "Notice period is 14 days."',
    );
    expect(email.body).not.toContain("3. The clause that reads");
    expect(email.body.indexOf("1. The clause")).toBeLessThan(
      email.body.indexOf("2. The clause"),
    );
    expect(email.body).not.toContain("Firstborn clause.");
    expect(email.body).not.toContain("Unique egg rewrite");
    expect(email.body.endsWith("Kind regards,\n[Your name]")).toBe(true);
    expect(email.text.endsWith("[Your name]")).toBe(true);
  });

  it("leaves out invalid rewrite choices", () => {
    const items = buildKitItems(lvl, { 0: 7, 2: 0 });
    const email = buildNegotiationEmail(lvl, items);
    expect(email.body).toContain(
      '1. The clause that reads: "Notice period is 90 days."',
    );
    expect(email.body).not.toContain("fee of $50");
    expect(email.body).not.toContain("2. The clause that reads");
  });

  it("produces the full template for an empty kit", () => {
    const email = buildNegotiationEmail(lvl, []);
    expect(email.body).toBe(
      [
        "Dear Acme Lettings,",
        "Thank you for sending the Tenancy Agreement. Before I sign, I would like to suggest a few changes so that the agreement is clear and fair for both of us.",
        "I am happy to discuss any of these points. Please let me know whether these changes are acceptable, or suggest an alternative wording.",
        "Kind regards,\n[Your name]",
      ].join("\n\n"),
    );
    expect(email.body).not.toContain("The clause that reads");
  });

  it("collapses whitespace in the title and other party name", () => {
    const l = level(findings, {
      documentTitle: "  Tenancy\n Agreement ",
      otherPartyName: "Acme\t Lettings",
    });
    const email = buildNegotiationEmail(l, []);
    expect(email.subject).toBe("Proposed changes to Tenancy Agreement");
    expect(email.body.startsWith("Dear Acme Lettings,")).toBe(true);
  });

  it("is deterministic: same input twice gives identical output", () => {
    const a = buildNegotiationEmail(lvl, buildKitItems(lvl, banished));
    const b = buildNegotiationEmail(lvl, buildKitItems(lvl, banished));
    expect(b).toEqual(a);
  });

  it("contains no horror words when quotes and rewrites are neutral", () => {
    const neutral = [
      finding("Vampire", "Killer", "The tenant pays a fee of $50.", [
        "The tenant pays a fee of $5.",
        "No fee applies.",
      ]),
      finding("Zombie", "Curse", "Notice period is 90 days.", [
        "Notice period is 30 days.",
        "Notice period is 14 days.",
      ]),
      finding("Werewolf", "Haunting", "Terms may change.", [
        "Terms change only with written consent.",
        "Terms are fixed.",
      ]),
    ];
    const forbidden =
      /curse|ghost|haunt|monster|vampire|zombie|phantom|mummy|werewolf|killer|banish|exorcism|spirit|spooky/i;
    for (const overrides of [
      {},
      { documentTitle: "", otherPartyName: "" },
    ] satisfies Partial<LevelDescription>[]) {
      const l = level(neutral, overrides);
      const email = buildNegotiationEmail(
        l,
        buildKitItems(l, { 0: 0, 1: 1, 2: 0 }),
      );
      expect(email.text).not.toMatch(forbidden);
      expect(buildNegotiationEmail(l, []).text).not.toMatch(forbidden);
    }
  });
});

describe("buildChecklist", () => {
  it("has the 3 general items when there are no findings", () => {
    expect(buildChecklist(level([]))).toEqual(GENERAL);
  });

  it("has only the 3 general items when every finding is a Haunting or an easter egg", () => {
    const l = level([
      finding("Vampire", "Haunting", "a"),
      finding("Mummy", "Haunting", "b"),
      finding("easter-egg", "Killer", "c"),
      finding("easter-egg", "Curse", "d"),
    ]);
    expect(buildChecklist(l)).toEqual(GENERAL);
  });

  it("adds one item per type with a Curse or Killer Real_Finding, in MONSTER_TYPES order", () => {
    const l = level([
      finding("Werewolf", "Curse", "a"),
      finding("Werewolf", "Killer", "b"),
      finding("Phantom", "Haunting", "c"),
      finding("Vampire", "Killer", "d"),
      finding("Zombie", "Haunting", "e"),
    ]);
    expect(buildChecklist(l)).toEqual([
      ...GENERAL,
      TYPE_ITEMS.Vampire,
      TYPE_ITEMS.Werewolf,
    ]);
  });

  it("never has more than 8 items", () => {
    const types = ["Werewolf", "Mummy", "Phantom", "Zombie", "Vampire"] as const;
    const many = types.flatMap((t) => [
      finding(t, "Killer", `${t} 1`),
      finding(t, "Curse", `${t} 2`),
    ]);
    const list = buildChecklist(level(many));
    expect(list).toHaveLength(8);
    expect(list).toEqual([
      ...GENERAL,
      TYPE_ITEMS.Vampire,
      TYPE_ITEMS.Zombie,
      TYPE_ITEMS.Phantom,
      TYPE_ITEMS.Mummy,
      TYPE_ITEMS.Werewolf,
    ]);
  });
});

describe("formatChecklist", () => {
  it("writes one '[ ] item' line per item", () => {
    expect(formatChecklist(["One.", "Two."])).toBe("[ ] One.\n[ ] Two.");
  });

  it("formats the general checklist", () => {
    expect(formatChecklist(buildChecklist(level([])))).toBe(
      GENERAL.map((g) => `[ ] ${g}`).join("\n"),
    );
  });

  it("is empty for no items", () => {
    expect(formatChecklist([])).toBe("");
  });
});
