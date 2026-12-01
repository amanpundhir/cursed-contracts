// Themed fallback shown while a page reads the Session_State in the browser
// (Requirement 12.4). Server Component, also safe inside client islands.
import Candle from "./Candle";

export default function ThemedLoading() {
  return (
    <div role="status" className="flex flex-col items-center gap-4 py-12 text-[var(--cc-muted)]">
      <Candle dim />
      <p className="cc-body">The spirits are gathering…</p>
    </div>
  );
}
