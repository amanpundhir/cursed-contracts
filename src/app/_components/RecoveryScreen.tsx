// Shown when a later page opens without the session it needs
// (Requirements 12.1–12.3). In-character line first, then a plain sentence
// saying what to do (Requirement 28.6). The page's own PageHeading stays the
// main <h1>, so this uses <h2>.
import Link from "next/link";

export default function RecoveryScreen() {
  return (
    <section
      aria-labelledby="recovery-heading"
      className="mx-auto flex max-w-xl flex-col items-center gap-4 py-12 text-center"
    >
      <h2 id="recovery-heading" className="text-2xl text-[var(--cc-sunrise)]">
        This house is empty. The ghosts have wandered off.
      </h2>
      <p className="cc-body text-[var(--cc-muted)]">
        There is no contract open in this tab. Go back to the start and pick a sample or bring
        your own.
      </p>
      <Link
        href="/"
        className="cc-display rounded-md border border-[var(--cc-sunrise)] px-4 py-2 text-[var(--cc-sunrise)] hover:bg-white/10"
      >
        Back to the start
      </Link>
    </section>
  );
}
