// Choice_Page (Requirement 9). Server Component with no data access, so
// `next build` prerenders the heading and the headphones note as a static
// shell (Requirement 29.4). ChoiceClient is the one client island: it reads
// the Level from the session and shows the room preview and the two choices.
import PageHeading from "../_components/PageHeading";
import ChoiceClient from "../_components/ChoiceClient";

export default function ChoicePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 px-4 py-10 text-center">
      <PageHeading>The house awaits</PageHeading>
      <p className="cc-body text-[var(--cc-muted)]">🎧 Headphones recommended</p>
      <ChoiceClient />
    </main>
  );
}
