"use client";

// Client island of The Reckoning (design §10, Requirements 13.1–13.4, 12.2, 12.4).
//
// - Session not read yet (prerender / first hydration render): the `loading`
//   slot, so the build never touches sessionStorage.
// - No Active_Session: the `recovery` slot.
// - Active_Session: the sections in Requirement 13.1 order, then
//   "Try another contract". The same tree renders whether playedGame is true
//   or false; only the playthrough summary inside Verdict differs (13.2).
//
// Why slots: the one-connection rule lets src/reckoning/ import only from
// src/lib/ (plus React and next/navigation). ThemedLoading and RecoveryScreen
// live in src/app/_components/, so the server page passes them in as props
// (the documented "pass Server Components as a prop to a Client Component"
// pattern) instead of this file importing them.
//
// UI state owned here (design §10): openCards, filter and madameDraft.
// Curse_List reads openCards and filter. A Clause_Card's "Ask Madame Clause"
// sets madameDraft with a fresh nonce; the Madame_Clause_Panel, a floating
// bottom-right widget rendered last, reacts to the nonce by opening, then
// filling and focusing its question box (18.12). "Try another contract" resets all of
// them, because under cacheComponents this view stays mounted (hidden) and
// would otherwise carry old card state into the next contract.
//
// Activating a document highlight (Requirement 15.7): reset a filter that
// hides the card to "All", open the card, then after React has rendered it,
// scroll to it and focus its disclosure button. The card may not exist in
// the DOM until that render, so the index waits in a ref and an effect,
// triggered by a counter, does the focusing in the next animation frame.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { resetAnalysisRequests } from "@/lib/analysisClient";
import { sessionStatus } from "@/lib/session";
import { useSessionActions, useSessionState } from "@/lib/useSession";
import { clauseCardIds } from "./ClauseCard";
import CurseList, { type CurseFilter } from "./CurseList";
import ExorcismKit from "./ExorcismKit";
import GlowingDocument from "./GlowingDocument";
import MadameClause, { type MadameDraft } from "./MadameClause";
import Verdict from "./Verdict";

export interface ReckoningViewProps {
  /** Shown while the session is being read (Requirement 12.4). */
  loading: ReactNode;
  /** Shown when there is no Active_Session (Requirement 12.2). */
  recovery: ReactNode;
}

export default function ReckoningView({ loading, recovery }: ReckoningViewProps) {
  const router = useRouter();
  const session = useSessionState();
  const { clearSession, updatePreferences, recordBanish, clearChoice } = useSessionActions();

  // Hooks run before the early returns below (rules of hooks).
  const [openCards, setOpenCards] = useState<ReadonlySet<number>>(() => new Set());
  const [filter, setFilter] = useState<CurseFilter>("all");
  const [madameDraft, setMadameDraft] = useState<MadameDraft | null>(null);
  // Card waiting to be scrolled to and focused, and a counter that re-runs
  // the effect even when activating the same, already open card again.
  const pendingFocus = useRef<number | null>(null);
  const [focusRequests, setFocusRequests] = useState(0);

  useEffect(() => {
    if (focusRequests === 0) return;
    // The ref is cleared only after focusing, so a cancelled frame (Strict
    // Mode re-running the effect) still focuses on the next run, and showing
    // the page again later (Activity) does not scroll back to an old card.
    const frame = requestAnimationFrame(() => {
      const index = pendingFocus.current;
      if (index === null) return;
      pendingFocus.current = null;
      const ids = clauseCardIds(index);
      document.getElementById(ids.card)?.scrollIntoView({ block: "start" });
      document.getElementById(ids.toggle)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequests]);

  if (session === null) return <>{loading}</>;
  if (sessionStatus(session) !== "active" || session.level === null) return <>{recovery}</>;

  const level = session.level;
  const findings = level.allFindings;
  const reading = session.preferences.highContrastReading;

  function toggleCard(findingIndex: number) {
    setOpenCards((prev) => {
      const next = new Set(prev);
      if (next.has(findingIndex)) next.delete(findingIndex);
      else next.add(findingIndex);
      return next;
    });
  }

  // A document highlight opens that Finding's Clause_Card and focuses it (15.7).
  function activateClause(findingIndex: number) {
    const finding = findings[findingIndex];
    if (finding === undefined) return;
    if (filter !== "all" && filter !== finding.monsterType) setFilter("all");
    setOpenCards((prev) => (prev.has(findingIndex) ? prev : new Set(prev).add(findingIndex)));
    pendingFocus.current = findingIndex;
    setFocusRequests((n) => n + 1);
  }

  // "Ask Madame Clause" on a card: hand the question to the panel. Nothing is
  // sent until the player presses "Ask". The nonce always grows, so asking
  // about the same card twice still refills and refocuses the box.
  function askAbout(findingIndex: number, question: string) {
    const now = Date.now();
    setMadameDraft((prev) => ({
      question,
      focusIndex: findingIndex,
      nonce: Math.max(now, (prev?.nonce ?? 0) + 1),
    }));
  }

  function tryAnother() {
    setOpenCards(new Set());
    setFilter("all");
    setMadameDraft(null);
    pendingFocus.current = null;
    clearSession();
    resetAnalysisRequests();
    router.push("/");
  }

  return (
    <div className="cc-reckoning flex w-full flex-col gap-8 pb-24">
      {/* Full-width verdict banner on top. */}
      <Verdict
        level={level}
        playedGame={session.playedGame}
        banishedChoices={session.banishedChoices}
        ignoredIndices={session.ignoredIndices}
      />
      {/* Desktop workspace: the document on the left (sticky, scrolls on its
          own), the curse list and the kit beside it on the right. Below lg
          the sections stack in Requirement 13.1 order. */}
      <div className="flex min-w-0 flex-col gap-10 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
        <div className="cc-reckoning-doc min-w-0 lg:sticky lg:top-4 lg:col-span-7 lg:flex lg:max-h-[calc(100dvh-2rem)] lg:flex-col">
          <GlowingDocument
            text={session.contractText}
            findings={findings}
            banishedChoices={session.banishedChoices}
            reading={reading}
            onActivate={activateClause}
            onToggleReading={() => updatePreferences({ highContrastReading: !reading })}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-10 lg:col-span-5">
          <CurseList
            findings={findings}
            textLength={session.contractText.length}
            filter={filter}
            openCards={openCards}
            banishedChoices={session.banishedChoices}
            onFilter={setFilter}
            onToggle={toggleCard}
            onPick={recordBanish}
            onKeep={clearChoice}
            onAsk={askAbout}
          />
          {/* Fresh props from the store on every change, so the kit updates as
              soon as a rewrite is picked or cleared (Requirement 20.2). */}
          <ExorcismKit level={level} banishedChoices={session.banishedChoices} />
        </div>
      </div>
      <div className="flex justify-center">
        <button
          type="button"
          onClick={tryAnother}
          className="cc-display cc-ember-button flex min-h-14 w-full items-center justify-center rounded-md px-6 py-3 text-xl text-[var(--cc-sunrise)] sm:w-72"
        >
          Try another contract
        </button>
      </div>
      {/* Floating bottom-right widget, last in the DOM so Tab reaches it after
          the page. Its conversation stays in its own useState only, never in
          the session (Requirement 21.8). */}
      <MadameClause level={level} contractText={session.contractText} draft={madameDraft} />
    </div>
  );
}