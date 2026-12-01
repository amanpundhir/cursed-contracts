// The subtitle shown as the player leaves the house (Requirement 17.2). Pure.

export const NO_GHOSTS_EXIT_LINE = "No ghosts follow you. The house lets you go.";

/** 0 -> calm line, 1 -> singular, 2 or more -> plural. */
export function buildExitLine(followingCount: number): string {
  if (followingCount <= 0) return NO_GHOSTS_EXIT_LINE;
  if (followingCount === 1) return "1 ghost follows you out…";
  return `${followingCount} ghosts follow you out…`;
}
