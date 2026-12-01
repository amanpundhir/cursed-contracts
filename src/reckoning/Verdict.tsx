// Verdict_Panel of The Reckoning (design §10, Requirements 14.1–14.5, 28.5).
//
// Order inside the panel, top to bottom:
//   1. the curse score (large) with the verdict beside it, and on the sunrise
//      path the "☀️ No curses found" celebration;
//   2. the Reckoning_Disclaimer as a full-size body paragraph, directly under
//      the verdict, so it is on screen at 1024×768 without scrolling (14.5);
//   3. the playthrough summary (only when played and haunted-house, 14.2–14.3);
//   4. sunrise only: Haunting Real_Findings as "Minor notes" (14.4).
//
// Presentational: plain props in, no session access, no hooks. Rendered inside
// ReckoningView (a Client Component), so it runs as client code too.
// Imports only from src/lib/ (the one-connection rule) and ./summary.
import { RECKONING_DISCLAIMER } from "@/lib/constants";
import { monsterDisplay } from "@/lib/monsters";
import type { Finding, LevelDescription, Verdict as VerdictText } from "@/lib/types";
import { playthroughSummary } from "./summary";

export interface VerdictProps {
  level: LevelDescription;
  playedGame: boolean;
  banishedChoices: Readonly<Record<number, number>>;
  ignoredIndices: readonly number[];
}

/** Verdict colour. Every option is used only for large text (≥ 24 px), where 3:1 contrast is enough. */
const VERDICT_COLOUR: Readonly<Record<VerdictText, string>> = {
  "Safe to sign": "var(--cc-sunrise)",
  "Negotiate first": "var(--cc-focus)",
  "Don't sign as written": "var(--cc-vampire)",
};

/** Integer 0..100, whatever the stored value. */
function displayScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

function isMinorNote(f: Finding): boolean {
  return f.monsterType !== "easter-egg" && f.severity === "Haunting";
}

export default function Verdict({ level, playedGame, banishedChoices, ignoredIndices }: VerdictProps) {
  const score = displayScore(level.curseScore);
  const summary = playthroughSummary(level, playedGame, banishedChoices, ignoredIndices);
  const isSunrise = level.path === "sunrise";
  const minorNotes = isSunrise ? level.allFindings.filter(isMinorNote) : [];

  return (
    <section
      aria-labelledby="verdict-heading"
      className="flex w-full flex-col gap-4 rounded-md border border-white/10 bg-[var(--cc-surface)] p-6"
    >
      <h2 id="verdict-heading" className="sr-only">
        Verdict
      </h2>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
        <p className="flex items-baseline gap-2" data-testid="curse-score">
          <span className="cc-display text-xl text-[var(--cc-muted)]">Curse score</span>
          <span className="cc-display text-6xl text-[var(--cc-text)]">{score}</span>
          <span className="cc-display text-xl text-[var(--cc-muted)]">/ 100</span>
        </p>
        <div className="flex flex-col gap-1">
          <p
            className="cc-display text-3xl"
            style={{ color: VERDICT_COLOUR[level.verdict] }}
            data-testid="verdict"
          >
            {level.verdict}
          </p>
          {isSunrise && (
            <p className="cc-display text-2xl text-[var(--cc-sunrise)]">
              <span aria-hidden="true">☀️</span> No curses found
            </p>
          )}
        </div>
      </div>

      <p className="cc-body text-lg text-[var(--cc-text)]">{RECKONING_DISCLAIMER}</p>

      {summary !== null && <p className="cc-body text-lg text-[var(--cc-text)]">{summary}</p>}

      {minorNotes.length > 0 && (
        <section aria-labelledby="minor-notes-heading" className="flex flex-col gap-2">
          <h3 id="minor-notes-heading" className="text-xl text-[var(--cc-sunrise)]">
            Minor notes
          </h3>
          <ul className="flex flex-col gap-2">
            {minorNotes.map((f, i) => {
              const display = monsterDisplay(f.monsterType);
              return (
                <li key={`${f.startIndex}-${i}`} className="cc-body flex flex-col gap-1">
                  <span className="cc-display text-[var(--cc-muted)]">
                    <span aria-hidden="true">{display.icon}</span> {display.name} · Haunting
                  </span>
                  <blockquote className="border-l-2 border-white/20 pl-3 italic">
                    “{f.quote}”
                  </blockquote>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
}
