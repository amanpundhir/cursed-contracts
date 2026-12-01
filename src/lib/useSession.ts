"use client";

// React hooks for the Session_Store (design §3, Decision D2).
//
// useSessionState() returns null while Next.js prerenders the page on the
// server and during the first hydration render in the browser, then the real
// state. Components render a themed fallback while the value is null, so the
// build never touches sessionStorage (Requirements 12.4, 29.2, 29.3).
//
// Every component that calls useSessionState() is subscribed to the store, so
// a change made on one page shows up everywhere, including pages kept hidden
// by <Activity> under cacheComponents (Requirement 1.6).
import { useSyncExternalStore } from "react";
import { getSessionStore, type SessionState, type SessionStore } from "@/lib/session";

export type SessionActions = Omit<SessionStore, "getSnapshot" | "subscribe">;

/** Server and hydration snapshot. Module-level so its identity never changes. */
function getServerSnapshot(): SessionState | null {
  return null;
}

/** null while prerendering on the server and during the first hydration render. */
export function useSessionState(): SessionState | null {
  // In the browser getSessionStore() returns the same singleton every time,
  // so subscribe and getSnapshot keep the same identity between renders.
  const store = getSessionStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
}

// One actions object per store, so the returned object (and each function in
// it) is stable across renders and safe to use in dependency arrays.
const actionsCache = new WeakMap<SessionStore, SessionActions>();

function actionsFor(store: SessionStore): SessionActions {
  const cached = actionsCache.get(store);
  if (cached !== undefined) return cached;
  // The store's methods are closures that do not use `this`, so they can be
  // copied out directly.
  const actions: SessionActions = {
    getLevel: store.getLevel,
    startSample: store.startSample,
    startPendingUpload: store.startPendingUpload,
    completeAnalysis: store.completeAnalysis,
    recordBanish: store.recordBanish,
    recordLetItBe: store.recordLetItBe,
    clearChoice: store.clearChoice,
    markGamePlayed: store.markGamePlayed,
    updatePreferences: store.updatePreferences,
    clearSession: store.clearSession,
  };
  actionsCache.set(store, actions);
  return actions;
}

/** Stable action functions. Safe to call from event handlers only. */
export function useSessionActions(): SessionActions {
  return actionsFor(getSessionStore());
}
