// Sound_Engine decisions and safety (fine-print-manor task 11.2,
// Requirements 22.1, 23.3, 23.6).
//
// Runs in Vitest's node environment, which has no Web Audio. The "no
// AudioContext" cases use that directly. The other cases pass a small fake
// AudioContext that implements only the nodes and params the engine and the
// voice recipes touch, and records the calls the tests care about.
import { beforeEach, describe, expect, it } from "vitest";
import {
  LOOP_IDS,
  ONE_SHOT_IDS,
  SOUND_IDS,
  SoundEngine,
  createSoundEngine,
  masterGainFor,
  shouldPlay,
  type AudioContextCtor,
  type SoundPrefs,
} from "@/game/sound/SoundEngine";

// ── Fake Web Audio ────────────────────────────────────────────────

type ParamMethod =
  | "setValueAtTime"
  | "setTargetAtTime"
  | "linearRampToValueAtTime"
  | "exponentialRampToValueAtTime"
  | "cancelScheduledValues";

interface ParamCall {
  method: ParamMethod;
  args: number[];
}

/** Records every automation call. `value` changes only on direct assignment, as a real param reports it. */
class FakeParam {
  value: number;
  readonly calls: ParamCall[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  private record(method: ParamMethod, args: number[]): this {
    this.calls.push({ method, args });
    return this;
  }
  setValueAtTime(value: number, time: number): this {
    return this.record("setValueAtTime", [value, time]);
  }
  setTargetAtTime(target: number, time: number, timeConstant: number): this {
    return this.record("setTargetAtTime", [target, time, timeConstant]);
  }
  linearRampToValueAtTime(value: number, time: number): this {
    return this.record("linearRampToValueAtTime", [value, time]);
  }
  exponentialRampToValueAtTime(value: number, time: number): this {
    return this.record("exponentialRampToValueAtTime", [value, time]);
  }
  cancelScheduledValues(time: number): this {
    return this.record("cancelScheduledValues", [time]);
  }
}

class FakeNode {
  connect<T>(destination: T): T {
    return destination;
  }
  disconnect(): void {}
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
}

class FakeSource extends FakeNode {
  onended: (() => void) | null = null;
  start(): void {}
  stop(): void {}
}

class FakeOscillator extends FakeSource {
  type = "sine";
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
}

class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null;
  loop = false;
}

class FakeBiquad extends FakeNode {
  type = "lowpass";
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);
}

class FakeBuffer {
  private readonly data: Float32Array;
  constructor(length: number) {
    this.data = new Float32Array(length);
  }
  getChannelData(): Float32Array {
    return this.data;
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];

  currentTime = 1.5;
  // Low rate keeps the generated noise buffers small.
  sampleRate = 8000;
  state: "suspended" | "running" | "closed" = "suspended";
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  oscillatorCount = 0;
  bufferSourceCount = 0;
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  /** The first gain the engine creates is its master gain. */
  get master(): FakeGain {
    const master = this.gains[0];
    if (master === undefined) throw new Error("no master gain yet");
    return master;
  }

  get sourceCount(): number {
    return this.oscillatorCount + this.bufferSourceCount;
  }

  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createOscillator(): FakeOscillator {
    this.oscillatorCount++;
    return new FakeOscillator();
  }
  createBufferSource(): FakeBufferSource {
    this.bufferSourceCount++;
    return new FakeBufferSource();
  }
  createBuffer(_channels: number, length: number): FakeBuffer {
    return new FakeBuffer(length);
  }
  createBiquadFilter(): FakeBiquad {
    return new FakeBiquad();
  }
  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor();
  }
  resume(): Promise<void> {
    this.resumeCalls++;
    this.state = "running";
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.suspendCalls++;
    this.state = "suspended";
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.closeCalls++;
    this.state = "closed";
    return Promise.resolve();
  }
}

// The fake implements only the subset of AudioContext the engine and voices use,
// so it is not structurally an AudioContext; the cast is the one place that is admitted.
const FakeCtor = FakeAudioContext as unknown as AudioContextCtor;

