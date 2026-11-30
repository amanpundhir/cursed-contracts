// BROWSER-ONLY. This module must never be imported by server code
// (API routes, analyze.ts, validate.ts). Req 1.10: the server never touches
// pdf.js or the uploaded file. Only the extracted text string leaves the browser.
// (A comment is used instead of `import "client-only"` because that package is
// only a transitive dependency of Next, not one of ours.)

import { ExtractionError } from "./errors";
import {
  MAX_EXTRACTED_BYTES,
  MSG_EMPTY_DOCUMENT,
  MSG_SCANNED_PDF,
  MSG_TOO_LONG,
  MSG_UNSUPPORTED_TYPE,
  utf8ByteLength,
} from "@/lib/constants";

export type ExtractionInput =
  | { type: "pdf"; file: File }
  | { type: "txt"; file: File }
  | { type: "paste"; text: string };

/** A PDF with fewer non-whitespace characters than this is treated as scanned. */
export const MIN_PDF_TEXT_CHARS = 20;
/** PDFs with more pages than this are rejected as too long (a 30-page contract is the target). */
export const MAX_PDF_PAGES = 200;
/** A .txt file larger than this many times the cap is rejected before it is read. */
const TXT_SIZE_FACTOR = 4;

export function classifyFile(file: File): "pdf" | "txt" {
  const name = file.name.toLowerCase();
  const mime = file.type.toLowerCase();
  if (mime === "application/pdf") return "pdf";
  if (mime === "text/plain") return "txt";
  // Browsers often give an empty or generic type, so fall back to the extension.
  if (mime === "" || mime === "application/octet-stream") {
    if (name.endsWith(".pdf")) return "pdf";
    if (name.endsWith(".txt")) return "txt";
  }
  throw new ExtractionError("unsupported-type", MSG_UNSUPPORTED_TYPE);
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new ExtractionError("empty-document", MSG_EMPTY_DOCUMENT));
    reader.readAsText(file, "UTF-8");
  });
}

async function extractPdf(file: File): Promise<string> {
  // Unreadable PDFs (corrupt, password-protected) get the "scanned-pdf" code and
  // its "copy and paste the text instead" message: the user's next step is the same.
  try {
    // Dynamic import: keeps pdf.js out of SSR and out of tests unless used.
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();

    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data }).promise;
    if (doc.numPages > MAX_PDF_PAGES) {
      throw new ExtractionError("too-long", MSG_TOO_LONG);
    }
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let pageText = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        pageText += item.str + (item.hasEOL ? "\n" : " ");
      }
      text += (i > 1 ? "\n" : "") + pageText;
      // Abort early so a huge PDF cannot hang the browser.
      if (utf8ByteLength(text) > MAX_EXTRACTED_BYTES) {
        throw new ExtractionError("too-long", MSG_TOO_LONG);
      }
    }
    if (text.replace(/\s/g, "").length < MIN_PDF_TEXT_CHARS) {
      throw new ExtractionError("scanned-pdf", MSG_SCANNED_PDF);
    }
    return text;
  } catch (err) {
    if (err instanceof ExtractionError) throw err;
    throw new ExtractionError("scanned-pdf", MSG_SCANNED_PDF);
  }
}

export async function extractText(input: ExtractionInput): Promise<string> {
  let text: string;
  if (input.type === "paste") {
    text = input.text;
  } else if (input.type === "txt") {
    if (input.file.size > MAX_EXTRACTED_BYTES * TXT_SIZE_FACTOR) {
      throw new ExtractionError("too-long", MSG_TOO_LONG);
    }
    text = await readAsText(input.file);
  } else {
    text = await extractPdf(input.file);
  }

  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.trim() === "") {
    throw new ExtractionError("empty-document", MSG_EMPTY_DOCUMENT);
  }
  if (utf8ByteLength(text) > MAX_EXTRACTED_BYTES) {
    throw new ExtractionError("too-long", MSG_TOO_LONG);
  }
  return text;
}

export async function extractFromFile(file: File): Promise<string> {
  const type = classifyFile(file);
  return extractText({ type, file });
}
