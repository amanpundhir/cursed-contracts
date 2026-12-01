// Shared types for contract analysis, the game and The Reckoning.
// This file must NOT import from src/analysis/ (the one-connection rule).
// LevelDescription (with RoomPlan, Verdict and LevelPath) is defined in this file,
// so src/game/ and src/reckoning/ can import it without touching src/analysis/.

// ── Enumerations (single source of truth) ─────────────────────────
// Each tuple is the runtime list; each union type is derived from it.

export const MONSTER_TYPES = [
  "Vampire",
  "Zombie",
  "Phantom",
  "Mummy",
  "Werewolf",
  "easter-egg",
] as const;
export type MonsterType = (typeof MONSTER_TYPES)[number];

export const SEVERITIES = ["Haunting", "Curse", "Killer"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const DOCUMENT_TYPES = [
  "lease",
  "membership",
  "terms-of-service",
  "employment",
  "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const REJECTION_REASONS = [
  "quote-not-found",
  "unknown-type",
  "unknown-severity",
  "quote-too-short",
  "missing-fields",
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

// ── Core domain types ─────────────────────────────────────────────

/**
 * One validated, accepted finding from contract analysis.
 * startIndex and endIndex are character positions in the ORIGINAL
 * (non-normalised) extracted text. text.slice(startIndex, endIndex)
 * equals the quote after whitespace normalisation.
 */
export interface Finding {
  quote: string;
  startIndex: number;
  endIndex: number;
  monsterType: MonsterType;
  severity: Severity;
  explanation: string;
  whoItHurts: string;
  /** Exactly 2 or 3 fairer rewrite options. */
  rewrites: [string, string] | [string, string, string];
  curseLine: string;
}

/**
 * A finding that was dropped by the Validator, with the reason.
 */
export interface RejectionEntry {
  /** The raw quote string from the LLM output, or "" if quote was absent. */
  quote: string;
  reason: RejectionReason;
  /** The original unvalidated object, for debugging/logging. */
  rawFinding: unknown;
}

/**
 * The sole output of the contract-analysis pipeline.
 * This is the only structure that connects analysis ↔ game ↔ Reckoning.
 *
 * findings.length <= 25 (truncated by the Validator after sorting by severity).
 */
export interface AnalysisResult {
  documentTitle: string;
  documentType: DocumentType;
  otherPartyName: string;
  findings: Finding[];
  rejectionLog: RejectionEntry[];
}

// ── Level types (the one-connection structure) ────────────────────

export type Verdict =
  | "Safe to sign"
  | "Negotiate first"
  | "Don't sign as written";

export type LevelPath = "haunted-house" | "sunrise";

/** A monster type that can have a room (everything except "easter-egg"). */
export type RoomMonsterType = Exclude<MonsterType, "easter-egg">;

/** One room in Fine Print Manor: a boss ghost plus clauses on the walls. */
export interface RoomPlan {
  monsterType: RoomMonsterType;
  bossFinding: Finding;
  wallFindings: Finding[];
}

/**
 * The only data structure the game and The Reckoning read.
 * Produced by the level generator from an AnalysisResult.
 */
export interface LevelDescription {
  documentTitle: string;
  documentType: DocumentType;
  otherPartyName: string;
  path: LevelPath;
  /** Integer 0..100. */
  curseScore: number;
  verdict: Verdict;
  /** 0..4 rooms, best rank first. */
  rooms: RoomPlan[];
  hallwayFindings: Finding[];
  /** Real findings first (Killer, Curse, Haunting), then easter eggs (Killer, Curse, Haunting). */
  allFindings: Finding[];
  /** Integer, at most 180. */
  estimatedDurationSec: number;
}

// ── Samples ───────────────────────────────────────────────────────
// scripts/prebuild-lib.ts keeps its own copy (it imports Node's fs, so
// browser code must not import it); a unit test checks the lists match.

export const SAMPLE_SLUGS = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
] as const;
export type SampleSlug = (typeof SAMPLE_SLUGS)[number];

// ── Madame Clause ─────────────────────────────────────────────────

export interface MadameMessage {
  role: "user" | "madame";
  text: string;
}

export interface MadameFindingSummary {
  quote: string;
  monsterType: MonsterType;
  severity: Severity;
  explanation: string;
}

export interface MadameRequestBody {
  documentText: string;
  documentTitle: string;
  otherPartyName: string;
  /** At most 25, same order as level.allFindings. */
  findings: MadameFindingSummary[];
  /** 1..500 characters. */
  question: string;
  /** Index into findings. */
  focusIndex?: number;
  /** At most 10 entries, each at most 2,000 characters. */
  history?: MadameMessage[];
}

export interface MadameReply {
  answer: string;
  /** At most 5, each found in documentText. */
  quotes: string[];
  /** At most 3. */
  questionsForOtherParty: string[];
}
