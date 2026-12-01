// Small text formatters shared by pages (design §9).
// Imports only from @/lib/types (currently nothing needed).

/**
 * Play time in whole minutes and seconds, e.g. 135 → "about 2 min 15 sec",
 * 180 → "about 3 min", 45 → "about 45 sec". The input is rounded to an
 * integer and clamped at 0; 0 (or a non-finite value) gives "about 0 sec".
 */
export function formatPlayTime(sec: number): string {
  const total = Number.isFinite(sec) ? Math.max(0, Math.round(sec)) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m === 0) return `about ${s} sec`;
  if (s === 0) return `about ${m} min`;
  return `about ${m} min ${s} sec`;
}
