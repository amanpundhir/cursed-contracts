// Clause_Card of The Reckoning (design §10, Requirements 15.9, 18.4–18.10, 19.1–19.3).
//
// Header (always visible): monster icon and name (😉 "Easter egg" for the
// joke clause), the Severity label (left out on the easter egg, where it
// means nothing), the quote in a <blockquote>, and a
// disclosure button with aria-expanded / aria-controls (18.6). An
// Unplaced_Finding also gets a note that its place in the text was not found.
//
// Body (when open): "The Curse", "Who it hurts" and "Breaking it" (18.5).
// - Real_Finding: "Breaking it" is a <fieldset> of native radio inputs, one
//   per rewrite plus "Keep it as written" (18.7). The checked option is
//   banishedChoices[index], or "keep" when there is none (18.8, Decision D8).
//   A rewrite calls onPick → recordBanish (18.9); "keep" calls onKeep →
//   clearChoice (18.10).
// - Easter_Egg_Finding: the wink note, then the explanation, and the rewrites
//   as a read-only list with no selection control (19.1–19.3).
//
// - Every card (easter egg included, Requirement 18.11) ends its body with
//   "Ask Madame Clause". It calls onAsk with the design §10 question
//   (cardQuestion, quote cut to 300 characters). It sends nothing itself:
//   ReckoningView turns it into a madameDraft, and the Madame_Clause_Panel
//   fills and focuses its box (18.12).
//
// The body is always in the DOM (with `hidden` when closed), so aria-controls
// always points at a real element and closed cards keep nothing in the Tab
// order.
//
// Presentational: plain props in, no session access. Imports only from
// src/lib/ (the one-connection rule) and ./ siblings.
import type { CSSProperties } from "react";
import { MONSTERS, SEVERITY_LABELS } from "@/lib/monsters";
import type { Finding } from "@/lib/types";
import { cardQuestion } from "./madameText";

export interface ClauseCardProps {
  /** The Finding_Index into Level.allFindings. */
  index: number;
  finding: Finding;
  /** False for an Unplaced_Finding (no highlight in the Glowing_Document). */
  placed: boolean;
  open: boolean;
  /** banishedChoices[index], or undefined when the Finding is not banished. */
  chosenRewrite: number | undefined;
  onToggle: (index: number) => void;
  onPick: (index: number, rewriteIndex: number) => void;
  onKeep: (index: number) => void;
  /** "Ask Madame Clause": the Finding_Index and the question for the panel's box. */
  onAsk: (index: number, question: string) => void;
}

/** Wording from design §10. */
export const EASTER_EGG_NOTE = "This one is a joke. It proves nobody reads the fine print.";
export const UNPLACED_NOTE = "We couldn't find this clause's exact place in the text.";

/** Ids used by the card; the Reckoning moves focus to the toggle by id. */
export function clauseCardIds(index: number) {
  const base = `clause-card-${index}`;
  return {
    card: base,
    title: `${base}-title`,
    toggle: `${base}-toggle`,
    body: `${base}-body`,
  };
}

