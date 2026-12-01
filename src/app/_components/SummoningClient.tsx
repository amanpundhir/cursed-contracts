"use client";

// Client island of the Summoning_Page (Requirements 8, 12.1, 12.4, 27.4).
//
// - Session not read yet (prerender / first hydration render): ThemedLoading.
// - Empty session: RecoveryScreen.
// - Active_Session (a Sample, or an upload already analysed): wait 900 ms,
//   then router.replace("/choice"). No request is sent (Requirement 8.3).
//   replace keeps the Summoning page out of the back-button history.
// - Pending_Upload: requestAnalysis(text, attempt). The analysis client
//   caches one promise per (text, attempt), so Strict Mode double effects and
//   <Activity> hide/show never send a second request (Requirement 8.4).
//
// Cache Components hide this page with <Activity> instead of unmounting it.
// Effects are cleaned up on hide, so the timer is cleared and a late result
// is ignored. The error banner is cleared in a useLayoutEffect cleanup, so a
// later visit never shows a stale error.
import { useEffect, useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  requestAnalysis,
  resetAnalysisRequests,
  type AnalysisOutcome,
} from "@/lib/analysisClient";
import { sessionStatus } from "@/lib/session";
import { useSessionActions, useSessionState } from "@/lib/useSession";
import Candle from "./Candle";
import RecoveryScreen from "./RecoveryScreen";
import ThemedLoading from "./ThemedLoading";

/** Under the 1,500 ms limit of Requirement 8.3, long enough to see the candle. */
const ACTIVE_REDIRECT_MS = 900;

const STATUS_LINE = "Summoning the spirits…";
const MSG_NO_ANSWER = "The spirits would not answer.";
const MSG_TRY_LATER = "Please try again in a moment.";

type FailedOutcome = Extract<AnalysisOutcome, { ok: false }>;

/** A failure for one (text, attempt), so it never shows for a different request. */
interface Failure {
  text: string;
  attempt: number;
  outcome: FailedOutcome;
}

function ErrorLines({ outcome }: { outcome: FailedOutcome }) {
  if (outcome.kind === "rate-limited") {
    const unit = outcome.retryAfterSec === 1 ? "second" : "seconds";
    return (
      <p className="cc-display text-xl">
        The spirits need a rest. Please wait {outcome.retryAfterSec} {unit} and try again.
      </p>
    );
  }
  return (
    <>
      <p className="cc-display text-xl">{MSG_NO_ANSWER}</p>
      <p className="cc-body">{outcome.message ?? MSG_TRY_LATER}</p>
    </>
  );
}

export default function SummoningClient() {
  const router = useRouter();
  const session = useSessionState();
  const { completeAnalysis } = useSessionActions();

  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);

  const status = session === null ? null : sessionStatus(session);
  const text = session?.contractText ?? "";

  // Active_Session: short pause on the candle, then the Choice page.
  useEffect(() => {
    if (status !== "active") return;
    const timer = setTimeout(() => router.replace("/choice"), ACTIVE_REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [status, router]);

  // Pending_Upload: one request per (text, attempt).
  useEffect(() => {
    if (status !== "pending") return;
    let cancelled = false;
    void requestAnalysis(text, attempt).then((outcome) => {
      if (cancelled) return;
      if (outcome.ok) {
        // completeAnalysis ignores the level if the session moved on to another text.
        completeAnalysis(text, outcome.level);
        router.replace("/choice");
      } else {
        setFailure({ text, attempt, outcome });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [status, text, attempt, completeAnalysis, router]);

  // Runs when Activity hides the page (and on unmount): no stale error later.
  useLayoutEffect(() => {
    return () => setFailure(null);
  }, []);

  if (session === null) return <ThemedLoading />;
  if (status === "empty") return <RecoveryScreen />;

  const shownFailure =
    status === "pending" && failure !== null && failure.text === text && failure.attempt === attempt
      ? failure
      : null;

  function tryAgain(): void {
    setFailure(null);
    setAttempt((a) => a + 1);
  }

  function backToStart(): void {
    // The Pending_Upload stays in the session, so the Landing form is prefilled.
    resetAnalysisRequests();
    router.push("/");
  }

  return (
    <div className="flex flex-col items-center gap-6">
      {/* One candle for pending, active and error states (Requirement 8.1). */}
      <Candle />
      <p role="status" aria-live="polite" className="cc-body text-lg text-[var(--cc-muted)]">
        {shownFailure === null ? STATUS_LINE : ""}
      </p>

      <div role="alert" className="flex flex-col gap-2 text-[var(--cc-vampire)]">
        {shownFailure !== null && <ErrorLines outcome={shownFailure.outcome} />}
      </div>

      {shownFailure !== null && (
        <div className="flex flex-wrap justify-center gap-4">
          <button
            type="button"
            onClick={tryAgain}
            className="rounded-md border border-[var(--cc-sunrise)] px-5 py-2 text-lg text-[var(--cc-sunrise)] hover:bg-white/10"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={backToStart}
            className="rounded-md border border-white/30 px-5 py-2 text-lg text-[var(--cc-text)] hover:bg-white/10"
          >
            Back to the start
          </button>
        </div>
      )}
    </div>
  );
}
