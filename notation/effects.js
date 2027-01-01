// The sound effects, for the app's whole output. A Chain works in any audio
// context, also an offline one. The settings are shared by every score and kept.
//
//   input ─┬─ straight ─────────────────────────────────────────────────┬─ output
//          └─ bass ─ treble ─┬─ dry ──────────────────┬─ [compressor] ───┘
//                            ├─ reverb ───────────────┤
//                            └─ echo (with feedback) ─┘
// The straight path carries everything when the effects are neutral or bypassed, so
// nothing is changed or delayed then.
import { choice, keepChoice } from './store.js';

// reverb and delay are amounts, 0 to 1; size and time are seconds; bass and treble dB
export const NEUTRAL = { reverb: 0, size: 2, delay: 0, time: 0.3, feedback: 0.3, bass: 0, treble: 0, compress: false };
export const PRESETS = {
  dry: {},
  room: { reverb: 0.25, size: 0.6 },
  hall: { reverb: 0.4, size: 2.2, treble: -1 },
  church: { reverb: 0.6, size: 5, bass: 1, treble: -3 },
  club: { reverb: 0.15, size: 0.9, delay: 0.18, time: 0.25, feedback: 0.3, bass: 5, treble: 2, compress: true },
};
export const RANGES = { reverb: [0, 1, 0.01], size: [0.3, 6, 0.1], delay: [0, 1, 0.01], time: [0.05, 1, 0.01], feedback: [0, 0.85, 0.01], bass: [-12, 12, 1], treble: [-12, 12, 1] };
const full = (preset) => ({ ...NEUTRAL, ...preset });
const isNeutral = (s) => !s.reverb && !s.delay && !s.bass && !s.treble && !s.compress;

/* ---------- The settings ---------- */

