"use client";

// Client island of the Choice_Page (Requirements 9.1–9.7, 12.2, 12.4).
//
// - Session not read yet (prerender / first hydration render): ThemedLoading,
//   so the build never touches sessionStorage.
// - No Active_Session: RecoveryScreen.
// - Active_Session: document title, other party, room preview (or the quiet
//   sunrise line), play time, and the two choices.
//
// The two choices are <Link>s (the Next.js docs recommend Link over
// router.push for plain navigation). Both have the same size so the results
// choice is never hidden or harder to hit; only its colour and emoji are sad.
import Link from "next/link";
import { formatHouseSummary, formatPlayTime } from "@/lib/format";
import { monsterDisplay } from "@/lib/monsters";
import { sessionStatus } from "@/lib/session";
import type { RoomMonsterType } from "@/lib/types";
import { useSessionState } from "@/lib/useSession";
import RecoveryScreen from "./RecoveryScreen";
import ThemedLoading from "./ThemedLoading";

const QUIET_LINE = "The house seems quiet… suspiciously quiet.";

/** CSS variable for a monster colour, e.g. Vampire → var(--cc-vampire). */
function monsterColour(type: RoomMonsterType): string {
  return `var(--cc-${type.toLowerCase()})`;
}

const CHOICE_CLASS =
  "cc-display flex min-h-14 w-full items-center justify-center rounded-md border px-6 py-3 text-xl sm:w-72";

export default function ChoiceClient() {
  const session = useSessionState();

  if (session === null) return <ThemedLoading />;
  if (sessionStatus(session) !== "active" || session.level === null) return <RecoveryScreen />;

  const level = session.level;

  return (
    <div className="flex w-full flex-col items-center gap-8">
      <section aria-labelledby="choice-document" className="flex flex-col gap-1">
        <h2 id="choice-document" className="text-3xl">
          {level.documentTitle}
        </h2>
        <p className="cc-body text-[var(--cc-muted)]">with {level.otherPartyName}</p>
      </section>

      {level.path === "haunted-house" ? (
        <section aria-labelledby="choice-house" className="flex flex-col items-center gap-3">
          <h2 id="choice-house" className="text-2xl text-[var(--cc-sunrise)]">
            {formatHouseSummary(level)}
          </h2>
          <ul className="flex flex-col gap-2">
            {level.rooms.map((room) => {
              const display = monsterDisplay(room.monsterType);
              return (
                <li
                  key={room.monsterType}
                  className="cc-display text-xl"
                  style={{ color: monsterColour(room.monsterType) }}
                >
                  <span aria-hidden="true">{display.icon}</span> {display.name}
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <p className="cc-display text-2xl text-[var(--cc-sunrise)]">{QUIET_LINE}</p>
      )}

      <p className="cc-body text-lg">
        Play time: {formatPlayTime(level.estimatedDurationSec)}
      </p>

      <div className="flex w-full flex-col items-center justify-center gap-4 sm:flex-row">
        <Link
          href="/game"
          className={`${CHOICE_CLASS} border-[var(--cc-sunrise)] bg-[var(--cc-sunrise)]/10 text-[var(--cc-sunrise)] hover:bg-[var(--cc-sunrise)]/20`}
        >
          Enter the house… if you dare
        </Link>
        <Link
          href="/lures"
          className={`${CHOICE_CLASS} border-white/20 text-[var(--cc-muted)] hover:bg-white/5`}
        >
          <span aria-hidden="true">😢</span>&nbsp;Just show me the results
        </Link>
      </div>
    </div>
  );
}
