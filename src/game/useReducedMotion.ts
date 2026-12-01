"use client";

// Reduced_Motion: true while the browser reports `prefers-reduced-motion: reduce`
// (fine-print-manor glossary). Read live: changing the system setting during a
// playthrough updates every subscriber without a restart.
//
// The session Preferences have no reduced-motion field (only reducedScares),
// so the media query is the single source. No Three.js here.

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function mediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  try {
    return window.matchMedia(QUERY);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void): () => void {
  const mql = mediaQuery();
  if (!mql) return () => {};
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  return mediaQuery()?.matches ?? false;
}

function getServerSnapshot(): boolean {
  return false;
}

/** Whether the system asks for reduced motion. false on the server and where matchMedia is missing. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
