// Game_Page: Fine Print Manor (fine-print-manor Requirements 1, 2). Server
// Component with no data access, so `next build` prerenders the heading and
// ThemedLoading as a static shell with no canvas (Requirement 2.2).
// GameClient is the one client island: it checks the session and loads the
// game in the browser only, through next/dynamic({ ssr: false }).
import PageHeading from "../_components/PageHeading";
import GameClient from "../_components/GameClient";

export default function GamePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 px-4 py-8">
      <PageHeading>Fine Print Manor</PageHeading>
      <GameClient />
    </main>
  );
}
