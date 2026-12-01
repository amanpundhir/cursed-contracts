// Exorcism_Kit text builders (design §10, Exorcism_Kit).
// Pure functions: no dates, no randomness, fixed iteration order, so the
// same Level and choices always give identical text (Requirement 20.10).
// Imports only from src/lib/ (the one-connection rule).
import { MONSTER_TYPES } from "@/lib/types";
import type { LevelDescription, RoomMonsterType } from "@/lib/types";

export interface KitItem {
  findingIndex: number;
  monsterType: RoomMonsterType;
  quote: string;
  rewrite: string;
}

/** Turns every run of whitespace into one space and trims the ends. */
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * One item per banished Real_Finding, in allFindings order.
 * Easter_Egg_Findings and invalid choices are left out (Requirements 19.5, 20.1).
 */
export function buildKitItems(
  level: LevelDescription,
  banished: Record<number, number>,
): KitItem[] {
  const items: KitItem[] = [];
  level.allFindings.forEach((finding, i) => {
    if (finding.monsterType === "easter-egg") return;
    if (!Object.prototype.hasOwnProperty.call(banished, i)) return;
    const choice: unknown = banished[i];
    if (
      typeof choice !== "number" ||
      !Number.isInteger(choice) ||
      choice < 0 ||
      choice >= finding.rewrites.length
    ) {
      return;
    }
    items.push({
      findingIndex: i,
      monsterType: finding.monsterType,
      quote: collapseWhitespace(finding.quote),
      rewrite: collapseWhitespace(finding.rewrites[choice]),
    });
  });
  return items;
}

/** Numbered blocks of `Original: "…"` and `Fairer version: "…"`. */
export function formatRewriteList(items: readonly KitItem[]): string {
  return items
    .map(
      (item, i) =>
        `${i + 1}. Original: "${item.quote}"\n   Fairer version: "${item.rewrite}"`,
    )
    .join("\n\n");
}

/**
 * A calm, plain-text negotiation email (Requirements 20.4, 20.5, 20.11).
 * The template wording contains no horror words.
 */
export function buildNegotiationEmail(
  level: LevelDescription,
  items: readonly KitItem[],
): { subject: string; body: string; text: string } {
  const title = collapseWhitespace(level.documentTitle);
  const otherParty = collapseWhitespace(level.otherPartyName);

  const subject =
    title === ""
      ? "Proposed changes to the agreement"
      : `Proposed changes to ${title}`;
  const greeting =
    otherParty === "" ? "Dear Sir or Madam," : `Dear ${otherParty},`;
  const opening = `Thank you for sending the ${title === "" ? "agreement" : title}. Before I sign, I would like to suggest a few changes so that the agreement is clear and fair for both of us.`;
  const numbered = items.map(
    (item, i) =>
      `${i + 1}. The clause that reads: "${item.quote}"\n   I propose: "${item.rewrite}"`,
  );
  const closing =
    "I am happy to discuss any of these points. Please let me know whether these changes are acceptable, or suggest an alternative wording.";

  const body = [
    greeting,
    opening,
    ...numbered,
    closing,
    "Kind regards,\n[Your name]",
  ].join("\n\n");

  return { subject, body, text: `Subject: ${subject}\n\n${body}` };
}

const GENERAL_CHECKLIST: readonly string[] = [
  "Get every agreed change written into the final document before you sign.",
  "Keep a signed copy of the final version for your records.",
  "Ask about anything you don't understand, and keep the answer in writing.",
];

const TYPE_CHECKLIST: Readonly<Record<RoomMonsterType, string>> = {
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

/**
 * Three general items, then one item per MonsterType with a Curse or Killer
 * Real_Finding, in MONSTER_TYPES order: 3 to 8 items (Requirement 20.6).
 */
export function buildChecklist(level: LevelDescription): string[] {
  const items = [...GENERAL_CHECKLIST];
  for (const type of MONSTER_TYPES) {
    if (type === "easter-egg") continue;
    const serious = level.allFindings.some(
      (f) =>
        f.monsterType === type &&
        (f.severity === "Curse" || f.severity === "Killer"),
    );
    if (serious) items.push(TYPE_CHECKLIST[type]);
  }
  return items;
}

/** One `[ ] item` line per checklist item. */
export function formatChecklist(items: readonly string[]): string {
  return items.map((item) => `[ ] ${item}`).join("\n");
}
