"use client";

// One card per bundled sample, in SAMPLES order (Requirement 5.3). Each card
// is a real <button>, so Tab, Enter and Space work (Requirement 27.1).
//
// Activating a card starts a new session from the bundled text and level and
// goes to the Summoning page. Samples never call /api/analyze (Requirement 26.5).
// This component reads no session state, so it prerenders as plain buttons.
import { useRouter } from "next/navigation";
import { resetAnalysisRequests } from "@/lib/analysisClient";
import { SAMPLES, type Sample } from "@/lib/samples";
import { useSessionActions } from "@/lib/useSession";

export default function SampleCards() {
  const router = useRouter();
  const { startSample } = useSessionActions();

  function choose(sample: Sample): void {
    // A new session: forget any cached upload request from an earlier one.
    resetAnalysisRequests();
    startSample(sample.slug, sample.contractText, sample.level);
    router.push("/summoning");
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {SAMPLES.map((sample) => (
        <li key={sample.slug}>
          <button
            type="button"
            onClick={() => choose(sample)}
            className="flex h-full w-full flex-col gap-2 rounded-lg border border-white/15 bg-[var(--cc-surface)] p-4 text-left transition-colors hover:border-[var(--cc-sunrise)] hover:bg-white/5"
          >
            <span className="text-xl text-[var(--cc-sunrise)]">{sample.displayName}</span>
            <span className="cc-body text-sm text-[var(--cc-muted)]">{sample.teaser}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
