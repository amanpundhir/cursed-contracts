// Curse_List of The Reckoning (design §10, Requirements 15.9, 18.1–18.3, 27.1).
//
// - Filter: role="radiogroup" labelled "Filter by monster", with "All" first
//   and one chip per MonsterType present in allFindings, in MONSTER_TYPES
//   order (18.2). The easter egg chip uses MONSTERS["easter-egg"] (😉 Easter
//   egg). Each chip wraps a native radio input sharing one `name`, so the
//   browser gives the WAI-ARIA radio-group keyboard behaviour for free: Tab
//   enters the group at the checked chip, arrow keys move and select (27.1).
// - Cards: one ClauseCard per Finding in filterIndexes order, which keeps
//   allFindings order (18.1, 18.3).
//
// Presentational: the filter, open cards and choices are props; ReckoningView
// owns the state. Imports only from src/lib/ (the one-connection rule) and
// ./ siblings.
import type { CSSProperties } from "react";
import { MONSTERS } from "@/lib/monsters";
import type { Finding, MonsterType } from "@/lib/types";
import ClauseCard from "./ClauseCard";
import { filterIndexes, filterOptions } from "./filter";
import { isPlaced } from "./spans";

export type CurseFilter = MonsterType | "all";

export interface CurseListProps {
  /** Level.allFindings; Finding_Indexes refer to this list. */
  findings: readonly Finding[];
  /** contractText.length, to tell Placed_Findings from Unplaced_Findings. */
  textLength: number;
  filter: CurseFilter;
  openCards: ReadonlySet<number>;
  banishedChoices: Readonly<Record<number, number>>;
  onFilter: (filter: CurseFilter) => void;
  onToggle: (index: number) => void;
  onPick: (index: number, rewriteIndex: number) => void;
  onKeep: (index: number) => void;
  onAsk: (index: number, question: string) => void;
}

function chipLabel(option: CurseFilter) {
  if (option === "all") return <span>All</span>;
  const display = MONSTERS[option];
  return (
    <span>
      <span aria-hidden="true">{display.icon}</span> {display.name}
    </span>
  );
}

export default function CurseList({
  findings,
  textLength,
  filter,
  openCards,
  banishedChoices,
  onFilter,
  onToggle,
  onPick,
  onKeep,
  onAsk,
}: CurseListProps) {
  const options = filterOptions(findings);
  // A stale filter (a type no longer present) falls back to "All".
  const active: CurseFilter = options.includes(filter) ? filter : "all";
  const shown = filterIndexes(findings, active);

  return (
    <section aria-labelledby="curse-list-heading" className="flex w-full min-w-0 flex-col gap-4">
      <h2 id="curse-list-heading" className="text-3xl text-[var(--cc-text)]">
        The curse list
      </h2>

      {findings.length === 0 ? (
        <p className="cc-body text-[var(--cc-muted)]">No cursed clauses in this contract.</p>
      ) : (
        <>
          <p className="cc-body text-[var(--cc-muted)]">
            Worst first. Open a curse to read it, then pick a fairer version to banish its ghost.
          </p>

          <div
            role="radiogroup"
            aria-label="Filter by monster"
            className="flex flex-wrap gap-2"
          >
            {options.map((option) => (
              <label
                key={option}
                className="cc-chip"
                style={
                  {
                    "--monster":
                      option === "all" ? "var(--cc-focus)" : `var(--cc-${option.toLowerCase()})`,
                  } as CSSProperties
                }
              >
                <input
                  type="radio"
                  name="curse-filter"
                  value={option}
                  checked={active === option}
                  onChange={() => onFilter(option)}
                  className="sr-only"
                />
                {chipLabel(option)}
              </label>
            ))}
          </div>

          <div className="flex min-w-0 flex-col gap-4" data-testid="curse-list">
            {shown.map((i) => (
              <ClauseCard
                key={i}
                index={i}
                finding={findings[i]}
                placed={isPlaced(findings[i], textLength)}
                open={openCards.has(i)}
                chosenRewrite={
                  Object.prototype.hasOwnProperty.call(banishedChoices, i)
                    ? banishedChoices[i]
                    : undefined
                }
                onToggle={onToggle}
                onPick={onPick}
                onKeep={onKeep}
                onAsk={onAsk}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
