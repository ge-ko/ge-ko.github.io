// Plays a list of notes. Every note is its own sound, started on the AudioContext's
// clock a little ahead of time, so that volume, pan, mute and solo act at once, and
// a jump, a loop or a new tempo needs no new audio. Nothing here touches the page.
//
// Positions are in whole notes from the start, counted with repeats played out.
// A stretch says which positions sound when: { at, from, to }, from `at` on the
// audio clock onwards. A loop is one stretch after another.
import { master } from './effects.js';
import { sound } from './audio.js';

const AHEAD = 0.7;         // seconds planned ahead
const AHEAD_HIDDEN = 2.5;  // browsers wake a hidden tab only about once a second
const RELEASE = 0.2;       // as abcjs fades a note
const LOUDNESS = 3;        // abcjs's own factor for these soundfonts
// What a note's velocity does to its sound, the same for every voice and instrument.
export const loudness = (velocity) => velocity / 96 * LOUDNESS;

export class Player {
  // notes: [{ from, to, sound, volume, cents, voice }] in order of `from`; sound is a key of audio.js
  // clicks: [{ at, accent }]
  constructor(ctx, onEnd) {
    this.ctx = ctx;
    this.onEnd = onEnd;
    this.master = master(ctx);
    this.mix = ctx.createGain();      // room for loud chords
    this.mix.connect(this.master.input);
    this.ticks = ctx.createGain();    // the metronome; always planned, heard when on
    this.ticks.gain.value = 0;
    this.ticks.connect(this.master.volume);
    this.counter = ctx.createGain();  // the count-in
    this.counter.connect(this.master.volume);
    this.channels = new Map();        // voice -> { gain, pan }
    this.live = new Set();
    this.stretches = [];
    this.on = false;
    this.wake = () => { if (this.on) this.plan(); };
    document.addEventListener('visibilitychange', this.wake);
  }
  destroy() {
    this.stop();
    document.removeEventListener('visibilitychange', this.wake);
    this.mix.disconnect();
    this.ticks.disconnect();
    this.counter.disconnect();
  }

  // { notes, clicks, length, whole }: whole is the seconds a whole note lasts
  set(piece) {
    Object.assign(this, piece);
    if (piece.notes) this.mix.gain.value = this.headroom();
  }
  // One gain for the whole piece, so the balance between the voices is not touched.
  // Notes add up. This guesses the loudest moment from the sounds themselves, and
  // the ceiling in effects.js catches what the guess misses.
  headroom() {
    const changes = [];
    for (const n of this.notes) {
      const made = sound(n.sound), peak = made ? made.peak * made.level * loudness(n.volume) : 0;
      changes.push([n.from, peak], [n.to, -peak]);
    }
    changes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let sum = 0, most = 0;
    for (const [, by] of changes) { sum += by; most = Math.max(most, sum); }
    return Math.min(1, 0.95 / Math.max(0.01, 0.6 * most));
  }

