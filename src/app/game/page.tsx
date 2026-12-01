// Game_Placeholder page (Requirement 11). Server Component with no data
// access, so `next build` prerenders the heading and the under-construction
// line as a static shell (Requirement 29.4). GamePlaceholderClient is the one
// client island: it checks the session and lists the planned rooms.
import PageHeading from "../_components/PageHeading";
import GamePlaceholderClient from "../_components/GamePlaceholderClient";

export default function GamePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 px-4 py-10 text-center">
      <PageHeading>Fine Print Manor</PageHeading>
      <p className="cc-body text-lg text-[var(--cc-muted)]">
        Fine Print Manor is under construction. The builders are terrified.
      </p>
      <GamePlaceholderClient />
    </main>
  );
}
