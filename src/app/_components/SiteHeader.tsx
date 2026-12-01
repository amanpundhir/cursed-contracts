// Site header on every page (Requirement 7.3). Server Component: only the
// comfort controls are a client island. Rendered once by the root layout, so
// Activity never hides it.
import Link from "next/link";
import ComfortControls from "./ComfortControls";

export default function SiteHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
      <Link href="/" className="cc-display text-xl text-[var(--cc-sunrise)] hover:underline">
        Cursed Contracts
      </Link>
      <ComfortControls />
    </header>
  );
}
