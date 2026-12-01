"use client";

// Mirrors the Preferences onto <html> as data attributes so plain CSS can
// switch off motion (data-calm) and use the light document palette
// (data-reading). See globals.css. Renders nothing.
import { useEffect } from "react";
import { useSessionState } from "@/lib/useSession";

export default function PreferencesEffect() {
  const session = useSessionState();
  const calm = session?.preferences.reducedScares;
  const reading = session?.preferences.highContrastReading;

  useEffect(() => {
    // null session: prerender or first hydration render. Leave <html> alone.
    if (calm === undefined || reading === undefined) return;
    const html = document.documentElement;
    html.dataset.calm = String(calm);
    html.dataset.reading = String(reading);
  }, [calm, reading]);

  return null;
}
