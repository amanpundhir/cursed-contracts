// Game_Action: every player or timer event the playthrough reducer accepts.
// The HUD and the Scene send the exact same actions (Requirement 6.2). Pure types.

export type GameAction =
  | { type: "tick"; seconds: number } // Play_Clock advance (soft cap only)
  | { type: "arrival-timeout" }
  | { type: "skip-intro" }
  | { type: "enter-room"; roomIndex: number }
  | { type: "banish"; rewriteNumber: number } // 1-based "Rewrite n" from the HUD/Scene
  | { type: "let-it-be" }
  | { type: "skip-room" }
  | { type: "leave-early" }
  | { type: "exit-timeout" }
  | { type: "open-curtains" }
  | { type: "drink-coffee" }
  | { type: "go-to-computer" }
  | { type: "approve" }
  | { type: "end" }; // "Skip to The Reckoning"
