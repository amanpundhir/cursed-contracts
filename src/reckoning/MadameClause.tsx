// Madame_Clause_Panel of The Reckoning (design §10, Requirements 18.12,
// 21.1–21.3, 21.5–21.9, 25.1, 25.4, 25.5, 25.7, 27.4, 28.4, 28.5).
//
// - 🔮 heading, welcome line and the privacy notice (21.1, 21.2).
// - Three starter buttons (21.3). Design §10 does not say they send, so a
//   starter only fills the box and focuses it; the player still presses
//   "Ask". Nothing is sent without that press (or Enter in the box).
// - A <form> with a labelled <textarea maxLength=500> and an "Ask" button.
//   Enter submits, Shift+Enter adds a line (21.9).
// - While a reply is pending, "Ask" is disabled and a polite role="status"
//   says "Madame Clause gazes into the crystal ball…" (21.5).
// - Each reply shows the focus clause quote (when one was set), the answer as
//   paragraphs, each `quotes` entry as a <blockquote> and the questions list
//   (21.6, 21.7).
// - Failures (Requirement 25): offline → in-character line in role="alert"
//   plus the Offline_Notes built in the browser; rate-limited → the wait in
//   seconds; rejected → the route's message in role="alert". The question
//   stays in the box for every failure. Nothing here touches the other
//   sections (25.7).
// - The conversation lives in useState only, never in sessionStorage (21.8).
//
// A Clause_Card's "Ask Madame Clause" sets ReckoningView's madameDraft. A new
// `nonce` fills the box and sets the focus clause during render (the React
// "adjust state when a prop changes" pattern), and an effect focuses the box
// and scrolls it into view (instant under reduced motion / Calm_Mode).
//
// Cache Components hide this page with <Activity> instead of unmounting it.
// A useLayoutEffect cleanup clears the pending state and makes any reply that
// arrives while hidden (or for an older contract) be ignored. The
// conversation itself is intentional state and is kept while hidden. When
// the contract text changes under a still-mounted panel, the conversation is
// reset so a new contract never shows old answers.
//
// Imports only from src/lib/ (the one-connection rule), React and ./ siblings.
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { MADAME_MAX_QUESTION_CHARS } from "@/lib/constants";
import { MONSTERS, SEVERITY_LABELS } from "@/lib/monsters";
import type { LevelDescription, MadameMessage, MadameReply } from "@/lib/types";
import { askMadame, buildMadameRequest } from "./madameClient";
import {
  answerParagraphs,
  otherPartyLabel,
  rateLimitedMessage,
  starterQuestions,
  withDisclaimer,
} from "./madameText";
import { buildOfflineNotes } from "./offlineNotes";

/** Set by a Clause_Card's "Ask Madame Clause" button (design §10). */
export interface MadameDraft {
  question: string;
  focusIndex: number;
  nonce: number;
}

export interface MadameClauseProps {
  level: LevelDescription;
  contractText: string;
  draft: MadameDraft | null;
}

/** Wording from design §10. */
export const MADAME_WELCOME =
  "Sit, sit. The crystal ball has read your contract. Ask me anything about it.";
export const MADAME_NOTICE =
  "Asking sends your question and the document text to our AI. Nothing is stored.";
export const MADAME_PENDING = "Madame Clause gazes into the crystal ball…";
export const MADAME_OFFLINE =
  "The spirits are silent tonight. Here is what I can tell you without them:";
export const MADAME_OFFLINE_HELP =
  "Madame Clause could not be reached just now. Your question is still in the box, so you can try again in a moment.";
export const MADAME_EMPTY_QUESTION =
  "The crystal ball needs a question, dearie. Type one in the box, or pick a starter question.";
export const MADAME_ANSWERED = "Madame Clause has answered.";

interface Turn {
  id: number;
  question: string;
  /** Quote of the focus clause sent with this question, if any. */
  focusQuote: string | null;
  reply: MadameReply;
}

type Notice =
  | { kind: "offline" }
  | { kind: "rate-limited"; seconds: number }
  | { kind: "rejected"; message: string };

function prefersInstantScroll(): boolean {
  const calm = document.documentElement.dataset.calm === "true";
  const reduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return calm || reduced;
}

