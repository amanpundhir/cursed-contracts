// Analysis orchestrator: prompt -> LLM -> zod (top level) -> validator.
// Requirements 5.1, 5.2, 5.5, 5.6, 5.7.
//
// SERVER-SIDE ONLY. Deliberately has no PDF or browser-only imports.
// The text arrives already extracted.
//
// Never logs the contract text or the raw model output.
// LlmConfigError / LlmApiError / LlmTimeoutError and any unexpected error
// propagate unchanged; the API route maps them to HTTP responses.

import { callLlm } from "@/analysis/llm-adapter";
import { LlmApiError } from "@/analysis/errors";
import {
  buildPrompt,
  LLM_RESPONSE_JSON_SCHEMA,
  RawLlmResponseSchema,
} from "@/analysis/prompt";
import { validate } from "@/analysis/validate";
import type { AnalysisResult, RejectionReason } from "@/lib/types";

/** Maximum time to wait for the model, in milliseconds. */
export const LLM_TIMEOUT_MS = 30_000;

/**
 * Analyse extracted contract text and return a validated AnalysisResult.
 *
 * The result is JSON-serialisable: `rejectionLog[].rawFinding` is `unknown`,
 * but it always comes from parsed model JSON (JSON.parse output), so it can
 * only hold JSON values (no undefined, functions or cycles).
 */
export async function analyze(text: string): Promise<AnalysisResult> {
  const prompt = buildPrompt(text);
  const rawOutput = await callLlm(prompt, LLM_RESPONSE_JSON_SCHEMA, {
    timeoutMs: LLM_TIMEOUT_MS,
  });

  const parsed = RawLlmResponseSchema.safeParse(rawOutput);
  if (!parsed.success) {
    // Generic message on purpose: no raw model output, no contract text.
    throw new LlmApiError(
      "The AI service returned a response in an unexpected shape.",
    );
  }

  const { documentTitle, documentType, otherPartyName, findings } = parsed.data;
  const { accepted, rejected } = validate(findings, text);

  if (rejected.length > 0) {
    // Counts per reason only: never quotes or contract content.
    const counts: Partial<Record<RejectionReason, number>> = {};
    for (const r of rejected) counts[r.reason] = (counts[r.reason] ?? 0) + 1;
    console.warn(
      `[analyze] rejected ${rejected.length} finding(s): ${JSON.stringify(counts)}`,
    );
  }

  return {
    documentTitle,
    documentType,
    otherPartyName,
    findings: accepted,
    rejectionLog: rejected,
  };
}
