// Site header on every page (Requirement 7.3). Server Component: only the
// comfort controls are a client island. Rendered once by the root layout, so
// Activity never hides it. The full-screen game hides it (globals.css,
// html[data-game-fullscreen]) and shows the comfort controls in its own top bar.
import Link from "next/link";
import ComfortControls from "./ComfortControls";

export default function SiteHeader() {
  return (
    <header className="cc-site-header flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
      <Link href="/" className="cc-display text-xl text-[var(--cc-sunrise)] hover:underline">
        Cursed Contracts
      </Link>
      <ComfortControls />
    </header>
  );
}
