// Exorcism_Kit of The Reckoning (design §10, Requirements 19.5, 20.1–20.3,
// 20.7–20.9).
//
// - "Your rewrites" and "Negotiation email" show only when at least one Real_
//   Finding is banished; otherwise a hint points back to the curse list (20.3).
//   "Before you sign" (the checklist) always shows.
// - Each section shows its full text in a labelled <textarea readOnly> with a
//   "Copy" button (20.7). The textarea wraps and is 100% wide, so long quotes
//   never cause horizontal scrolling.
// - Copy uses navigator.clipboard.writeText. Success announces "Copied" in one
//   shared role="status" region (20.8). Failure, or no clipboard API (for
//   example on plain http), selects the textarea text and asks for Ctrl+C
//   (20.9).
// - The text is rebuilt from props on every render (no memo), and
//   ReckoningView re-renders on every store change, so picking or clearing a
//   rewrite updates the kit at once without a reload (20.2).
//
// Cache Components hide this page with <Activity> instead of unmounting it.
// The status message is cleared on a timer and in a useLayoutEffect cleanup,
// so showing the page again never shows a stale "Copied". A copy that
// finishes while the page is hidden is ignored.
//
// Presentational: plain props in, no session access. Rendered inside
// ReckoningView (a Client Component), so it runs as client code and may use
// hooks. Imports only from
// src/lib/ (the one-connection rule), React and ./ siblings. buildKitItems
// already leaves Easter_Egg_Findings out (19.5).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LevelDescription } from "@/lib/types";
import {
  buildChecklist,
  buildKitItems,
  buildNegotiationEmail,
  formatChecklist,
  formatRewriteList,
} from "./kit";

export interface ExorcismKitProps {
  level: LevelDescription;
  banishedChoices: Readonly<Record<number, number>>;
}

/** Wording from design §10. */
export const KIT_EMPTY_HINT = "Pick a fairer rewrite in the curse list above to fill your kit.";
export const COPIED_MESSAGE = "Copied";
export const COPY_FALLBACK_MESSAGE = "Press Ctrl+C to copy the selected text.";

/** How long a status message stays. The fallback stays longer so it can be read and acted on. */
const COPIED_MS = 3000;
const FALLBACK_MS = 8000;

interface KitSectionProps {
  id: string;
  heading: string;
  text: string;
  onCopy: (text: string, textarea: HTMLTextAreaElement | null) => void;
}

function KitSection({ id, heading, text, onCopy }: KitSectionProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const headingId = `${id}-heading`;
  // A rows fallback for browsers without field-sizing: one row per line.
  const rows = Math.min(30, Math.max(3, text.split("\n").length + 1));

  return (
    <section
      aria-labelledby={headingId}
      data-testid={id}
      className="flex min-w-0 flex-col gap-2 rounded-md border border-white/10 bg-[var(--cc-surface)] p-5"
    >
      <h3 id={headingId} className="text-2xl text-[var(--cc-text)]">
        {heading}
      </h3>
      <textarea
        ref={textareaRef}
        id={`${id}-text`}
        aria-labelledby={headingId}
        readOnly
        wrap="soft"
        rows={rows}
        value={text}
        className="cc-body block w-full min-w-0 max-w-full resize-y whitespace-pre-wrap break-words rounded-md border border-white/20 bg-black/30 p-3 text-[var(--cc-text)] [field-sizing:content]"
      />
      <div>
        <button
          type="button"
          aria-describedby={headingId}
          onClick={() => onCopy(text, textareaRef.current)}
          className="min-h-11 rounded-md border border-white/20 px-4 py-2 text-lg transition-colors hover:bg-white/10"
        >
          Copy
        </button>
      </div>
    </section>
  );
}

export default function ExorcismKit({ level, banishedChoices }: ExorcismKitProps) {
  const [message, setMessage] = useState("");
  // False while Activity hides the page (or after unmount).
  const visible = useRef(false);

  // Runs when Activity hides the page (and on unmount): no stale message later.
  useLayoutEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
      setMessage("");
    };
  }, []);

  // Clear the message after a while. Effects are cleaned up on hide, so the
  // timer never fires while the page is hidden.
  useEffect(() => {
    if (message === "") return;
    const timer = window.setTimeout(
      () => setMessage(""),
      message === COPIED_MESSAGE ? COPIED_MS : FALLBACK_MS,
    );
    return () => window.clearTimeout(timer);
  }, [message]);

  async function copy(text: string, textarea: HTMLTextAreaElement | null) {
    // Empty first, so a second "Copied" in a row is announced again.
    setMessage("");
    let ok = false;
    try {
      const clipboard: Clipboard | undefined = navigator.clipboard;
      if (clipboard !== undefined && typeof clipboard.writeText === "function") {
        await clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!visible.current) return;
    if (ok) {
      setMessage(COPIED_MESSAGE);
      return;
    }
    if (textarea !== null) {
      textarea.focus();
      textarea.select();
    }
    setMessage(COPY_FALLBACK_MESSAGE);
  }

  // Rebuilt on every render from the current props (Requirement 20.2).
  const items = buildKitItems(level, banishedChoices);
  const checklist = formatChecklist(buildChecklist(level));
  const hasItems = items.length > 0;

  return (
    <section
      aria-labelledby="exorcism-kit-heading"
      data-testid="exorcism-kit"
      className="flex w-full min-w-0 flex-col gap-4"
    >
      <h2 id="exorcism-kit-heading" className="text-3xl text-[var(--cc-text)]">
        Exorcism Kit
      </h2>

      {hasItems ? (
        <>
          <KitSection
            id="kit-rewrites"
            heading="Your rewrites"
            text={formatRewriteList(items)}
            onCopy={copy}
          />
          <KitSection
            id="kit-email"
            heading="Negotiation email"
            text={buildNegotiationEmail(level, items).text}
            onCopy={copy}
          />
        </>
      ) : (
        <p className="cc-body text-[var(--cc-muted)]" data-testid="kit-empty-hint">
          {KIT_EMPTY_HINT}
        </p>
      )}

      <KitSection id="kit-checklist" heading="Before you sign" text={checklist} onCopy={copy} />

      <p
        role="status"
        aria-live="polite"
        data-testid="kit-status"
        className="cc-body min-h-6 text-[var(--cc-text)]"
      >
        {message}
      </p>
    </section>
  );
}
