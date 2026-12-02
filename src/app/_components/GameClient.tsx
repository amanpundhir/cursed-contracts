"use client";

// Game_Client: the client island of /game (fine-print-manor Requirements 1–3).
// It is the single bridge from src/app/ into src/game/.
//
// - Session not read yet (prerender / first hydration render): ThemedLoading,
//   so the build never touches sessionStorage and no game code loads (1.2).
// - No Active_Session: RecoveryScreen, and no game code loads (1.3).
// - Active_Session: GameRoot, loaded with next/dynamic({ ssr: false }). While
//   its chunk downloads, ThemedLoading shows (2.4).
//
// Client-only boundary (Requirements 2.1, 3.3): this file reaches src/game/
// ONLY through the dynamic import() below. No static import from @/game, not
// even a type, so Three.js and React Three Fiber never run during server
// rendering or `next build`. `ssr: false` is only allowed in a "use client"
// file, which is why this wrapper exists. dynamic() sits at module top level
// so Next.js can match the chunk for preloading.
//
// GameRoot calls markGamePlayed() itself when the run ends, then onFinished;
// this wrapper only does the navigation.
//
// Full screen (fine-print-manor Requirement 31.2): while the 3D house runs it
// covers the site header, so this wrapper hands GameRoot the Comfort_Controls
// as a slot. GameRoot shows them in its top bar; src/game/ still never
// imports src/app/.
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { sessionStatus } from "@/lib/session";
import { useSessionState } from "@/lib/useSession";
import ComfortControls from "./ComfortControls";
import RecoveryScreen from "./RecoveryScreen";
import ThemedLoading from "./ThemedLoading";

const GameRoot = dynamic(() => import("@/game/GameRoot"), {
  ssr: false,
  loading: () => <ThemedLoading />,
});

export default function GameClient() {
  const router = useRouter();
  const session = useSessionState();

  // Stable identity, so GameRoot's ending effect does not re-run on every
  // render of this wrapper. Declared before the early returns (rules of hooks).
  const handleFinished = useCallback(() => {
    router.push("/reckoning");
  }, [router]);

  if (session === null) return <ThemedLoading />;
  if (sessionStatus(session) !== "active" || session.level === null) return <RecoveryScreen />;

  return <GameRoot level={session.level} onFinished={handleFinished} comfortControls={<ComfortControls />} />;
}
