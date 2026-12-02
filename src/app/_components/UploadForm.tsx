"use client";

// "Bring your own contract" form on the Landing page (Requirement 6).
//
// File reading happens HERE, in the browser, with the existing Extractor.
// Only the extracted text is kept, in this tab's session (Requirement 26.1).
// This is the only page code allowed to import from src/analysis/, because
// the Extractor (pdf.js) must run in the browser.
//
// Cache Components keep this page mounted but hidden (<Activity>) after the
// player leaves. Two consequences handled below:
// - the error banner is cleared in a useLayoutEffect cleanup, so returning to
//   the Landing never shows a stale error;
// - the text area follows the session: a Pending_Upload fills an empty field
//   (retry after a failed analysis, Requirement 6.9) and an empty session
//   clears it.
import {
  useLayoutEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { ExtractionError } from "@/analysis/errors";
import { extractFromFile, extractText } from "@/analysis/extract";
import { resetAnalysisRequests } from "@/lib/analysisClient";
import { sessionStatus, type SessionStatus } from "@/lib/session";
import { useSessionActions, useSessionState } from "@/lib/useSession";

const MSG_READ_FAILED = "The spirits could not read that file. Please try again.";

function errorMessage(err: unknown): string {
  return err instanceof ExtractionError ? err.message : MSG_READ_FAILED;
}

export default function UploadForm() {
  const router = useRouter();
  const session = useSessionState();
  const { startPendingUpload } = useSessionActions();

  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  // Follow the session status. This is React's "adjust state while
  // rendering" pattern: it runs only when the status changes, so the player's
  // own typing is never overwritten. null = prerender / first hydration render.
  const status: SessionStatus | null = session === null ? null : sessionStatus(session);
  const [seenStatus, setSeenStatus] = useState<SessionStatus | null>(null);
  if (status !== seenStatus) {
    setSeenStatus(status);
    if (status === "empty") {
      setText("");
    } else if (status === "pending" && session !== null && text === "") {
      setText(session.contractText);
    }
  }

  // Runs when Activity hides the page (and on unmount): no stale error or
  // stuck "reading" state when the page is shown again.
  useLayoutEffect(() => {
    return () => {
      setError("");
      setReading(false);
    };
  }, []);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError("");
    setReading(true);
    try {
      setText(await extractFromFile(file));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setReading(false);
      // Allow choosing the same file again.
      input.value = "";
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError("");
    try {
      // Same empty and size checks as file uploads, before any network call.
      const checked = await extractText({ type: "paste", text });
      // A new session: the Summoning page must send a fresh request, even
      // for the same text as an earlier (failed or finished) upload.
      resetAnalysisRequests();
      startPendingUpload(checked);
      router.push("/summoning");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="cc-display">Upload a PDF or text file</span>
        <input
          type="file"
          accept=".pdf,.txt"
          onChange={handleFileChange}
          className="cc-body text-sm text-[var(--cc-muted)] file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-[var(--cc-gold-dim)] file:bg-[var(--cc-obsidian)] file:px-3 file:py-1.5 file:text-[var(--cc-text)] file:transition-colors hover:file:border-[var(--cc-sunrise)]"
        />
      </label>

      <label htmlFor="contract-text" className="cc-display">
        Contract text
      </label>
      <textarea
        id="contract-text"
        rows={10}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="…or paste the contract text here."
        className="cc-body cc-manor-input rounded-md p-3 text-[var(--cc-text)]"
      />

      <div>
        <button
          type="submit"
          disabled={reading}
          className="cc-ember-button rounded-md px-5 py-2 text-lg text-[var(--cc-sunrise)] disabled:cursor-wait disabled:opacity-60"
        >
          Summon the spirits
        </button>
        {reading && (
          <span role="status" className="cc-body ml-3 text-sm text-[var(--cc-muted)]">
            Reading your contract…
          </span>
        )}
      </div>

      <div role="alert" className="cc-body text-[var(--cc-vampire)]">
        {error}
      </div>
    </form>
  );
}
