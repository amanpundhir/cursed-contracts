"use client";

// Client island of the Game_Placeholder (Requirements 11.1–11.6, 12.2, 12.4).
// A stand-in for the 3D house until the game spec is built.
//
// - Session not read yet (prerender / first hydration render): ThemedLoading,
//   so the build never touches sessionStorage.
// - No Active_Session: RecoveryScreen.
// - haunted-house: the planned rooms in Level order, each with icon, name,
//   a Monster_Colour swatch and the boss ghost's curse line.
// - sunrise: one line saying the sunrise ending will play here.
//
// "Proceed to The Reckoning" is a <button> (not a <Link>) because it must
// record playedGame = true in the session before navigating.
//
// Data comes only from src/lib/ (Requirement 11.6): never from src/analysis/,
// src/level/ or src/reckoning/.
import { useRouter } from "next/navigation";
import { monsterDisplay } from "@/lib/monsters";
import { sessionStatus } from "@/lib/session";
import type { RoomMonsterType } from "@/lib/types";
import { useSessionActions, useSessionState } from "@/lib/useSession";
import RecoveryScreen from "./RecoveryScreen";
import ThemedLoading from "./ThemedLoading";

const SUNRISE_LINE = "The sunrise ending will play here.";

/** CSS variable for a monster colour, e.g. Vampire → var(--cc-vampire). */
function monsterColour(type: RoomMonsterType): string {
  return `var(--cc-${type.toLowerCase()})`;
}

export default function GamePlaceholderClient() {
  const router = useRouter();
  const session = useSessionState();
  const { markGamePlayed } = useSessionActions();

  if (session === null) return <ThemedLoading />;
  if (sessionStatus(session) !== "active" || session.level === null) return <RecoveryScreen />;

  const level = session.level;

  function proceed() {
    markGamePlayed();
    router.push("/reckoning");
  }

  return (
    <div className="flex w-full flex-col items-center gap-8">
      {level.path === "haunted-house" ? (
        <section aria-labelledby="game-rooms" className="flex w-full flex-col items-center gap-4">
          <h2 id="game-rooms" className="text-2xl text-[var(--cc-sunrise)]">
            Rooms waiting for you
          </h2>
          <ol className="flex w-full flex-col gap-3 text-left">
            {level.rooms.map((room, i) => {
              const display = monsterDisplay(room.monsterType);
              const colour = monsterColour(room.monsterType);
              return (
                <li
                  key={room.monsterType}
                  className="flex items-start gap-3 rounded-md border border-white/10 bg-[var(--cc-surface)] p-4"
                >
                  <span
                    aria-hidden="true"
                    className="mt-1 h-5 w-5 shrink-0 rounded-full"
                    style={{ backgroundColor: colour }}
                  />
                  <div className="flex flex-col gap-1">
                    <span className="cc-display text-xl" style={{ color: colour }}>
                      {i + 1}. <span aria-hidden="true">{display.icon}</span> {display.name}
                    </span>
                    <q className="cc-body italic">{room.bossFinding.curseLine}</q>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ) : (
        <p className="cc-display text-2xl text-[var(--cc-sunrise)]">{SUNRISE_LINE}</p>
      )}

      <button
        type="button"
        onClick={proceed}
        className="cc-display flex min-h-14 w-full items-center justify-center rounded-md border border-[var(--cc-sunrise)] bg-[var(--cc-sunrise)]/10 px-6 py-3 text-xl text-[var(--cc-sunrise)] hover:bg-[var(--cc-sunrise)]/20 sm:w-72"
      >
        Proceed to The Reckoning
      </button>
    </div>
  );
}
