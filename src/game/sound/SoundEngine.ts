// Sound_Engine for Fine Print Manor (design "Procedural sound",
// Requirements 22.1, 23.1–23.3, 23.5, 23.6, 24.1).
//
// - Every sound comes from the Web Audio recipes in ./voices (no files).
// - Master gain = preferences.volume (0..1) when not muted, 0 when muted.
// - The ghost-rise stinger is skipped under Reduced_Scares.
// - Lazy start: no AudioContext exists until unlock(), which the game calls on
//   the player's first click or key press (attachUnlockListeners).
// - Never throws and never blocks: every method is synchronous, promises are
//   fire-and-forget with .catch, and a missing or broken AudioContext turns the
//   engine into a silent no-op (the game still shows every subtitle).
// - SSR-safe: nothing touches window or AudioContext at import time.
//
// No React here. GameRoot wires it up (task 11.3).

import type { Preferences } from "@/lib/session";
import type { DroneId } from "@/game/rooms/costume";
import {
  DRONE_VOICES,
  alarmTick,
  coffeeSip,
  dissolveChime,
  doorCreak,
  ghostStinger,
  type VoiceHandle,
  type VoiceRecipe,
} from "@/game/sound/voices";

// ── Sound ids ─────────────────────────────────────────────────────

/** Sounds that play once and end on their own. */
export type OneShotId = "creak" | "stinger" | "chime" | "sip";
/** Sounds that loop until stopped: one drone per DroneId, plus the alarm tick. */
export type LoopId = DroneId | "alarm";
export type SoundId = OneShotId | LoopId;

export const ONE_SHOT_IDS: readonly OneShotId[] = ["creak", "stinger", "chime", "sip"];
export const LOOP_IDS: readonly LoopId[] = [
  "hallway",
  "vampire",
  "zombie",
  "phantom",
  "mummy",
  "werewolf",
  "alarm",
];
export const SOUND_IDS: readonly SoundId[] = [...ONE_SHOT_IDS, ...LOOP_IDS];

const ONE_SHOT_VOICES: Record<OneShotId, VoiceRecipe> = {
  creak: doorCreak,
  stinger: ghostStinger,
  chime: dissolveChime,
  sip: coffeeSip,
};

const LOOP_VOICES: Record<LoopId, VoiceRecipe> = { ...DRONE_VOICES, alarm: alarmTick };

// ── Pure helpers ──────────────────────────────────────────────────

/** The Preferences fields the engine reads. */
export type SoundPrefs = Pick<Preferences, "muted" | "volume" | "reducedScares">;

/**
 * Requirement 23.3: `volume` (0..1, clamped) when not muted, 0 when muted.
 * A non-finite volume counts as 0.
 */
