// Shared constants for contract extraction and size limits.
// Neutral module: no browser-only or server-only imports, so both the
// browser extractor and the API route can import it.

/** Maximum extracted text size, measured in UTF-8 bytes (not characters). */
export const MAX_EXTRACTED_BYTES = 150 * 1024;

export const MSG_UNSUPPORTED_TYPE = "Only PDF and plain-text files are accepted.";
export const MSG_SCANNED_PDF =
  "This contract has no readable text — it may be a scanned image. Please copy and paste the text instead.";
export const MSG_EMPTY_DOCUMENT =
  "This document appears to be empty. Nothing to curse here.";
export const MSG_TOO_LONG =
  "This contract is longer than 30 pages (~150 KB). Please paste only the relevant sections.";

/** Number of bytes `text` occupies when encoded as UTF-8. */
export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
