// Glowing_Document of The Reckoning (design §10, Requirements 15, 17, 19.4).
//
// The whole contract text in an <article class="cc-document"> with
// `white-space: pre-wrap`, so every line break is kept (15.1).
//
// - Unhighlighted Segments are plain text nodes.
// - Highlighted Segments are <mark role="button" tabIndex={0}> tinted in the
//   Monster_Colour of the Segment's Dominant_Finding, with glow by Severity
//   (15.2, 15.3). A <mark> stays inline, so a clause that wraps over several
//   lines flows like normal text (a <button> would not).
// - Before the first Segment of each Placed_Finding: a margin badge with the
//   monster icon and name (15.5), floated into a 10rem left gutter
//   ("sidenote" layout). Badges are aria-hidden because the mark's
//   accessible name already says the type and Severity (15.8).
// - A 👻 Perched_Ghost sits on the first Segment of each Real_Finding that is
//   not banished (15.6). Easter eggs get orchid and 😉, never a ghost (19.4).
// - The "Reading mode" toggle sits above the document (17.1, 17.2). All of
//   Reading_Mode and Calm_Mode is CSS (globals.css), driven by the
//   data-reading / data-calm attributes on <html>.
//
// Presentational: plain props in, no session access. Imports only from
// src/lib/ (the one-connection rule) and ./spans.
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { MONSTERS } from "@/lib/monsters";
import type { Finding, MonsterType } from "@/lib/types";
import {
  dominantIndex,
  firstSegmentByFinding,
  segmentLabel,
  splitSpans,
  type Segment,
} from "./spans";

export interface GlowingDocumentProps {
  /** The full contractText. */
  text: string;
  /** Level.allFindings; Finding_Indexes refer to this list. */
  findings: readonly Finding[];
  banishedChoices: Readonly<Record<number, number>>;
  /** preferences.highContrastReading. */
  reading: boolean;
  /** Called with the Dominant_Finding's index when a highlight is activated. */
  onActivate: (findingIndex: number) => void;
  /** Called when the "Reading mode" toggle is pressed. */
  onToggleReading: () => void;
}

/**
 * CSS colour for a monster type. A var() reference (not a hex value), so the
 * Reading_Mode palette set on .cc-document swaps it automatically.
 */
function monsterColourVar(type: MonsterType): string {
  return `var(--cc-${type.toLowerCase()})`;
}

function isRealFinding(f: Finding): boolean {
  return f.monsterType !== "easter-egg";
}

function isBanished(index: number, banishedChoices: Readonly<Record<number, number>>): boolean {
  return Object.prototype.hasOwnProperty.call(banishedChoices, index);
}

/** Finding_Indexes whose first Segment is at each position, ascending. */
function startsByPosition(segments: readonly Segment[]): Map<number, number[]> {
  const byPosition = new Map<number, number[]>();
  for (const [findingIndex, position] of firstSegmentByFinding(segments)) {
    const list = byPosition.get(position) ?? [];
    list.push(findingIndex);
    byPosition.set(position, list);
  }
  for (const list of byPosition.values()) list.sort((a, b) => a - b);
  return byPosition;
}

export default function GlowingDocument({
  text,
  findings,
  banishedChoices,
  reading,
  onActivate,
  onToggleReading,
}: GlowingDocumentProps) {
  const segments = splitSpans(text, findings);
  const starts = startsByPosition(segments);

  function onMarkKey(e: KeyboardEvent<HTMLElement>, findingIndex: number): void {
    if (e.key === "Enter" || e.key === " ") {
      // Space would otherwise scroll the page.
      e.preventDefault();
      onActivate(findingIndex);
    }
  }

  const children: ReactNode[] = [];
  segments.forEach((segment, position) => {
    if (segment.findingIndexes.length === 0) {
      children.push(segment.text);
      return;
    }

    const startingHere = starts.get(position) ?? [];
    for (const i of startingHere) {
      const f = findings[i];
      const display = MONSTERS[f.monsterType];
      children.push(
        <span
          key={`badge-${i}`}
          className="cc-badge"
          aria-hidden="true"
          style={{ "--monster": monsterColourVar(f.monsterType) } as CSSProperties}
          data-monster={f.monsterType}
        >
          {display.icon} {display.name}
        </span>,
      );
    }

    const perched = startingHere.some(
      (i) => isRealFinding(findings[i]) && !isBanished(i, banishedChoices),
    );
    const dominant = dominantIndex(segment.findingIndexes, findings);
    const d = findings[dominant];

    children.push(
      <mark
        key={`hl-${segment.start}`}
        role="button"
        tabIndex={0}
        className={`cc-hl cc-hl--${d.severity}${d.severity === "Killer" ? " cc-pulse" : ""}`}
        style={{ "--monster": monsterColourVar(d.monsterType) } as CSSProperties}
        data-monster={d.monsterType}
        aria-label={segmentLabel(segment, findings, perched)}
        onClick={() => onActivate(dominant)}
        onKeyDown={(e) => onMarkKey(e, dominant)}
      >
        {perched && (
          <span className="cc-ghost cc-bob" aria-hidden="true">
            👻
          </span>
        )}
        {segment.text}
      </mark>,
    );
  });

  return (
    <section aria-labelledby="document-heading" className="flex w-full min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="document-heading" className="text-3xl text-[var(--cc-text)]">
          The cursed document
        </h2>
        <button
          type="button"
          aria-pressed={reading}
          onClick={onToggleReading}
          className="rounded-md border border-white/20 px-4 py-2 text-lg transition-colors hover:bg-white/10 aria-pressed:border-[var(--cc-focus)] aria-pressed:bg-white/10"
        >
          Reading mode
        </button>
      </div>
      <p className="cc-body text-[var(--cc-muted)]">
        Every glowing clause is a ghost. Click one, or press Enter on it, to read its curse.
      </p>
      <article className="cc-document" data-testid="glowing-document">
        {children}
      </article>
    </section>
  );
}
