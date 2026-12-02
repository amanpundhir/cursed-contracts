// Reckoning_Page (Requirements 13, 14). Server Component with no data access,
// so `next build` prerenders the heading as a static shell (Requirement 29.4).
// ReckoningView is the one client island: it reads the session and renders
// the verdict and the result sections.
//
// The loading and recovery screens are passed in as props because
// src/reckoning/ may import only from src/lib/ (the one-connection rule), and
// these two screens live in src/app/_components/.
import PageHeading from "../_components/PageHeading";
import RecoveryScreen from "../_components/RecoveryScreen";
import ThemedLoading from "../_components/ThemedLoading";
import ReckoningView from "@/reckoning/ReckoningView";

export default function ReckoningPage() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col items-center gap-6 px-4 py-8">
      <PageHeading>The Reckoning</PageHeading>
      <ReckoningView loading={<ThemedLoading />} recovery={<RecoveryScreen />} />
    </main>
  );
}
