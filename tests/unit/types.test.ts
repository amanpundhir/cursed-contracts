import { describe, expect, it } from "vitest";
import {
  DOCUMENT_TYPES,
  MONSTER_TYPES,
  REJECTION_REASONS,
  SEVERITIES,
  type AnalysisResult,
  type DocumentType,
  type Finding,
  type MonsterType,
  type RejectionEntry,
  type RejectionReason,
  type Severity,
} from "@/lib/types";

describe("shared types", () => {
  it("exposes the expected constant tuples", () => {
    expect(MONSTER_TYPES).toEqual([
      "Vampire",
      "Zombie",
      "Phantom",
      "Mummy",
      "Werewolf",
      "easter-egg",
    ]);
    expect(SEVERITIES).toEqual(["Haunting", "Curse", "Killer"]);
    expect(DOCUMENT_TYPES).toEqual([
      "lease",
      "membership",
      "terms-of-service",
      "employment",
      "other",
    ]);
    expect(REJECTION_REASONS).toEqual([
      "quote-not-found",
      "unknown-type",
      "unknown-severity",
      "quote-too-short",
      "missing-fields",
    ]);
    expect(MONSTER_TYPES).toHaveLength(6);
    expect(SEVERITIES).toHaveLength(3);
    expect(DOCUMENT_TYPES).toHaveLength(5);
    expect(REJECTION_REASONS).toHaveLength(5);
  });

  it("accepts a valid AnalysisResult literal and keeps findings <= 25", () => {
    const monster = "Vampire" satisfies MonsterType;
    const severity = "Killer" satisfies Severity;
    const docType = "lease" satisfies DocumentType;
    const reason = "quote-not-found" satisfies RejectionReason;

    const finding = {
      quote: "Late fees of $500 apply per day.",
      startIndex: 0,
      endIndex: 32,
      monsterType: monster,
      severity,
      explanation: "The fee is very large.",
      whoItHurts: "Tenants",
      rewrites: ["Late fee of $25.", "Late fee capped at 5% of rent."],
      curseLine: "Your coins shall drain away...",
    } satisfies Finding;

    const rejection = {
      quote: "made up text",
      reason,
      rawFinding: { quote: "made up text" },
    } satisfies RejectionEntry;

    const result = {
      documentTitle: "Hollow Pines Lease",
      documentType: docType,
      otherPartyName: "Hollow Pines Realty",
      findings: [finding],
      rejectionLog: [rejection],
    } satisfies AnalysisResult;

    expect(result.findings.length).toBeLessThanOrEqual(25);
  });
});
