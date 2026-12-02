// Procedural Web Audio recipes for Fine Print Manor (design "Procedural
// sound", Requirements 23.1, 23.2).
//
// Every sound is built at run time from oscillators, filters, gain envelopes
// and noise buffers generated in code. No audio files, no fetch, no music, so
// nothing here needs an ASSETS-LICENSES.md entry.
//
// Each recipe takes (ctx, destination, opts?) and returns a VoiceHandle:
// - Loops (the drones and the alarm tick) play until stop() is called.
// - One-shots schedule their own end, then disconnect every node and call
//   opts.onEnded. Calling stop() early also cleans up.
//
// Levels are kept low (peaks around 0.05–0.16 per voice) so several voices can
// overlap without clipping. Everything goes into the `destination` the caller
// gives, which for the game is the Sound_Engine's master gain.
//
// No React, no Three.js, no window access. Only `import type` from src/game.

import type { DroneId } from "@/game/rooms/costume";

// ── Public types ──────────────────────────────────────────────────

export interface VoiceHandle {
  /**
   * Stops the voice and disconnects its nodes. `fadeSeconds` (default: a
   * short fade) avoids a click; 0 stops at once. Safe to call more than once.
   */
  stop(fadeSeconds?: number): void;
}

export interface VoiceOptions {
  /** Called once when the voice has finished and released its nodes. */
  onEnded?: () => void;
  /** Start time in context seconds. Default: now. */
  when?: number;
}

export type VoiceRecipe = (
  ctx: BaseAudioContext,
  destination: AudioNode,
  opts?: VoiceOptions,
) => VoiceHandle;

// ── Noise buffers (generated once per context, cached) ────────────

export type NoiseKind = "white" | "brown";

const NOISE_SECONDS = 3;
const TICK_SECONDS = 1;

interface BufferCache {
  white?: AudioBuffer;
  brown?: AudioBuffer;
  tick?: AudioBuffer;
}

const buffers = new WeakMap<BaseAudioContext, BufferCache>();

function cacheFor(ctx: BaseAudioContext): BufferCache {
  let cache = buffers.get(ctx);
  if (cache === undefined) {
    cache = {};
    buffers.set(ctx, cache);
  }
  return cache;
}

/** Small seeded PRNG so the generated noise is the same on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A looping mono noise buffer for this context, built on first use. */
export function noiseBuffer(ctx: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  const cache = cacheFor(ctx);
  const cached = cache[kind];
  if (cached !== undefined) return cached;

  const length = Math.max(1, Math.floor(ctx.sampleRate * NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rand = mulberry32(kind === "white" ? 0x5eed : 0xb40);

  if (kind === "white") {
    for (let i = 0; i < length; i++) data[i] = rand() * 2 - 1;
  } else {
    // Leaky-integrated white noise, then a linear correction so the last
    // sample meets the first one and the loop seam does not click.
    let last = 0;
    let peak = 0;
    for (let i = 0; i < length; i++) {
      last = (last + 0.02 * (rand() * 2 - 1)) / 1.02;
      data[i] = last;
    }
    const drift = data[length - 1] - data[0];
    for (let i = 0; i < length; i++) {
      data[i] -= (drift * i) / Math.max(1, length - 1);
      peak = Math.max(peak, Math.abs(data[i]));
    }
    const scale = peak > 0 ? 0.9 / peak : 1;
    for (let i = 0; i < length; i++) data[i] *= scale;
  }

  cache[kind] = buffer;
  return buffer;
}

/** One second of clock: a "tick" at 0 s and a lower "tock" at 0.5 s. */
function tickBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cache = cacheFor(ctx);
  if (cache.tick !== undefined) return cache.tick;

  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * TICK_SECONDS));
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const rand = mulberry32(0x71c);
  const clicks: Array<{ at: number; freq: number; amp: number }> = [
    { at: 0, freq: 1900, amp: 0.6 },
    { at: 0.5, freq: 1400, amp: 0.5 },
  ];
  const clickLength = Math.floor(rate * 0.03);
  for (const click of clicks) {
    const start = Math.floor(click.at * rate);
    for (let i = 0; i < clickLength && start + i < length; i++) {
      const time = i / rate;
      const env = Math.exp(-time * 220);
      const tone = Math.sin(2 * Math.PI * click.freq * time);
      const grit = (rand() * 2 - 1) * 0.35;
      data[start + i] += click.amp * env * (tone + grit);
    }
  }

  cache.tick = buffer;
  return buffer;
}

