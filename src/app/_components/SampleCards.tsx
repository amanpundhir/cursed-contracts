"use client";
// One card per bundled sample, in SAMPLES order (Requirement 5.3). Each card
// is a real <button>, so Tab, Enter and Space work (Requirement 27.1).
//
// Activating a card starts a new session from the bundled text and level and
// goes to the Summoning page. Samples never call /api/analyze (Requirement 26.5).
// This component reads no session state, so it prerenders as plain buttons.
//
// Loading feedback: the clicked card's slug is kept in `pendingSlug`. While it
// is set, every card is disabled (no double start), the other cards dim, and
// the clicked card shows a spinner and "Opening the manor…" in a polite
// status region. /summoning and /choice are prefetched on mount and again on
// hover/focus, so the transition starts at once.
//
// Cache Components keep the Landing mounted but hidden (<Activity>) after the
// player leaves. The useLayoutEffect cleanup runs when it is hidden, so
// coming back (browser Back) finds every card clickable again.
import { useEffect, useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { resetAnalysisRequests } from "@/lib/analysisClient";
import { SAMPLES, type Sample } from "@/lib/samples";
import { useSessionActions } from "@/lib/useSession";

const OPENING_LABEL = "Opening the manor…";
const PREFETCH_ROUTES = ["/summoning", "/choice"] as const;

export default function SampleCards() {
  const router = useRouter();
  const { startSample } = useSessionActions();
  const [pendingSlug, setPendingSlug] = useState<string | null>(null);

  const prefetch = () => {
    for (const route of PREFETCH_ROUTES) router.prefetch(route);
  };

  useEffect(() => {
    for (const route of PREFETCH_ROUTES) router.prefetch(route);
  }, [router]);

  // Hidden by <Activity> (or unmounted): forget the pending card.
  useLayoutEffect(() => {
    return () => setPendingSlug(null);
  }, []);

  function choose(sample: Sample): void {
    if (pendingSlug !== null) return;
    setPendingSlug(sample.slug);
    // A new session: forget any cached upload request from an earlier one.
    resetAnalysisRequests();
    startSample(sample.slug, sample.contractText, sample.level);
    router.push("/summoning");
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {SAMPLES.map((sample) => {
        const pending = pendingSlug === sample.slug;
        const dimmed = pendingSlug !== null && !pending;
        return (
          <li key={sample.slug}>
            <button
              type="button"
              onClick={() => choose(sample)}
              onMouseEnter={prefetch}
              onFocus={prefetch}
              disabled={pendingSlug !== null}
              aria-busy={pending || undefined}
              data-pending={pending ? "true" : undefined}
              className={`cc-manor-card group flex h-full w-full flex-col gap-2 p-5 text-left disabled:cursor-wait ${
                dimmed ? "opacity-45" : ""
              } ${pending ? "cc-manor-card--pending" : ""}`}
            >
              <span className="text-xl text-[var(--cc-sunrise)]">{sample.displayName}</span>
              <span className="cc-body text-sm text-[var(--cc-muted)]">{sample.teaser}</span>
              {pending && (
                <span role="status" className="cc-body mt-auto flex items-center gap-2 pt-1 text-sm text-[var(--cc-text)]">
                  <span aria-hidden="true" className="cc-spinner" />
                  {OPENING_LABEL}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
