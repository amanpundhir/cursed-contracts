// Maps the "Rewrite n" button the player sees to the zero-based rewrite index
// passed to recordBanish (Requirement 5.1, 14.5). Pure.

/** 1 -> 0, 2 -> 1, 3 -> 2. */
export function rewriteNumberToIndex(buttonNumber: number): number {
  return buttonNumber - 1;
}