// ── Voice: tracks nodes so a sound can always clean itself up ─────

const LOOP_FADE = 0.25;
const ONE_SHOT_FADE = 0.05;
const SILENT = 0.0001;

class Voice implements VoiceHandle {
  readonly out: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private done = false;
  private stopping = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    private readonly defaultFade: number,
    private readonly onEnded?: () => void,
  ) {
    this.out = this.node(ctx.createGain());
    this.out.gain.value = 0;
    this.out.connect(destination);
  }

  source<T extends AudioScheduledSourceNode>(s: T): T {
    this.sources.push(s);
    return s;
  }

  node<T extends AudioNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }

  /** For one-shots: every source stops at `time`, then the voice cleans up. */
  endAt(time: number): void {
    for (const s of this.sources) s.stop(time);
    this.watchEnd();
  }

  stop(fadeSeconds: number = this.defaultFade): void {
    if (this.done) return;
    const now = this.ctx.currentTime;
    if (fadeSeconds > 0 && !this.stopping) {
      this.stopping = true;
      try {
        const g = this.out.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(0, now + fadeSeconds);
        for (const s of this.sources) s.stop(now + fadeSeconds + 0.02);
        this.watchEnd();
        return;
      } catch {
        // Fall through to an immediate stop.
      }
    }
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // Already stopped, or never started.
      }
    }
    this.finish();
  }

  private watchEnd(): void {
    const anchor = this.sources[0];
    if (anchor === undefined) {
      this.finish();
      return;
    }
    anchor.onended = () => this.finish();
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    for (const s of this.sources) s.onended = null;
    for (const n of [...this.sources, ...this.nodes]) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.onEnded?.();
  }
}

// ── Building blocks ───────────────────────────────────────────────

function startTime(ctx: BaseAudioContext, opts: VoiceOptions | undefined): number {
  return Math.max(ctx.currentTime, opts?.when ?? ctx.currentTime);
}

function osc(
  v: Voice,
  ctx: BaseAudioContext,
  type: OscillatorType,
  freq: number,
  t: number,
  detune = 0,
): OscillatorNode {
  const o = v.source(ctx.createOscillator());
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.detune.setValueAtTime(detune, t);
  o.start(t);
  return o;
}

function noise(v: Voice, ctx: BaseAudioContext, kind: NoiseKind, t: number): AudioBufferSourceNode {
  const s = v.source(ctx.createBufferSource());
  s.buffer = noiseBuffer(ctx, kind);
  s.loop = true;
  // Random-ish offset so two noise layers in one voice do not line up.
  s.start(t, (t * 0.731) % NOISE_SECONDS);
  return s;
}

function filter(
  v: Voice,
  ctx: BaseAudioContext,
  type: BiquadFilterType,
  freq: number,
  q: number,
  t: number,
): BiquadFilterNode {
  const f = v.node(ctx.createBiquadFilter());
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  f.Q.setValueAtTime(q, t);
  return f;
}

function gain(v: Voice, ctx: BaseAudioContext, value: number, t: number): GainNode {
  const g = v.node(ctx.createGain());
  g.gain.setValueAtTime(value, t);
  return g;
}

/** A low-frequency oscillator added onto `target` (the param keeps its own value as the centre). */
function lfo(
  v: Voice,
  ctx: BaseAudioContext,
  rate: number,
  depth: number,
  target: AudioParam,
  t: number,
  type: OscillatorType = "sine",
): OscillatorNode {
  const o = osc(v, ctx, type, rate, t);
  const g = gain(v, ctx, depth, t);
  o.connect(g);
  g.connect(target);
  return o;
}

/** Chains nodes left to right and returns the last one. */
function chain(...nodes: AudioNode[]): AudioNode {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}

/** Fades a loop's output in to `level`. */
function fadeIn(v: Voice, t: number, level: number, seconds: number): void {
  const g = v.out.gain;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(level, t + seconds);
}

/** Attack / hold / exponential release on a gain param. Returns the end time. */
function envelope(
  param: AudioParam,
  t: number,
  peak: number,
  attack: number,
  hold: number,
  release: number,
  linearAttack = false,
): number {
  param.setValueAtTime(SILENT, t);
  if (linearAttack) param.linearRampToValueAtTime(peak, t + attack);
  else param.exponentialRampToValueAtTime(peak, t + attack);
  param.setValueAtTime(peak, t + attack + hold);
  param.exponentialRampToValueAtTime(SILENT, t + attack + hold + release);
  return t + attack + hold + release;
}

