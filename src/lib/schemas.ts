// zod schemas for data that crosses a trust boundary in the browser:
// a LevelDescription read back from sessionStorage, and the body returned
// by POST /api/analyze. Shared by the session store, the analysis client
// and tests.
//
// Imports only from @/lib/types, @/lib/constants and zod. Never from
// src/analysis/ (the one-connection rule).
import { z } from "zod";
import {
  DOCUMENT_TYPES,
  MONSTER_TYPES,
  REJECTION_REASONS,
  SEVERITIES,
  type AnalysisResult,
  type Finding,
  type LevelDescription,
  type RejectionEntry,
} from "@/lib/types";

/** Largest valid curse score. */
const MAX_CURSE_SCORE = 100;
/** Longest valid estimated play time, in seconds. */
const MAX_DURATION_SEC = 180;
/** Most rooms Fine Print Manor can have. */
const MAX_ROOMS = 4;
/** Most findings a Level or AnalysisResult can carry. */
const MAX_FINDINGS = 25;

const MonsterTypeSchema = z.enum(MONSTER_TYPES);
const RoomMonsterTypeSchema = MonsterTypeSchema.exclude(["easter-egg"]);
const SeveritySchema = z.enum(SEVERITIES);
const DocumentTypeSchema = z.enum(DOCUMENT_TYPES);
const VerdictSchema = z.enum(["Safe to sign", "Negotiate first", "Don't sign as written"]);
const LevelPathSchema = z.enum(["haunted-house", "sunrise"]);

const textIndex = z.number().int().nonnegative();

/** Exactly 2 or 3 rewrite strings. */
const RewritesSchema = z.union([
  z.tuple([z.string(), z.string()]),
  z.tuple([z.string(), z.string(), z.string()]),
]);

export const FindingSchema: z.ZodType<Finding> = z.object({
  quote: z.string(),
  startIndex: textIndex,
  endIndex: textIndex,
  monsterType: MonsterTypeSchema,
  severity: SeveritySchema,
  explanation: z.string(),
  whoItHurts: z.string(),
  rewrites: RewritesSchema,
  curseLine: z.string(),
});

const RoomPlanSchema = z.object({
  monsterType: RoomMonsterTypeSchema,
  bossFinding: FindingSchema,
  wallFindings: z.array(FindingSchema),
});

export const LevelDescriptionSchema: z.ZodType<LevelDescription> = z.object({
  documentTitle: z.string(),
  documentType: DocumentTypeSchema,
  otherPartyName: z.string(),
  path: LevelPathSchema,
  curseScore: z.number().int().min(0).max(MAX_CURSE_SCORE),
  verdict: VerdictSchema,
  rooms: z.array(RoomPlanSchema).max(MAX_ROOMS),
  hallwayFindings: z.array(FindingSchema),
  allFindings: z.array(FindingSchema).max(MAX_FINDINGS),
  estimatedDurationSec: z.number().int().min(0).max(MAX_DURATION_SEC),
});

const RejectionEntrySchema: z.ZodType<RejectionEntry> = z.object({
  quote: z.string(),
  reason: z.enum(REJECTION_REASONS),
  rawFinding: z.unknown(),
});

const AnalysisResultSchema: z.ZodType<AnalysisResult> = z.object({
  documentTitle: z.string(),
  documentType: DocumentTypeSchema,
  otherPartyName: z.string(),
  findings: z.array(FindingSchema).max(MAX_FINDINGS),
  rejectionLog: z.array(RejectionEntrySchema),
});

/** The 200 body of POST /api/analyze: `{ result, meta: { rejectedCount } }`. */
export const AnalyzeResponseSchema = z.object({
  result: AnalysisResultSchema,
  meta: z.object({ rejectedCount: z.number().int().nonnegative() }).optional(),
});
