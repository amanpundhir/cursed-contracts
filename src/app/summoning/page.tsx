// Summoning_Page (Requirement 8). Server Component with no data access, so
// `next build` prerenders the heading as a static shell (Requirement 29.4).
// SummoningClient is the one client island: it reads the session, shows the
// candle, sends the analysis request for a Pending_Upload, and moves on to
// the Choice page. The candle lives in the client island so only one candle
// shows at a time (ThemedLoading has its own dim candle before hydration).
import PageHeading from "../_components/PageHeading";
import SummoningClient from "../_components/SummoningClient";

export default function SummoningPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 px-4 py-10 text-center">
      <PageHeading>The Summoning</PageHeading>
      <SummoningClient />
    </main>
  );
}