function oneShot(ctx: BaseAudioContext, destination: AudioNode, opts?: VoiceOptions): Voice {
  return new Voice(ctx, destination, ONE_SHOT_FADE, opts?.onEnded);
}

function loop(ctx: BaseAudioContext, destination: AudioNode, opts?: VoiceOptions): Voice {
  return new Voice(ctx, destination, LOOP_FADE, opts?.onEnded);
}

// ── One-shots ─────────────────────────────────────────────────────

/** Front door creak, ~1.5 s: a stick-slip sawtooth through a resonant band, plus hinge hiss. */
export const doorCreak: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = oneShot(ctx, destination, opts);
  const dur = 1.5;

  const saw = osc(v, ctx, "sawtooth", 95, t);
  saw.frequency.linearRampToValueAtTime(210, t + 0.6);
  saw.frequency.linearRampToValueAtTime(150, t + 1.05);
  saw.frequency.linearRampToValueAtTime(240, t + dur);

  // The "stick-slip" grain: a fast square wave chopping the tone.
  const chop = gain(v, ctx, 0.5, t);
  const grain = lfo(v, ctx, 13, 0.5, chop.gain, t, "square");
  grain.frequency.linearRampToValueAtTime(24, t + 0.7);
  grain.frequency.linearRampToValueAtTime(17, t + dur);

  chain(saw, filter(v, ctx, "bandpass", 850, 5, t), chop);

  const hiss = noise(v, ctx, "white", t);
  chain(hiss, filter(v, ctx, "bandpass", 2300, 1.5, t), gain(v, ctx, 0.2, t), chop);

  chop.connect(v.out);
  const end = envelope(v.out.gain, t, 0.16, 0.08, dur - 0.5, 0.42);
  v.endAt(end + 0.02);
  return v;
};

/** Ghost-rise stinger: a dissonant chord that swells in, then fades. Firm, never ear-splitting. */
export const ghostStinger: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = oneShot(ctx, destination, opts);

  const lp = filter(v, ctx, "lowpass", 300, 2, t);
  lp.frequency.exponentialRampToValueAtTime(2200, t + 0.9);
  lp.frequency.exponentialRampToValueAtTime(600, t + 1.9);
  lp.connect(v.out);

  // A2, B♭2 (minor second), E♭3 (tritone), B♭3: unsettled, not loud.
  const notes: Array<[number, number]> = [
    [110, -4],
    [116.54, 5],
    [155.56, -7],
    [233.08, 3],
  ];
  for (const [freq, detune] of notes) {
    const o = osc(v, ctx, "sawtooth", freq, t, detune);
    o.detune.linearRampToValueAtTime(detune - 30, t + 1.9); // sags as it fades
    chain(o, gain(v, ctx, 0.2, t), lp);
  }
  const sub = osc(v, ctx, "sine", 55, t);
  chain(sub, gain(v, ctx, 0.35, t), v.out);

  v.out.gain.setValueAtTime(SILENT, t);
  v.out.gain.linearRampToValueAtTime(0.13, t + 0.85);
  v.out.gain.exponentialRampToValueAtTime(SILENT, t + 1.9);
  v.endAt(t + 1.95);
  return v;
};

/** Dissolve chime: two bell strikes built from inharmonic sine partials. */
export const dissolveChime: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = oneShot(ctx, destination, opts);
  v.out.gain.setValueAtTime(0.14, t);

  const partials: Array<{ ratio: number; amp: number; decay: number }> = [
    { ratio: 1, amp: 0.5, decay: 2.4 },
    { ratio: 2.01, amp: 0.3, decay: 1.6 },
    { ratio: 2.76, amp: 0.22, decay: 1.1 },
    { ratio: 4.07, amp: 0.12, decay: 0.7 },
    { ratio: 5.43, amp: 0.08, decay: 0.45 },
  ];
  const strikes: Array<{ at: number; base: number; level: number }> = [
    { at: 0, base: 1046.5, level: 1 },
    { at: 0.14, base: 1568, level: 0.6 },
  ];
  let end = t;
  for (const strike of strikes) {
    const ts = t + strike.at;
    for (const p of partials) {
      const o = osc(v, ctx, "sine", strike.base * p.ratio, ts);
      const g = gain(v, ctx, 0, ts);
      g.gain.setValueAtTime(0, ts);
      g.gain.linearRampToValueAtTime(p.amp * strike.level, ts + 0.005);
      g.gain.exponentialRampToValueAtTime(SILENT, ts + p.decay);
      chain(o, g, v.out);
      end = Math.max(end, ts + p.decay);
    }
  }
  v.endAt(end + 0.02);
  return v;
};