const kept = choice('effects', {});
const clean = (s) => {
  const out = { ...NEUTRAL, compress: Boolean(s?.compress) };
  for (const [k, [low, high]] of Object.entries(RANGES)) if (Number.isFinite(s?.[k])) out[k] = Math.min(high, Math.max(low, s[k]));
  return out;
};
const listeners = new Set();
export const effects = {
  preset: kept.preset === 'mine' || Object.hasOwn(PRESETS, kept.preset) ? kept.preset : 'dry',
  mine: clean(kept.mine),
  bypass: Boolean(kept.bypass),
  get settings() { return this.preset === 'mine' ? this.mine : full(PRESETS[this.preset]); },
  choose(preset) { this.preset = preset; this.changed(); },
  // Moving any control makes the sound the person's own, starting from what was there.
  set(key, value) {
    this.mine = clean({ ...this.settings, [key]: value });
    this.preset = 'mine';
    this.changed();
  },
  setBypass(on) { this.bypass = on; this.changed(); },
  changed() {
    keepChoice('effects', { preset: this.preset, mine: this.mine, bypass: this.bypass });
    for (const fn of listeners) fn();
  },
  listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

/* ---------- The sound ---------- */

// Noise that dies away over `seconds`, its high part first, as in a real room.
const impulses = new Map();
export function impulse(ctx, seconds) {
  const key = `${ctx.sampleRate}:${seconds}`;
  if (impulses.has(key)) return impulses.get(key);
  const rate = ctx.sampleRate, length = Math.max(1, Math.floor(rate * seconds)), early = Math.floor(rate * Math.min(0.025, seconds / 40));
  const buffer = ctx.createBuffer(2, length, rate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let low = 0;
    for (let i = early; i < length; i++) {
      const done = i / length;
      const open = 0.7 * (1 - done) ** 2 + 0.06; // how much of the treble is left
      low += open * (Math.random() * 2 - 1 - low);
      data[i] = low * 10 ** (-3 * done); // 60 dB down at the end
    }
  }
  if (impulses.size > 6) impulses.clear();
  impulses.set(key, buffer);
  return buffer;
}

export class Chain {
  constructor(ctx, output) {
    this.ctx = ctx;
    const gain = (value) => { const g = ctx.createGain(); g.gain.value = value; return g; };
    this.input = gain(1);
    this.straight = gain(1);
    this.send = gain(0);
    this.sum = gain(1);
    this.dry = gain(1);
    this.wet = gain(0);
    this.echo = gain(0);
    this.again = gain(0);
    this.bass = Object.assign(ctx.createBiquadFilter(), { type: 'lowshelf' });
    this.treble = Object.assign(ctx.createBiquadFilter(), { type: 'highshelf' });
    this.bass.frequency.value = 220;
    this.treble.frequency.value = 3500;
    this.delay = ctx.createDelay(1.5);
    this.reverb = ctx.createConvolver();
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.2;
    this.output = output;
    this.input.connect(this.straight).connect(output);
    this.input.connect(this.send).connect(this.bass).connect(this.treble);
    this.treble.connect(this.dry).connect(this.sum);
    this.treble.connect(this.delay).connect(this.echo).connect(this.sum);
    this.delay.connect(this.again).connect(this.delay);
    this.reverb.connect(this.wet).connect(this.sum);
    this.sum.connect(output);
  }

  set(s, bypass = false, now = false) {
    const move = (param, value) => now ? param.setValueAtTime(value, this.ctx.currentTime) : param.setTargetAtTime(value, this.ctx.currentTime, 0.02);
    const on = !bypass && !isNeutral(s);
    move(this.straight.gain, on ? 0 : 1);
    move(this.send.gain, on ? 1 : 0);
    if (!on && bypass) return; // leave the rest as it was, for a quick comparison
    move(this.bass.gain, s.bass);
    move(this.treble.gain, s.treble);
    move(this.dry.gain, 1 - 0.35 * s.reverb);
    move(this.wet.gain, 1.3 * s.reverb);
    move(this.echo.gain, s.delay);
    move(this.delay.delayTime, s.time);
    move(this.again.gain, s.feedback);
    // A convolver is the costly part, so it is only wired in when it is heard.
    if (s.reverb && this.size !== s.size) { this.reverb.buffer = impulse(this.ctx, s.size); this.size = s.size; }
    if (Boolean(s.reverb) !== Boolean(this.reverbOn)) {
      this.reverbOn = Boolean(s.reverb);
      if (this.reverbOn) this.treble.connect(this.reverb); else this.treble.disconnect(this.reverb);
    }
    if (s.compress !== Boolean(this.compressorOn)) {
      this.compressorOn = s.compress;
      this.sum.disconnect();
      this.compressor.disconnect();
      if (s.compress) this.sum.connect(this.compressor).connect(this.output); else this.sum.connect(this.output);
    }
  }
}

// Leaves everything up to 0.8 as it is and bends what is louder, so that it never
// passes 1: a last resort against crackling, whatever is set.
export function ceiling(ctx) {
  const shaper = ctx.createWaveShaper(), points = 8193, reach = 4;
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1) * 2 - 1) * reach, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.19 * Math.tanh((a - 0.8) / 0.19));
  }
  shaper.curve = curve;
  const before = ctx.createGain();
  before.gain.value = 1 / reach;
  before.connect(shaper);
  return { input: before, output: shaper };
}

// What the speakers get: effects, ceiling, a meter for the waveform view, volume.
const masters = new WeakMap();
export function master(ctx) {
  if (masters.has(ctx)) return masters.get(ctx);
  const top = ceiling(ctx);
  const chain = new Chain(ctx, top.input);
  const meter = ctx.createAnalyser();
  meter.fftSize = 2048;
  const volume = ctx.createGain();
  top.output.connect(meter).connect(volume).connect(ctx.destination);
  const apply = (now) => chain.set(effects.settings, effects.bypass, now);
  apply(true);
  effects.listen(() => apply(false));
  const made = { input: chain.input, meter, volume, chain };
  masters.set(ctx, made);
  return made;
}
