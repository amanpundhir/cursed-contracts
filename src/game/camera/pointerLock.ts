// Pointer Lock and keyboard-focus helpers for first-person play
// (fine-print-manor Requirement 31.4, 31.5). Browser APIs only: no React, no
// Three.js. Every call is guarded, because Pointer Lock may be missing,
// refused (headless browsers, iframes, a user setting) or rejected as a promise.

/** Marks a HUD area whose keys belong to it (the walls drawer, the rewrite menu): no walking there. */
export const WALK_BLOCK_ATTRIBUTE = "data-walk-block";

/** True while `el` holds the pointer lock. */
export function isPointerLockedTo(el: Element | null): boolean {
  if (el === null || typeof document === "undefined") return false;
  return document.pointerLockElement === el;
}

/**
 * Asks the browser to lock the pointer to `el`. A refusal is not an error:
 * the game keeps hover and drag look, so failures are swallowed here (the
 * browser also fires `pointerlockerror`).
 */
export function requestPointerLockSafely(el: Element): void {
  try {
    const request = (el as Element & { requestPointerLock?: () => unknown }).requestPointerLock;
    if (typeof request !== "function") return;
    const result = request.call(el);
    if (result instanceof Promise) result.catch(() => undefined);
  } catch {
    // Pointer Lock unavailable: hover and drag look stay in charge.
  }
}

/** Releases the pointer lock if this page holds it. */
export function releasePointerLock(): void {
  if (typeof document === "undefined" || document.pointerLockElement === null) return;
  try {
    document.exitPointerLock();
  } catch {
    // Nothing to release.
  }
}

/**
 * True when the focused element owns the keyboard, so movement and the E key
 * must leave the keys alone: a text field, a slider or select, an editable
 * element, or anything inside a WALK_BLOCK_ATTRIBUTE area.
 */
export function focusOwnsKeys(el: Element | null): boolean {
  if (el === null) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return el.closest(`[${WALK_BLOCK_ATTRIBUTE}]`) !== null;
}