/** Coffee sip, ~0.75 s: a rising, bubbly band of noise and a small gulp. */
export const coffeeSip: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = oneShot(ctx, destination, opts);

  const band = filter(v, ctx, "bandpass", 500, 4, t);
  band.frequency.exponentialRampToValueAtTime(1700, t + 0.35);
  band.frequency.exponentialRampToValueAtTime(900, t + 0.6);
  const bubbles = gain(v, ctx, 0.6, t);
  lfo(v, ctx, 11, 0.4, bubbles.gain, t);
  const slurp = gain(v, ctx, SILENT, t);
  envelope(slurp.gain, t, 1, 0.05, 0.3, 0.25);
  chain(noise(v, ctx, "white", t), band, bubbles, slurp, v.out);

  const tg = t + 0.45;
  const gulp = osc(v, ctx, "sine", 220, tg);
  gulp.frequency.exponentialRampToValueAtTime(90, tg + 0.15);
  const gulpGain = gain(v, ctx, SILENT, tg);
  envelope(gulpGain.gain, tg, 0.25, 0.02, 0.03, 0.12);
  chain(gulp, gulpGain, v.out);

  v.out.gain.setValueAtTime(0.12, t);
  v.endAt(t + 0.75);
  return v;
};

// ── Loops ─────────────────────────────────────────────────────────

/** Alarm clock tick-tock: a click every 0.5 s from a looping 1-second buffer. */
export const alarmTick: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);
  const s = v.source(ctx.createBufferSource());
  s.buffer = tickBuffer(ctx);
  s.loop = true;
  s.start(t);
  chain(s, filter(v, ctx, "highpass", 500, 0.7, t), v.out);
  fadeIn(v, t, 0.12, 0.05);
  return v;
};

/** Hallway: low detuned saws and a sub, under a lowpass that breathes slowly. */
export const hallwayDrone: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);
  const lp = filter(v, ctx, "lowpass", 280, 1.2, t);
  lfo(v, ctx, 0.07, 140, lp.frequency, t);
  lp.connect(v.out);

  const layers: Array<[OscillatorType, number, number, number]> = [
    ["sawtooth", 55, 0, 0.35],
    ["sawtooth", 55, 9, 0.35],
    ["triangle", 82.41, -6, 0.25],
    ["sine", 27.5, 0, 0.3],
  ];
  for (const [type, freq, detune, level] of layers) {
    chain(osc(v, ctx, type, freq, t, detune), gain(v, ctx, level, t), lp);
  }
  fadeIn(v, t, 0.07, 2.5);
  return v;
};

/** Vampire dining hall: a low organ-like D minor (root, fifth, minor third) with a slow swell. */
export const vampireDrone: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);
  const swell = gain(v, ctx, 0.85, t);
  lfo(v, ctx, 0.25, 0.15, swell.gain, t);
  const lp = filter(v, ctx, "lowpass", 1100, 0.7, t);
  chain(lp, swell, v.out);

  // D2, A2 (fifth), D3 (octave), F3 (minor third). Triangle + octave sine ≈ organ stops.
  const notes: Array<[number, number]> = [
    [73.42, 0.3],
    [110, 0.25],
    [146.83, 0.15],
    [174.61, 0.12],
  ];
  for (const [freq, level] of notes) {
    chain(osc(v, ctx, "triangle", freq, t), gain(v, ctx, level, t), lp);
    chain(osc(v, ctx, "sine", freq * 2, t, 3), gain(v, ctx, level * 0.4, t), lp);
  }
  fadeIn(v, t, 0.06, 2);
  return v;
};