export default function MadameClause({ level, contractText, draft }: MadameClauseProps) {
  const uid = useId();
  const ids = {
    heading: "madame-clause-heading",
    box: "madame-question",
    focus: `${uid}-focus`,
  };
  const findings = level.allFindings;

  const [question, setQuestion] = useState("");
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [status, setStatus] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Bumped on hide, unmount and contract change: a reply whose number no
  // longer matches is ignored.
  const requestSeq = useRef(0);
  const nextTurnId = useRef(1);

  // A new contract under the same mounted panel: start a fresh conversation.
  const [owner, setOwner] = useState(contractText);
  if (owner !== contractText) {
    setOwner(contractText);
    setQuestion("");
    setFocusIndex(null);
    setTurns([]);
    setPending(false);
    setNotice(null);
    setStatus("");
  }

  // A new draft from a Clause_Card: fill the box and set the focus clause.
  // A draft that already existed when the panel mounted is not replayed.
  const [seenNonce, setSeenNonce] = useState<number | null>(draft?.nonce ?? null);
  if (draft !== null && draft.nonce !== seenNonce) {
    setSeenNonce(draft.nonce);
    setQuestion(draft.question.slice(0, MADAME_MAX_QUESTION_CHARS));
    setFocusIndex(draft.focusIndex >= 0 && draft.focusIndex < findings.length ? draft.focusIndex : null);
    setNotice(null);
  }

  // Focus and scroll once per new draft. The ref stops Activity's re-run of
  // effects on show from jumping back to the box.
  const focusedNonce = useRef<number | null>(draft?.nonce ?? null);
  useEffect(() => {
    if (draft === null || focusedNonce.current === draft.nonce) return;
    focusedNonce.current = draft.nonce;
    const box = textareaRef.current;
    if (box === null) return;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: "center", behavior: prefersInstantScroll() ? "auto" : "smooth" });
  }, [draft]);

  // Hide (Activity), unmount or a new contract: forget the pending request.
  useLayoutEffect(() => {
    return () => {
      requestSeq.current += 1;
      setPending(false);
      setStatus("");
    };
  }, [contractText]);

  function fillStarter(text: string) {
    setQuestion(text);
    setFocusIndex(null);
    setNotice(null);
    textareaRef.current?.focus();
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (pending) return;
    const asked = question.trim();
    if (asked.length === 0) {
      setNotice({ kind: "rejected", message: MADAME_EMPTY_QUESTION });
      return;
    }

    const history: MadameMessage[] = turns.flatMap((turn) => [
      { role: "user" as const, text: turn.question },
      { role: "madame" as const, text: turn.reply.answer },
    ]);
    const body = buildMadameRequest(level, contractText, asked, focusIndex, history);
    const focusQuote = body.focusIndex !== undefined ? findings[body.focusIndex].quote : null;

    requestSeq.current += 1;
    const mine = requestSeq.current;
    setPending(true);
    setNotice(null);
    setStatus(MADAME_PENDING);

    const outcome = await askMadame(body);
    if (requestSeq.current !== mine) return; // hidden, unmounted or a new contract

    setPending(false);
    if (outcome.ok) {
      const reply: MadameReply = { ...outcome.reply, answer: withDisclaimer(outcome.reply.answer) };
      const id = nextTurnId.current;
      nextTurnId.current += 1;
      setTurns((prev) => [...prev, { id, question: asked, focusQuote, reply }]);
      setQuestion("");
      setFocusIndex(null);
      setStatus(MADAME_ANSWERED);
      return;
    }
    setStatus("");
    if (outcome.kind === "offline") setNotice({ kind: "offline" });
    else if (outcome.kind === "rate-limited") setNotice({ kind: "rate-limited", seconds: outcome.retryAfterSec });
    else setNotice({ kind: "rejected", message: outcome.message });
  }

  function onBoxKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  const partyLabel = otherPartyLabel(level.otherPartyName);
  const focusFinding = focusIndex !== null ? findings[focusIndex] : undefined;
  const offlineNotes = notice?.kind === "offline" ? buildOfflineNotes(level) : null;

  return (
    <section
      id="madame-clause"
      aria-labelledby={ids.heading}
      data-testid="madame-clause"
      className="flex w-full min-w-0 flex-col gap-4 rounded-md border border-[var(--cc-easter-egg)]/40 bg-[var(--cc-surface)] p-5"
    >
      <h2 id={ids.heading} className="text-3xl text-[var(--cc-text)]">
        <span aria-hidden="true">🔮</span> Madame Clause
      </h2>
      <p className="cc-body text-[var(--cc-text)]">{MADAME_WELCOME}</p>
      <p className="cc-body text-[var(--cc-muted)]">{MADAME_NOTICE}</p>

      {turns.length > 0 && (
        <ol aria-label="Your conversation with Madame Clause" className="flex min-w-0 flex-col gap-4">
          {turns.map((turn) => (
            <li key={turn.id} className="flex min-w-0 flex-col gap-3 rounded-md border border-white/10 bg-black/20 p-4">
              <p className="cc-body break-words text-[var(--cc-muted)]">
                <span className="font-bold">You asked:</span> {turn.question}
              </p>
              {turn.focusQuote !== null && (
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="cc-body text-[var(--cc-muted)]">About this clause:</p>
                  <blockquote className="cc-body min-w-0 whitespace-pre-wrap break-words border-l-2 border-white/20 pl-3 italic text-[var(--cc-text)]">
                    “{turn.focusQuote}”
                  </blockquote>
                </div>
              )}
              <div className="flex min-w-0 flex-col gap-2" data-testid="madame-answer">
                {answerParagraphs(turn.reply.answer).map((paragraph, p) => (
                  <p key={p} className="cc-body break-words text-[var(--cc-text)]">
                    {paragraph}
                  </p>
                ))}
              </div>
              {turn.reply.quotes.map((quote, q) => (
                <blockquote
                  key={q}
                  className="cc-body min-w-0 whitespace-pre-wrap break-words border-l-2 border-[var(--cc-easter-egg)] pl-3 italic text-[var(--cc-text)]"
                >
                  “{quote}”
                </blockquote>
              ))}
              {turn.reply.questionsForOtherParty.length > 0 && (
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="text-xl text-[var(--cc-text)]">Questions to ask {partyLabel}</h3>
                  <ul className="cc-body flex list-disc flex-col gap-1 pl-6 text-[var(--cc-text)]">
                    {turn.reply.questionsForOtherParty.map((q, i) => (
                      <li key={i} className="break-words">
                        {q}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-col gap-2">
        <p className="cc-body text-[var(--cc-muted)]">Not sure what to ask? Try one of these:</p>
        <div className="flex flex-wrap gap-2">
          {starterQuestions(level.otherPartyName).map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => fillStarter(starter)}
              className="cc-body min-h-11 rounded-md border border-white/20 px-4 py-2 text-left transition-colors hover:bg-white/10"
            >
              {starter}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={submit} className="flex min-w-0 flex-col gap-2">
        <label htmlFor={ids.box} className="text-xl text-[var(--cc-text)]">
          Your question for Madame Clause
        </label>
        {focusFinding !== undefined && (
          <div id={ids.focus} className="cc-body flex flex-wrap items-center gap-2 text-[var(--cc-muted)]">
            <span>
              Asking about the{" "}
              <span aria-hidden="true">{MONSTERS[focusFinding.monsterType].icon}</span>{" "}
              {MONSTERS[focusFinding.monsterType].name}
              {focusFinding.monsterType !== "easter-egg" && ` ${SEVERITY_LABELS[focusFinding.severity].label}`} clause.
            </span>
            <button
              type="button"
              onClick={() => setFocusIndex(null)}
              className="min-h-11 rounded-md border border-white/20 px-3 py-1 transition-colors hover:bg-white/10"
            >
              Ask about the whole contract instead
            </button>
          </div>
        )}
        <textarea
          ref={textareaRef}
          id={ids.box}
          name="question"
          maxLength={MADAME_MAX_QUESTION_CHARS}
          rows={3}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={onBoxKeyDown}
          aria-describedby={focusFinding !== undefined ? ids.focus : undefined}
          className="cc-body block w-full min-w-0 max-w-full resize-y rounded-md border border-white/20 bg-black/30 p-3 text-[var(--cc-text)]"
        />
        <p className="cc-body text-sm text-[var(--cc-muted)]">
          Enter asks. Shift+Enter starts a new line. {question.length} / {MADAME_MAX_QUESTION_CHARS}
        </p>
        <div>
          <button
            type="submit"
            disabled={pending}
            className="cc-display min-h-11 rounded-md border border-[var(--cc-easter-egg)] bg-[var(--cc-easter-egg)]/10 px-6 py-2 text-xl text-[var(--cc-text)] transition-colors hover:bg-[var(--cc-easter-egg)]/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Ask
          </button>
        </div>
      </form>

      <p role="status" aria-live="polite" data-testid="madame-status" className="cc-body min-h-6 text-[var(--cc-text)]">
        {status}
      </p>

      {notice?.kind === "rejected" && (
        <p role="alert" className="cc-body break-words text-[var(--cc-text)]">
          {notice.message}
        </p>
      )}

      {notice?.kind === "rate-limited" && (
        <p role="alert" className="cc-body text-[var(--cc-text)]">
          {rateLimitedMessage(notice.seconds)}
        </p>
      )}

      {offlineNotes !== null && (
        <div className="flex min-w-0 flex-col gap-3" data-testid="madame-offline">
          <p role="alert" className="cc-body text-[var(--cc-text)]">
            {MADAME_OFFLINE}
          </p>
          <p className="cc-body text-[var(--cc-text)]">{offlineNotes.intro}</p>
          {offlineNotes.items.length > 0 && (
            <ul className="flex min-w-0 flex-col gap-3">
              {offlineNotes.items.map((item, i) => (
                <li key={i} className="flex min-w-0 flex-col gap-1">
                  <p className="text-lg text-[var(--cc-text)]">
                    <span aria-hidden="true">{MONSTERS[item.monsterType].icon}</span> {MONSTERS[item.monsterType].name}
                  </p>
                  <blockquote className="cc-body min-w-0 whitespace-pre-wrap break-words border-l-2 border-white/20 pl-3 italic text-[var(--cc-text)]">
                    “{item.quote}”
                  </blockquote>
                  <p className="cc-body break-words text-[var(--cc-text)]">{item.explanation}</p>
                </li>
              ))}
            </ul>
          )}
          <p className="cc-body text-[var(--cc-text)]">{offlineNotes.closing}</p>
          <p className="cc-body text-[var(--cc-muted)]">{MADAME_OFFLINE_HELP}</p>
        </div>
      )}
    </section>
  );
}