export default function ClauseCard({
  index,
  finding,
  placed,
  open,
  chosenRewrite,
  onToggle,
  onPick,
  onKeep,
  onAsk,
}: ClauseCardProps) {
  const ids = clauseCardIds(index);
  const isEasterEgg = finding.monsterType === "easter-egg";
  const display = MONSTERS[finding.monsterType];
  const severity = SEVERITY_LABELS[finding.severity];
  const colour = `var(--cc-${finding.monsterType.toLowerCase()})`;
  const radioName = `${ids.card}-rewrite`;
  const checked: number | "keep" =
    chosenRewrite !== undefined && chosenRewrite >= 0 && chosenRewrite < finding.rewrites.length
      ? chosenRewrite
      : "keep";

  return (
    <article
      id={ids.card}
      aria-labelledby={ids.title}
      data-monster={finding.monsterType}
      className="flex min-w-0 flex-col gap-3 rounded-md border border-l-4 border-white/10 border-l-[var(--monster)] bg-[var(--cc-surface)] p-5"
      style={{ "--monster": colour } as CSSProperties}
    >
      <h3 id={ids.title} className="text-2xl text-[var(--cc-text)]">
        <span aria-hidden="true">{display.icon}</span> {display.name}
        {!isEasterEgg && (
          <>
            {" "}
            <span className="cc-display text-lg text-[var(--cc-muted)]">· {severity.label}</span>
          </>
        )}
      </h3>

      <blockquote className="cc-body min-w-0 whitespace-pre-wrap break-words border-l-2 border-white/20 pl-3 italic text-[var(--cc-text)]">
        “{finding.quote}”
      </blockquote>

      {!placed && <p className="cc-body text-[var(--cc-muted)]">{UNPLACED_NOTE}</p>}

      <div>
        <button
          id={ids.toggle}
          type="button"
          aria-expanded={open}
          aria-controls={ids.body}
          aria-describedby={ids.title}
          onClick={() => onToggle(index)}
          className="min-h-11 rounded-md border border-white/20 px-4 py-2 text-lg transition-colors hover:bg-white/10"
        >
          {open ? "Hide" : "Read the curse"}
        </button>
      </div>

      {/* Tailwind's preflight gives [hidden] display:none !important, so the
          flex class only applies while the card is open. */}
      <div id={ids.body} hidden={!open} className="flex flex-col gap-4">
        <section className="flex flex-col gap-1">
          <h4 className="text-xl text-[var(--cc-text)]">The Curse</h4>
          {isEasterEgg && (
            <p className="cc-body text-[var(--cc-text)]">
              <span aria-hidden="true">{MONSTERS["easter-egg"].icon}</span> {EASTER_EGG_NOTE}
            </p>
          )}
          <p className="cc-body text-[var(--cc-text)]">{finding.explanation}</p>
        </section>

        <section className="flex flex-col gap-1">
          <h4 className="text-xl text-[var(--cc-text)]">Who it hurts</h4>
          <p className="cc-body text-[var(--cc-text)]">{finding.whoItHurts}</p>
        </section>

        {isEasterEgg ? (
          <section className="flex flex-col gap-1">
            <h4 className="text-xl text-[var(--cc-text)]">Breaking it</h4>
            <ul className="cc-body flex list-disc flex-col gap-1 pl-6 text-[var(--cc-text)]">
              {finding.rewrites.map((rewrite, r) => (
                <li key={r} className="break-words">
                  {rewrite}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1 text-xl text-[var(--cc-text)]">Breaking it</legend>
            {finding.rewrites.map((rewrite, r) => (
              <label key={r} className="cc-body flex cursor-pointer items-start gap-3 text-[var(--cc-text)]">
                <input
                  type="radio"
                  name={radioName}
                  value={String(r)}
                  checked={checked === r}
                  onChange={() => onPick(index, r)}
                  className="mt-1.5 size-4 shrink-0 accent-[var(--cc-focus)]"
                />
                <span className="min-w-0 break-words">{rewrite}</span>
              </label>
            ))}
            <label className="cc-body flex cursor-pointer items-start gap-3 text-[var(--cc-text)]">
              <input
                type="radio"
                name={radioName}
                value="keep"
                checked={checked === "keep"}
                onChange={() => onKeep(index)}
                className="mt-1.5 size-4 shrink-0 accent-[var(--cc-focus)]"
              />
              <span>Keep it as written</span>
            </label>
          </fieldset>
        )}

        <div>
          <button
            type="button"
            aria-describedby={ids.title}
            onClick={() => onAsk(index, cardQuestion(finding))}
            className="min-h-11 rounded-md border border-[var(--cc-easter-egg)] px-4 py-2 text-lg transition-colors hover:bg-white/10"
          >
            <span aria-hidden="true">🔮</span> Ask Madame Clause
          </button>
        </div>
      </div>
    </article>
  );
}