/** Zombie cellar: a groaning sub that bends in pitch, a growling saw and a brown-noise rumble. */
export const zombieDrone: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);

  const sub = osc(v, ctx, "sine", 41.2, t);
  lfo(v, ctx, 0.18, 3, sub.frequency, t);
  chain(sub, gain(v, ctx, 0.5, t), v.out);

  const growl = osc(v, ctx, "sawtooth", 61.7, t);
  lfo(v, ctx, 0.23, 25, growl.detune, t);
  const throat = filter(v, ctx, "lowpass", 160, 4, t);
  lfo(v, ctx, 0.11, 60, throat.frequency, t);
  chain(growl, throat, gain(v, ctx, 0.3, t), v.out);

  chain(noise(v, ctx, "brown", t), filter(v, ctx, "lowpass", 110, 0.7, t), gain(v, ctx, 0.5, t), v.out);
  fadeIn(v, t, 0.09, 2);
  return v;
};

/** Phantom gallery: an airy whisper of high noise and a faint beating shimmer. */
export const phantomDrone: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);

  const whisper = filter(v, ctx, "bandpass", 3200, 0.9, t);
  lfo(v, ctx, 0.21, 1400, whisper.frequency, t);
  chain(noise(v, ctx, "white", t), whisper, gain(v, ctx, 0.35, t), v.out);

  const shimmer = gain(v, ctx, 0.6, t);
  lfo(v, ctx, 0.33, 0.4, shimmer.gain, t);
  shimmer.connect(v.out);
  const tones: Array<[number, number]> = [
    [1318.5, 0.05],
    [1322, 0.05], // beats against the first at ~3.5 Hz
    [1975.5, 0.03],
  ];
  for (const [freq, level] of tones) {
    chain(osc(v, ctx, "sine", freq, t), gain(v, ctx, level, t), shimmer);
  }
  fadeIn(v, t, 0.06, 2.5);
  return v;
};

/** Mummy crypt: a dusty band of wind that gusts, over a dry low rumble. */
export const mummyDrone: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);

  const band = filter(v, ctx, "bandpass", 650, 1.8, t);
  lfo(v, ctx, 0.09, 380, band.frequency, t);
  const gust = gain(v, ctx, 0.6, t);
  lfo(v, ctx, 0.13, 0.35, gust.gain, t);
  chain(noise(v, ctx, "white", t), band, gust, v.out);

  chain(noise(v, ctx, "brown", t), filter(v, ctx, "lowpass", 220, 0.7, t), gain(v, ctx, 0.4, t), v.out);
  fadeIn(v, t, 0.08, 2.5);
  return v;
};

/** Werewolf library: hollow resonant wind and a distant, slow howl-like glide (PG-13). */
export const werewolfDrone: VoiceRecipe = (ctx, destination, opts) => {
  const t = startTime(ctx, opts);
  const v = loop(ctx, destination, opts);

  const hollow = filter(v, ctx, "bandpass", 420, 6, t);
  lfo(v, ctx, 0.08, 180, hollow.frequency, t);
  const overtone = filter(v, ctx, "bandpass", 840, 8, t);
  lfo(v, ctx, 0.06, 300, overtone.frequency, t);
  const wind = noise(v, ctx, "white", t);
  chain(wind, hollow, gain(v, ctx, 0.6, t), v.out);
  chain(wind, overtone, gain(v, ctx, 0.25, t), v.out);

  // One slow LFO drives both pitch and loudness, so the "howl" rises as it swells.
  const howl = osc(v, ctx, "triangle", 400, t);
  lfo(v, ctx, 5, 6, howl.frequency, t); // slight vibrato
  const howlLevel = gain(v, ctx, 0.5, t);
  const moon = osc(v, ctx, "sine", 0.065, t);
  const toPitch = gain(v, ctx, 110, t);
  const toLevel = gain(v, ctx, 0.5, t);
  moon.connect(toPitch);
  toPitch.connect(howl.frequency);
  moon.connect(toLevel);
  toLevel.connect(howlLevel.gain);
  chain(howl, filter(v, ctx, "lowpass", 1000, 0.7, t), howlLevel, gain(v, ctx, 0.18, t), v.out);

  fadeIn(v, t, 0.07, 2.5);
  return v;
};

/** The ambient recipe for every DroneId (hallway plus one per room costume). */
export const DRONE_VOICES: Record<DroneId, VoiceRecipe> = {
  hallway: hallwayDrone,
  vampire: vampireDrone,
  zombie: zombieDrone,
  phantom: phantomDrone,
  mummy: mummyDrone,
  werewolf: werewolfDrone,
};