/** Minimal EventTarget that lets the test count attached listeners. */
class FakeTarget implements EventTarget {
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  addEventListener(type: string, callback: EventListenerOrEventListenerObject | null): void {
    if (callback === null) return;
    const set = this.listeners.get(type) ?? new Set();
    set.add(callback);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, callback: EventListenerOrEventListenerObject | null): void {
    if (callback === null) return;
    this.listeners.get(type)?.delete(callback);
  }
  dispatchEvent(event: Event): boolean {
    for (const cb of [...(this.listeners.get(event.type) ?? [])]) {
      if (typeof cb === "function") cb(event);
      else cb.handleEvent(event);
    }
    return true;
  }
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

const PREFS: SoundPrefs = { muted: false, volume: 0.8, reducedScares: false };

function lastCall(param: FakeParam, method: ParamMethod): ParamCall | undefined {
  return param.calls.filter((c) => c.method === method).at(-1);
}

function unlockedEngine(prefs: SoundPrefs = PREFS): { engine: SoundEngine; ctx: FakeAudioContext } {
  const engine = new SoundEngine({ audioContext: FakeCtor, prefs });
  engine.unlock();
  const ctx = FakeAudioContext.instances.at(-1);
  if (ctx === undefined) throw new Error("unlock() did not create a context");
  return { engine, ctx };
}

/** Lets fire-and-forget promises (resume().then) settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  FakeAudioContext.instances = [];
});

// ── Pure decisions ────────────────────────────────────────────────

describe("masterGainFor (Requirement 23.3)", () => {
  it("is 0 when muted, whatever the volume", () => {
    for (const volume of [0, 0.25, 0.5, 0.8, 1]) {
      expect(masterGainFor({ muted: true, volume })).toBe(0);
    }
  });

  it("is the volume when not muted", () => {
    for (const volume of [0, 0.25, 0.5, 0.8, 1]) {
      expect(masterGainFor({ muted: false, volume })).toBe(volume);
    }
  });

  it("clamps the volume to 0..1", () => {
    expect(masterGainFor({ muted: false, volume: -0.5 })).toBe(0);
    expect(masterGainFor({ muted: false, volume: 1.7 })).toBe(1);
  });

  it("treats a non-finite volume as 0", () => {
    for (const volume of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(masterGainFor({ muted: false, volume })).toBe(0);
    }
  });
});

describe("shouldPlay (Requirement 22.1)", () => {
  it("lists every sound once, as one-shots then loops", () => {
    expect(SOUND_IDS).toEqual([...ONE_SHOT_IDS, ...LOOP_IDS]);
    expect(new Set(SOUND_IDS).size).toBe(SOUND_IDS.length);
  });

  it("plays every sound when reduced scares is off", () => {
    for (const id of SOUND_IDS) expect(shouldPlay(id, { reducedScares: false })).toBe(true);
  });

  it("blocks only the stinger when reduced scares is on", () => {
    for (const id of SOUND_IDS) {
      expect(shouldPlay(id, { reducedScares: true })).toBe(id !== "stinger");
    }
  });
});

// ── No Web Audio (Requirement 23.6) ───────────────────────────────

function exerciseEveryMethod(engine: SoundEngine): void {
  engine.unlock();
  engine.play("creak");
  engine.play("stinger");
  const stop = engine.startLoop("hallway");
  stop();
  engine.startLoop("alarm");
  engine.stopLoop("alarm");
  engine.stopLoop("vampire");
  engine.setPrefs({ muted: true, volume: 0.2, reducedScares: true });
  engine.suspend();
  engine.resume();
  engine.attachUnlockListeners(new FakeTarget())();
  engine.close();
  engine.close();
}

describe("SoundEngine without an AudioContext (Requirement 23.6)", () => {
  it("in node (no global AudioContext) starts idle, becomes unavailable on unlock, and never throws", () => {
    expect(globalThis).not.toHaveProperty("AudioContext");
    const engine = new SoundEngine();
    expect(engine.status).toBe("idle");
    engine.unlock();
    expect(engine.status).toBe("unavailable");
    expect(() => exerciseEveryMethod(engine)).not.toThrow();
    expect(engine.status).toBe("closed");
  });

  it("with audioContext: null is unavailable at once, and every method is a silent no-op", () => {
    const engine = createSoundEngine({ audioContext: null });
    expect(engine).toBeInstanceOf(SoundEngine);
    expect(engine.status).toBe("unavailable");
    const detach = engine.attachUnlockListeners(new FakeTarget());
    expect(() => detach()).not.toThrow();
    expect(() => exerciseEveryMethod(engine)).not.toThrow();
  });

  it("turns unavailable, without throwing, when the AudioContext constructor throws", () => {
    class BrokenAudioContext {
      constructor() {
        throw new Error("no audio device");
      }
    }
    // Not an AudioContext at all; it only has to be constructible.
    const engine = new SoundEngine({ audioContext: BrokenAudioContext as unknown as AudioContextCtor });
    expect(() => engine.unlock()).not.toThrow();
    expect(engine.status).toBe("unavailable");
    expect(() => exerciseEveryMethod(engine)).not.toThrow();
  });

  it("attachUnlockListeners with no target and no window returns a harmless detach", () => {
    const engine = new SoundEngine({ audioContext: FakeCtor });
    const detach = engine.attachUnlockListeners();
    expect(() => detach()).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });
});

// ── With a fake AudioContext ──────────────────────────────────────

describe("SoundEngine with a fake AudioContext", () => {
  it("creates nothing before unlock, then runs and resumes the context on unlock", () => {
    const engine = new SoundEngine({ audioContext: FakeCtor, prefs: PREFS });
    expect(engine.status).toBe("idle");
    expect(FakeAudioContext.instances).toHaveLength(0);

    engine.unlock();
    const ctx = FakeAudioContext.instances[0];
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(engine.status).toBe("running");
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe("running");
    // The master starts at the prefs' gain.
    expect(lastCall(ctx.master.gain, "setValueAtTime")?.args[0]).toBe(0.8);
  });

  it("setPrefs moves the master gain toward the new value, ~95 % of the way within 200 ms (Requirement 23.3)", () => {
    const { engine, ctx } = unlockedEngine();

    engine.setPrefs({ muted: false, volume: 0.3, reducedScares: false });
    const toVolume = lastCall(ctx.master.gain, "setTargetAtTime");
    expect(toVolume).toBeDefined();
    const [target, time, timeConstant] = toVolume?.args ?? [];
    expect(target).toBe(0.3);
    expect(time).toBe(ctx.currentTime);
    expect(timeConstant).toBeGreaterThan(0);
    expect(1 - Math.exp(-0.2 / timeConstant)).toBeGreaterThanOrEqual(0.95);
    expect(engine.targetGain).toBe(0.3);

    engine.setPrefs({ muted: true, volume: 0.3, reducedScares: false });
    expect(lastCall(ctx.master.gain, "setTargetAtTime")?.args[0]).toBe(0);
    expect(engine.targetGain).toBe(0);
  });

  it("suspend silences the master at once and suspends the context; resume restores the gain", () => {
    const { engine, ctx } = unlockedEngine();
    const gain = ctx.master.gain;

    engine.suspend();
    expect(engine.status).toBe("suspended");
    expect(ctx.suspendCalls).toBe(1);
    expect(gain.value).toBe(0);
    expect(gain.calls.at(-1)).toEqual({ method: "setValueAtTime", args: [0, ctx.currentTime] });

    const callsBeforeResume = gain.calls.length;
    engine.resume();
    expect(engine.status).toBe("running");
    expect(ctx.resumeCalls).toBe(2);
    const restore = gain.calls.slice(callsBeforeResume).filter((c) => c.method === "setTargetAtTime");
    expect(restore.map((c) => c.args[0])).toEqual([0.8]);
  });

  it("close closes the context once, is idempotent and leaves the engine closed and silent", () => {
    const { engine, ctx } = unlockedEngine();

    engine.close();
    expect(engine.status).toBe("closed");
    expect(ctx.closeCalls).toBe(1);

    engine.close();
    expect(ctx.closeCalls).toBe(1);
    expect(engine.status).toBe("closed");

    const sources = ctx.sourceCount;
    engine.unlock();
    engine.play("creak");
    engine.startLoop("hallway");
    expect(ctx.sourceCount).toBe(sources);
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("does not start the stinger under reduced scares, but still plays other sounds (Requirement 22.1)", () => {
    const { engine, ctx } = unlockedEngine({ ...PREFS, reducedScares: true });

    const before = ctx.sourceCount;
    engine.play("stinger");
    expect(ctx.sourceCount).toBe(before);

    engine.play("creak");
    expect(ctx.sourceCount).toBeGreaterThan(before);
  });

  it("starts the stinger when reduced scares is off", () => {
    const { engine, ctx } = unlockedEngine();
    const before = ctx.oscillatorCount;
    engine.play("stinger");
    expect(ctx.oscillatorCount).toBeGreaterThan(before);
  });
});

describe("attachUnlockListeners", () => {
  it("unlocks on the first pointerdown, then removes its own listeners once the context runs", async () => {
    const engine = new SoundEngine({ audioContext: FakeCtor, prefs: PREFS });
    const target = new FakeTarget();
    engine.attachUnlockListeners(target);
    expect(target.count("pointerdown")).toBe(1);
    expect(target.count("keydown")).toBe(1);
    expect(engine.status).toBe("idle");

    target.dispatchEvent(new Event("pointerdown"));
    expect(engine.status).toBe("running");
    expect(FakeAudioContext.instances).toHaveLength(1);

    await settle();
    expect(target.count("pointerdown")).toBe(0);
    expect(target.count("keydown")).toBe(0);
  });

  it("the returned detach function removes both listeners, so later gestures do nothing", () => {
    const engine = new SoundEngine({ audioContext: FakeCtor, prefs: PREFS });
    const target = new FakeTarget();
    const detach = engine.attachUnlockListeners(target);

    detach();
    expect(target.count("pointerdown")).toBe(0);
    expect(target.count("keydown")).toBe(0);

    target.dispatchEvent(new Event("pointerdown"));
    target.dispatchEvent(new Event("keydown"));
    expect(engine.status).toBe("idle");
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(() => detach()).not.toThrow();
  });
});