  channel(voice) {
    if (!this.channels.has(voice)) {
      const gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner?.();
      if (pan) gain.connect(pan).connect(this.mix); else gain.connect(this.mix);
      this.channels.set(voice, { gain, pan });
    }
    return this.channels.get(voice);
  }
  // levels: Map of voice -> { volume, pan }, volume 0 when it is not to be heard
  level(levels) {
    const now = this.ctx.currentTime;
    for (const [voice, { volume, pan }] of levels) {
      const c = this.channel(voice);
      c.gain.gain.setTargetAtTime(volume, now, 0.012);
      c.pan?.pan.setTargetAtTime(pan, now, 0.012);
    }
  }
  setMetronome(on) { this.ticks.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.005); }

  /* ---------- Playing ---------- */

  // loop is { from, to } or null. lead is how many whole notes of clicks come first,
  // and leadClicks where, as [{ before, accent }].
  play(pos, { loop = null, lead = 0, leadClicks = [] } = {}) {
    this.cancel();
    this.loop = loop;
    const start = this.ctx.currentTime + 0.05;
    for (const c of leadClicks) this.click(start + (lead - c.before) * this.whole, c.accent, this.counter);
    this.counting = lead ? { from: start, to: start + lead * this.whole, clicks: leadClicks.map((c) => start + (lead - c.before) * this.whole) } : null;
    this.stretches = [];
    this.begin(start + lead * this.whole, pos);
    this.on = true;
    this.clock = null;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.plan(), 60);
    this.plan();
  }
  begin(at, pos) {
    const { loop } = this;
    const to = loop && pos < loop.to - 1e-6 ? loop.to : this.length;
    const s = { at, from: pos, to, cut: Boolean(loop), next: this.firstFrom(pos), tick: this.clicks.findIndex((c) => c.at >= pos - 1e-6), held: true };
    if (s.tick < 0) s.tick = this.clicks.length;
    this.stretches.push(s);
    if (this.stretches.length > 8) this.stretches.shift();
  }
  firstFrom(pos) {
    let low = 0, high = this.notes.length;
    while (low < high) { const mid = (low + high) >> 1; if (this.notes[mid].from < pos - 1e-6) low = mid + 1; else high = mid; }
    return low;
  }
  endOf(s) { return s.at + (s.to - s.from) * this.whole; }

  plan() {
    const horizon = this.ctx.currentTime + (document.hidden ? AHEAD_HIDDEN : AHEAD);
    for (;;) {
      const s = this.stretches.at(-1);
      if (s.held && s.at < horizon) { // what was already sounding where this stretch begins
        s.held = false;
        for (let i = 0; i < s.next; i++) if (this.notes[i].to > s.from + 1e-6) this.strike(this.notes[i], s);
      }
      while (s.next < this.notes.length && this.notes[s.next].from < s.to - 1e-6 && s.at + (this.notes[s.next].from - s.from) * this.whole < horizon) this.strike(this.notes[s.next++], s);
      while (s.tick < this.clicks.length && this.clicks[s.tick].at < s.to - 1e-6 && s.at + (this.clicks[s.tick].at - s.from) * this.whole < horizon) {
        const c = this.clicks[s.tick++];
        this.click(s.at + (c.at - s.from) * this.whole, c.accent, this.ticks);
      }
      const end = this.endOf(s);
      if (this.loop && end < horizon && this.loop.to - this.loop.from > 1e-3) { this.begin(end, this.loop.from); continue; }
      if (!this.loop && this.heard() > end + 0.05) { this.halt(); this.onEnd(); }
      return;
    }
  }

  strike(n, s) {
    const made = sound(n.sound);
    if (!made) return;
    const { ctx } = this;
    let at = s.at + (Math.max(n.from, s.from) - s.from) * this.whole;
    let into = Math.max(0, s.from - n.from) * this.whole;
    const cut = s.cut && n.to > s.to + 1e-6;
    const end = s.at + ((cut ? s.to : n.to) - s.from) * this.whole;
    const late = ctx.currentTime - at;
    if (late > 0) { at += late; into += late; } // the page was busy: join the note where it should be by now
    if (into >= made.buffer.duration || end - at < 0.005) return;
    const node = ctx.createBufferSource(), gain = ctx.createGain(), level = loudness(n.volume) * made.level, fade = cut ? 0.03 : RELEASE;
    node.buffer = made.buffer;
    if (n.cents) node.playbackRate.value = 2 ** (n.cents / 1200);
    gain.gain.setValueAtTime(into ? 0 : level, at);
    if (into) gain.gain.linearRampToValueAtTime(level, at + Math.min(0.012, (end - at) / 2));
    gain.gain.setValueAtTime(level, end);
    gain.gain.linearRampToValueAtTime(0, end + fade);
    node.connect(gain).connect(this.channel(n.voice).gain);
    node.start(at, into);
    node.stop(end + fade);
    this.hold(node, gain, at);
  }
  click(at, accent, to) {
    if (at < this.ctx.currentTime - 0.02) return;
    const node = this.ctx.createBufferSource();
    node.buffer = clickSound(this.ctx, accent);
    node.connect(to);
    node.start(at);
    this.hold(node, null, at);
  }
  hold(node, gain, at) {
    const entry = { node, gain, at };
    this.live.add(entry);
    node.onended = () => { this.live.delete(entry); node.disconnect(); gain?.disconnect(); };
  }

  // Takes back what is planned, and lets go of what sounds without a crackle.
  cancel() {
    const now = this.ctx.currentTime;
    for (const { node, gain, at } of this.live) {
      try {
        if (gain && at <= now) {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setTargetAtTime(0, now, 0.006);
          node.stop(now + 0.04);
        } else node.stop();
      } catch { /* already over */ }
    }
  }
  halt() { this.on = false; clearInterval(this.timer); }
  stop() { this.halt(); this.cancel(); }

  /* ---------- The clock ---------- */

  // The moment on the audio clock that is being heard now. The audio clock moves in
  // small steps and its latency wavers, so the page's smooth clock carries the time
  // and is gently kept in line with it.
  heard() {
    const { ctx } = this;
    const exact = ctx.currentTime - (ctx.outputLatency || 0), smooth = performance.now() / 1000;
    const gap = exact - smooth;
    if (!this.clock || Math.abs(gap - this.clock.gap) > 0.06) this.clock = { gap, last: -Infinity };
    else this.clock.gap += (gap - this.clock.gap) * 0.04;
    this.clock.last = Math.max(this.clock.last, smooth + this.clock.gap); // never backwards
    return this.clock.last;
  }
  // { pos, count }: count is the click of the count-in, from 1, or 0 once the music plays
  position() {
    const now = this.heard();
    let s = this.stretches[0];
    for (const x of this.stretches) if (x.at <= now) s = x;
    if (now < s.at) return { pos: s.from, count: this.counting ? Math.max(1, this.counting.clicks.filter((c) => c <= now).length) : 0 };
    return { pos: Math.min(s.to, s.from + (now - s.at) / this.whole), count: 0 };
  }
}

const clicks = new WeakMap();
function clickSound(ctx, accent) {
  if (!clicks.has(ctx)) {
    clicks.set(ctx, [1000, 1600].map((pitch) => {
      const length = Math.floor(ctx.sampleRate * 0.05), buffer = ctx.createBuffer(1, length, ctx.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.sin(2 * Math.PI * pitch * i / ctx.sampleRate) * Math.exp(-i / length * 7) * (pitch > 1200 ? 0.7 : 0.4);
      return buffer;
    }));
  }
  return clicks.get(ctx)[accent ? 1 : 0];
}
