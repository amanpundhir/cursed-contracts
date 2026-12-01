// Lures_Page (Requirement 10). Server Component with no data access, so
// `next build` prerenders the heading as a static shell (Requirement 29.4).
// LuresClient is the one client island: it checks the session and shows the
// two playful lure screens.
import PageHeading from "../_components/PageHeading";
import LuresClient from "../_components/LuresClient";

export default function LuresPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 px-4 py-10 text-center">
      <PageHeading>Wait! Don&apos;t go yet</PageHeading>
      <LuresClient />
    </main>
  );
}
