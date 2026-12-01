"use client";

// Client island of the Lures_Page (Requirements 10.1–10.7, 12.2, 12.4, 28.4).
//
// - Session not read yet (prerender / first hydration render): ThemedLoading,
//   so the build never touches sessionStorage.
// - No Active_Session: RecoveryScreen.
// - Active_Session: lure1 → lure2 → leaving. There is no third screen, no
//   countdown and no hidden button. On both lure screens the second button
//   leads toward The Reckoning and has the same size as the first.
//
// Cache Components hide this page with <Activity> instead of unmounting it.
// A useLayoutEffect cleanup resets the step to lure1 and clears the redirect
// timer when the page is hidden, so coming back to /lures always starts at
// Lure_One and never redirects on its own. playedGame is never touched.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { sessionStatus } from "@/lib/session";
import { useSessionState } from "@/lib/useSession";
import RecoveryScreen from "./RecoveryScreen";
import ThemedLoading from "./ThemedLoading";

type LureStep = "lure1" | "lure2" | "leaving";

/** Requirement 10.4 allows up to 2,500 ms; 1,500 ms leaves time to read the line. */
const LEAVING_REDIRECT_MS = 1500;

const LURE_ONE_LINE = "You came all the way to a haunted house… to read a table?";
const LURE_TWO_LINE = "It's two minutes. The ghosts are mostly friendly. Mostly.";
const LEAVING_LINE = "Fine. Go. We'll be here.";

// Same size for both buttons on a screen (same base class as ChoiceClient).
const BUTTON_CLASS =
  "cc-display flex min-h-14 w-full items-center justify-center rounded-md border px-6 py-3 text-xl sm:w-72";
const PLAY_CLASS = `${BUTTON_CLASS} border-[var(--cc-sunrise)] bg-[var(--cc-sunrise)]/10 text-[var(--cc-sunrise)] hover:bg-[var(--cc-sunrise)]/20`;
const RESULTS_CLASS = `${BUTTON_CLASS} border-white/20 text-[var(--cc-muted)] hover:bg-white/5`;

export default function LuresClient() {
  const router = useRouter();
  const session = useSessionState();
  const [step, setStep] = useState<LureStep>("lure1");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Element to focus after the player moves to a new step (null on first show,
  // where PageHeading already takes focus).
  const focusTargetRef = useRef<HTMLElement | null>(null);
  const movedRef = useRef(false);

  // "leaving": show the line, then go to The Reckoning without another click.
  useEffect(() => {
    if (step !== "leaving") return;
    const timer = setTimeout(() => router.push("/reckoning"), LEAVING_REDIRECT_MS);
    timerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [step, router]);

  // Keyboard users: after a step change, focus moves to the new step's line.
  useEffect(() => {
    if (!movedRef.current) return;
    movedRef.current = false;
    focusTargetRef.current?.focus();
  }, [step]);

  // Runs when Activity hides the page (and on unmount): start fresh next time.
  useLayoutEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      movedRef.current = false;
      setStep("lure1");
    };
  }, []);

  if (session === null) return <ThemedLoading />;
  if (sessionStatus(session) !== "active" || session.level === null) return <RecoveryScreen />;

  function goTo(next: LureStep): void {
    movedRef.current = true;
    setStep(next);
  }

  if (step === "leaving") {
    return (
      <p
        ref={(el) => {
          focusTargetRef.current = el;
        }}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        className="cc-display text-2xl text-[var(--cc-muted)] focus:outline-none"
      >
        {LEAVING_LINE}
      </p>
    );
  }

  const isLureOne = step === "lure1";

  return (
    <section aria-labelledby="lure-line" className="flex w-full flex-col items-center gap-8">
      {isLureOne && (
        <span role="img" aria-label="A sad little ghost" className="cc-bob inline-block text-7xl">
          👻
        </span>
      )}
      <h2
        id="lure-line"
        ref={(el) => {
          focusTargetRef.current = el;
        }}
        tabIndex={-1}
        className="cc-display text-2xl text-[var(--cc-text)] focus:outline-none"
      >
        {isLureOne ? LURE_ONE_LINE : LURE_TWO_LINE}
      </h2>
      <div className="flex w-full flex-col items-center justify-center gap-4 sm:flex-row">
        <Link href="/game" className={PLAY_CLASS}>
          {isLureOne ? "Fine, I'll play" : "Okay, okay"}
        </Link>
        <button
          type="button"
          onClick={() => goTo(isLureOne ? "lure2" : "leaving")}
          className={RESULTS_CLASS}
        >
          {isLureOne ? "Still no" : "Show me the results"}
        </button>
      </div>
    </section>
  );
}
