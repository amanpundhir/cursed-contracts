// SoundHost: one per mounted GameRoot. It owns the Sound_Engine's lifetime
// and is the GameSound the components receive (task 11.3, Requirements 23.3,
// 23.4, 23.5, 24.1).
//
// Lifetime, driven by GameRoot's layout effect:
// - activate(): the page is shown. Makes sure an engine exists, listens for
//   the first click / key press (unlock), and unlocks at once when the page
//   already has a user activation (the player clicked "Enter the house" on the
//   previous screen, so the browser allows audio without a new gesture).
// - release(): the page is hidden by <Activity> or removed. Closes the engine:
//   master gain to 0, every source stopped, the AudioContext closed, all
//   synchronously (well inside 500 ms). The next activate() makes a new engine.
//   Closing on every hide (rather than suspending) is what makes this safe
//   under StrictMode and under Next.js evicting a hidden page: an effect
//   cleanup cannot tell "hidden" from "removed", and a hidden page that is
//   later evicted never runs another cleanup.
// - setDocumentHidden(): the tab was hidden or shown. Suspends / resumes the
//   same engine, so drones come back when the player returns.
// - setPrefs(): mute, volume, reduced scares. Stored for the next engine and
//   passed to the current one (it ramps the master gain in about 90 ms).
//
// Components may call play / startLoop at any time, even before activate()
// (child effects run before their parent's): startLoop creates the engine on
// demand, and the engine queues loops until it is unlocked. An engine with no
// AudioContext is a plain object, so creating one early costs nothing.
//
// Never throws: every engine call is wrapped. No React, no Three.js.

import type { GameSound } from "@/game/sound/GameSound";
import {
  createSoundEngine,
  type LoopId,
  type OneShotId,
  type SoundEngine,
  type SoundPrefs,
} from "@/game/sound/SoundEngine";

/** The engine methods the host uses (the tests swap in a recording fake). */
export type SoundEngineLike = Pick<
  SoundEngine,
  "unlock" | "attachUnlockListeners" | "setPrefs" | "play" | "startLoop" | "suspend" | "resume" | "close"
>;

const noop = (): void => {};

export class SoundHost implements GameSound {
  private engine: SoundEngineLike | null = null;
  private prefs: SoundPrefs | undefined;
  private documentHidden = false;
  private detachUnlock: () => void = noop;

  play(id: OneShotId): void {
    // No engine yet means no AudioContext yet: a one-shot would be dropped anyway.
    try {
      this.engine?.play(id);
    } catch {
      // Sound must never break the playthrough.
    }
  }

  startLoop(id: LoopId): () => void {
    try {
      return this.current().startLoop(id);
    } catch {
      return noop;
    }
  }

  setPrefs(prefs: SoundPrefs): void {
    this.prefs = { muted: prefs.muted, volume: prefs.volume, reducedScares: prefs.reducedScares };
    try {
      this.engine?.setPrefs(this.prefs);
    } catch {
      // Ignore.
    }
  }

  /**
   * The page is shown. `target` gets the unlock listeners (window).
   * `unlockNow`: the page already has a user activation, so start at once.
   */
  activate(target: EventTarget | undefined, unlockNow: boolean): void {
    try {
      const engine = this.current();
      this.detachUnlock();
      this.detachUnlock = engine.attachUnlockListeners(target);
      if (unlockNow && !this.documentHidden) engine.unlock();
    } catch {
      // Ignore: the game plays silently.
    }
  }

  /** The page is hidden by <Activity> or removed: silence and release everything now. */
  release(): void {
    const engine = this.engine;
    this.engine = null;
    try {
      this.detachUnlock();
    } catch {
      // Ignore.
    }
    this.detachUnlock = noop;
    try {
      engine?.close();
    } catch {
      // Ignore.
    }
  }

  /** The tab was hidden (suspend) or shown again (resume; unlock too when `unlockNow`). */
  setDocumentHidden(hidden: boolean, unlockNow: boolean): void {
    if (hidden === this.documentHidden) return;
    this.documentHidden = hidden;
    const engine = this.engine;
    if (engine === null) return;
    try {
      if (hidden) {
        engine.suspend();
      } else {
        engine.resume();
        if (unlockNow) engine.unlock();
      }
    } catch {
      // Ignore.
    }
  }

  private current(): SoundEngineLike {
    if (this.engine === null) {
      const engine: SoundEngineLike = createSoundEngine(this.prefs ? { prefs: this.prefs } : {});
      if (this.documentHidden) engine.suspend();
      this.engine = engine;
    }
    return this.engine;
  }
}
