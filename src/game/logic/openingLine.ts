// The line shown when the front door opens (Requirement 7.2, 7.3). Pure.

import type { DocumentType } from "@/lib/types";

const DOCUMENT_NOUNS: Record<DocumentType, string> = {
  lease: "a lease",
  membership: "a membership agreement",
  "terms-of-service": "some terms of service",
  employment: "a contract",
  other: "a contract",
};

/** Used when the other party's name is empty or only whitespace. */
export const FALLBACK_OTHER_PARTY = "Someone";

/** "{name} has left you {noun}… and a few guests." */
export function buildOpeningLine(otherPartyName: string, documentType: DocumentType): string {
  const trimmed = otherPartyName.trim();
  const name = trimmed === "" ? FALLBACK_OTHER_PARTY : trimmed;
  return `${name} has left you ${DOCUMENT_NOUNS[documentType]}… and a few guests.`;
}
