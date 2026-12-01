// Summoning_Page (Requirement 8). Server Component with no data access, so
// `next build` prerenders the heading and candle as a static shell
// (Requirement 29.4). SummoningClient is the one client island: it reads the
// session, sends the analysis request for a Pending_Upload, and moves on to
// the Choice page.
import Candle from "../_components/Candle";
import PageHeading from "../_components/PageHeading";
import SummoningClient from "../_components/SummoningClient";

export default function SummoningPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 px-4 py-10 text-center">
      <PageHeading>The Summoning</PageHeading>
      <Candle />
      <SummoningClient />
    </main>
  );
}