export function masterGainFor(prefs: Pick<Preferences, "muted" | "volume">): number {
  if (prefs.muted) return 0;
  const v = prefs.volume;
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/** Requirement 22.1: no Stinger under Reduced_Scares. Everything else always plays. */
export function shouldPlay(sound: SoundId, prefs: Pick<Preferences, "reducedScares">): boolean {
  return !(sound === "stinger" && prefs.reducedScares);
}

export function isLoopId(id: SoundId): id is LoopId {
  return (LOOP_IDS as readonly SoundId[]).includes(id);
}

// ── Engine ────────────────────────────────────────────────────────

export type AudioContextCtor = new () => AudioContext;

export interface SoundEngineOptions {
  /**
   * The AudioContext constructor. `undefined` (default): use
   * globalThis.AudioContext ?? webkitAudioContext, looked up on first unlock().
   * `null`: no Web Audio, the engine stays silent.
   */
  audioContext?: AudioContextCtor | null;
  /** Starting preferences. Default: not muted, volume 0.8, reduced scares off. */
  prefs?: SoundPrefs;
}

/**
 * - "idle": no AudioContext yet (waiting for the first gesture).
 * - "running": context created and not suspended by the engine (the browser
 *   may still hold it until a gesture; unlock() asks it to resume).
 * - "suspended": suspend() was called (page hidden); resume() brings it back.
 * - "unavailable": no Web Audio, or the context could not be created. Silent.
 * - "closed": close() was called. Silent for good.
 */
export type SoundEngineStatus = "idle" | "running" | "suspended" | "unavailable" | "closed";

/** Time constant for prefs changes: ~95 % of the way after 3τ = 90 ms (Requirement 23.4: ≤ 200 ms). */
const PREFS_TIME_CONSTANT = 0.03;

const DEFAULT_PREFS: SoundPrefs = { muted: false, volume: 0.8, reducedScares: false };

const noop = (): void => {};

function defaultAudioContextCtor(): AudioContextCtor | null {
  try {
    const g = globalThis as typeof globalThis & {
      AudioContext?: AudioContextCtor;
      webkitAudioContext?: AudioContextCtor;
    };
    return g.AudioContext ?? g.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

interface LoopEntry {
  /** Who asked last; only that caller's stop function stops the loop. */
  token: number;
  /** null while the engine is idle or suspended; started on unlock/resume. */
  handle: VoiceHandle | null;
}

export class SoundEngine {
  private readonly ctorOption: AudioContextCtor | null | undefined;
  private prefs: SoundPrefs;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private unavailable = false;
  private closed = false;
  private suspended = false;
  private nextToken = 1;
  private readonly loops = new Map<LoopId, LoopEntry>();
  private readonly oneShots = new Set<VoiceHandle>();
  private readonly detachers = new Set<() => void>();
  private lastResume: Promise<void> | null = null;

  constructor(options: SoundEngineOptions = {}) {
    this.ctorOption = options.audioContext;
    this.prefs = { ...(options.prefs ?? DEFAULT_PREFS) };
    if (this.ctorOption === null) this.unavailable = true;
  }

  get status(): SoundEngineStatus {
    if (this.closed) return "closed";
    if (this.unavailable) return "unavailable";
    if (this.suspended) return "suspended";
    return this.ctx === null ? "idle" : "running";
  }

  /** The master gain the engine is aiming for with the current prefs. */
  get targetGain(): number {
    return masterGainFor(this.prefs);
  }

  /**
   * Creates the AudioContext on first call, then resumes it. Call from a
   * user gesture (Requirement 23.5). Does nothing while suspended or closed.
   */
  unlock(): void {
    if (this.closed || this.unavailable || this.suspended) return;
    if (this.ctx === null && !this.createContext()) return;
    this.resumeContext();
    this.startWantedLoops();
  }

  /**
   * Adds pointerdown/keydown listeners that call unlock(). They remove
   * themselves once the context is running (or can never run). Returns a
   * detach function. With no target (server, no window) it does nothing.
   */
  attachUnlockListeners(target?: EventTarget): () => void {
    const t: EventTarget | null =
      target ?? (typeof window !== "undefined" ? window : null);
    if (t === null || this.closed || this.unavailable) return noop;

    const listenerOptions: AddEventListenerOptions = { capture: true, passive: true };
    let attached = true;
    const detach = (): void => {
      if (!attached) return;
      attached = false;
      t.removeEventListener("pointerdown", onGesture, listenerOptions);
      t.removeEventListener("keydown", onGesture, listenerOptions);
      this.detachers.delete(detach);
    };
    const doneUnlocking = (): boolean =>
      this.closed || this.unavailable || this.ctx?.state === "running";
    const check = (): void => {
      if (doneUnlocking()) detach();
    };
    const onGesture = (): void => {
      this.unlock();
      check();
      this.lastResume?.then(check, check);
    };

    t.addEventListener("pointerdown", onGesture, listenerOptions);
    t.addEventListener("keydown", onGesture, listenerOptions);
    this.detachers.add(detach);
    return detach;
  }

  /** Requirements 23.3, 23.4: moves the master gain to the new value within ~100 ms. */
  setPrefs(prefs: SoundPrefs): void {
    this.prefs = {
      muted: prefs.muted,
      volume: prefs.volume,
      reducedScares: prefs.reducedScares,
    };
    if (this.suspended) return; // resume() applies it.
    this.rampMaster(masterGainFor(this.prefs));
  }

  /** Plays a one-shot. Silent when idle, suspended, closed, unavailable or blocked by shouldPlay. */
  play(id: OneShotId): void {
    if (!shouldPlay(id, this.prefs)) return;
    const ctx = this.ctx;
    const master = this.master;
    if (ctx === null || master === null || this.suspended || this.closed) return;
    try {
      let handle: VoiceHandle | null = null;
      handle = ONE_SHOT_VOICES[id](ctx, master, {
        onEnded: () => {
          if (handle !== null) this.oneShots.delete(handle);
        },
      });
      this.oneShots.add(handle);
    } catch {
      // A broken node graph must never break the playthrough.
    }
  }

  /**
   * Starts a looping sound (a DroneId or "alarm") and returns its stop
   * function. If the engine is idle or suspended, the loop is remembered and
   * starts on unlock() or resume(). Starting an id that is already playing
   * keeps the current sound; the newest caller's stop function owns it.
   */
  startLoop(id: LoopId): () => void {
    if (this.closed || this.unavailable || !shouldPlay(id, this.prefs)) return noop;
    const token = this.nextToken++;
    const existing = this.loops.get(id);
    if (existing !== undefined) {
      existing.token = token;
    } else {
      this.loops.set(id, { token, handle: null });
      this.startLoopVoice(id);
    }
    return () => {
      if (this.loops.get(id)?.token === token) this.stopLoop(id);
    };
  }

  /** Stops a loop with a short fade and forgets it. */
  stopLoop(id: LoopId): void {
    const entry = this.loops.get(id);
    if (entry === undefined) return;
    this.loops.delete(id);
    try {
      entry.handle?.stop();
    } catch {
      // Ignore.
    }
  }

  /**
   * Requirement 24.1: silence at once (master gain 0 now), stop every source,
   * then suspend the context. All synchronous, so it finishes well inside
   * 500 ms. Wanted loops are remembered so resume() can restart them.
   */
  suspend(): void {
    if (this.closed || this.suspended) return;
    this.suspended = true;
    if (this.unavailable) return;
    this.silenceMaster();
    this.stopAllSources();
    const ctx = this.ctx;
    if (ctx !== null) {
      try {
        ctx.suspend().catch(noop);
      } catch {
        // Ignore.
      }
    }
  }

  /** Undoes suspend(): resumes the context, restores the master gain and restarts wanted loops. */
  resume(): void {
    if (this.closed || !this.suspended) return;
    this.suspended = false;
    if (this.unavailable || this.ctx === null) return; // unlock() will start it.
    this.resumeContext();
    this.rampMaster(masterGainFor(this.prefs));
    this.startWantedLoops();
  }

  /** Stops everything, closes the context, removes listeners and drops references. Idempotent. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const detach of [...this.detachers]) detach();
    this.silenceMaster();
    this.stopAllSources();
    this.loops.clear();
    const ctx = this.ctx;
    try {
      this.master?.disconnect();
      this.limiter?.disconnect();
    } catch {
      // Ignore.
    }
    this.ctx = null;
    this.master = null;
    this.limiter = null;
    this.lastResume = null;
    if (ctx !== null) {
      try {
        ctx.close().catch(noop);
      } catch {
        // Ignore.
      }
    }
  }

  // ── Internals ───────────────────────────────────────────────────

  private createContext(): boolean {
    const Ctor = this.ctorOption === undefined ? defaultAudioContextCtor() : this.ctorOption;
    if (Ctor === null) {
      this.unavailable = true;
      return false;
    }
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.setValueAtTime(masterGainFor(this.prefs), ctx.currentTime);
      // A gentle limiter after the master keeps overlapping voices from clipping.
      let limiter: DynamicsCompressorNode | null = null;
      try {
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -6;
        limiter.knee.value = 6;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.25;
        master.connect(limiter);
        limiter.connect(ctx.destination);
      } catch {
        limiter = null;
        master.connect(ctx.destination);
      }
      this.ctx = ctx;
      this.master = master;
      this.limiter = limiter;
      return true;
    } catch {
      this.unavailable = true;
      this.loops.clear();
      return false;
    }
  }

  private resumeContext(): void {
    const ctx = this.ctx;
    if (ctx === null || ctx.state === "running") {
      this.lastResume = null;
      return;
    }
    try {
      this.lastResume = ctx.resume().catch(noop);
    } catch {
      this.lastResume = null;
    }
  }

  private rampMaster(target: number): void {
    const ctx = this.ctx;
    const master = this.master;
    if (ctx === null || master === null) return;
    try {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.setTargetAtTime(target, now, PREFS_TIME_CONSTANT);
    } catch {
      // Ignore.
    }
  }

  private silenceMaster(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (ctx === null || master === null) return;
    try {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(0, now);
      master.gain.value = 0;
    } catch {
      // Ignore.
    }
  }

  private stopAllSources(): void {
    for (const handle of [...this.oneShots]) {
      try {
        handle.stop(0);
      } catch {
        // Ignore.
      }
    }
    this.oneShots.clear();
    for (const entry of this.loops.values()) {
      try {
        entry.handle?.stop(0);
      } catch {
        // Ignore.
      }
      entry.handle = null;
    }
  }

  private startWantedLoops(): void {
    for (const [id, entry] of this.loops) {
      if (entry.handle === null) this.startLoopVoice(id);
    }
  }

  private startLoopVoice(id: LoopId): void {
    const entry = this.loops.get(id);
    const ctx = this.ctx;
    const master = this.master;
    if (entry === undefined || entry.handle !== null) return;
    if (ctx === null || master === null || this.suspended || this.closed) return;
    try {
      entry.handle = LOOP_VOICES[id](ctx, master);
    } catch {
      entry.handle = null;
    }
  }
}

/** Convenience factory; same as `new SoundEngine(options)`. */
export function createSoundEngine(options?: SoundEngineOptions): SoundEngine {
  return new SoundEngine(options);
}
