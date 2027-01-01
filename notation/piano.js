// A piano keyboard drawn as SVG that lights the keys it is told to, and the
// falling notes above it, which land on those keys.
import { t } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const W = 24, H = 120, BW = 15, BH = 74;

export function noteName(pitch, flats) {
  return (flats ? FLAT : SHARP)[pitch % 12] + (Math.floor(pitch / 12) - 1);
}

export class Piano {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'piano';
    this.now = document.createElement('p');
    this.now.className = 'piano-now';
    this.box = document.createElement('div');
    this.box.className = 'piano-keys';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'falling';
    this.canvas.setAttribute('role', 'img');
    this.el.append(this.now, this.box);
    this.keys = new Map();
    this.flats = false;
    this.show(new Map());
    this.label();
  }

  label() {
    this.canvas.setAttribute('aria-label', t('score.falling'));
    this.box.querySelector('svg')?.setAttribute('aria-label', t('score.keyboard'));
  }

  // Whole octaves, C to B, that cover the piece; never fewer than two.
  setRange(low, high, flats) {
    this.flats = flats;
    let from = Math.floor(low / 12) * 12;
    let to = Math.floor(high / 12) * 12 + 11;
    while (to - from < 23) to - high < low - from ? to += 12 : from -= 12;
    const key = `${from}-${to}-${flats}`;
    if (key === this.rangeKey) return;
    this.rangeKey = key;
    this.keys.clear();
    this.lanes = new Map(); // pitch -> [left, width], as fractions of the keyboard
    const whites = ((to - from + 1) / 12) * 7;
    const svg = make('svg', { viewBox: `0 0 ${whites * W} ${H}`, role: 'img' });
    svg.style.maxWidth = this.canvas.style.maxWidth = `${whites * 34}px`;
    const blacks = make('g', {});
    let x = 0;
    for (let p = from; p <= to; p++) {
      const white = WHITE.includes(p % 12);
      const g = make('g', { class: white ? 'key white' : 'key black' });
      const left = white ? x : x - BW / 2;
      const w = white ? W : BW;
      this.lanes.set(p, [left / (whites * W), w / (whites * W)]);
      g.append(make('rect', { x: left + 0.5, y: 0.5, width: w - 1, height: (white ? H : BH) - 1, rx: 2.5 }));
      const label = make('text', { x: left + w / 2, y: white ? H - 9 : BH - 8, 'text-anchor': 'middle' });
      label.textContent = noteName(p, flats);
      if (white && p % 12 === 0) g.classList.add('c-key');
      g.append(label);
      (white ? svg : blacks).append(g);
      this.keys.set(p, g);
      if (white) x += W;
    }
    svg.append(blacks);
    this.box.replaceChildren(this.canvas, svg);
    this.label();
  }

  // active: Map of MIDI pitch -> colour index; drums: names of the drums that sound
  show(active, drums = []) {
    for (const [p, g] of this.keys) {
      const c = active.get(p);
      if (g.dataset.on === (c === undefined ? undefined : String(c))) continue;
      if (c === undefined) delete g.dataset.on; else g.dataset.on = c;
    }
    const names = [...active.keys()].sort((a, b) => a - b).map((p) => noteName(p, this.flats));
    const text = [...names, ...drums].join('  ') || '–';
    if (text !== this.shown) this.now.textContent = this.shown = text;
  }
}

// notes: [{ from, to, pitch, colour }]. A note's lower edge reaches the keys at
// `from` and its upper edge at `to`; `ahead` is how much time fits in the picture.
export function drawFalling(piano, notes, now, ahead) {
  const { canvas, lanes } = piano;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !lanes) return;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const css = getComputedStyle(canvas);
  const colour = (c) => css.getPropertyValue(c === 'chords' ? '--chords' : `--c${c}`);
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  g.fillStyle = css.getPropertyValue('--line');
  for (const [p, [left]] of lanes) if (p % 12 === 0) g.fillRect(Math.round(left * width), 0, 1, height);
  g.font = '600 10px system-ui, sans-serif';
  g.textAlign = 'center';
  // Accompaniment first, so that the written voices stay on top.
  for (const pass of [true, false]) {
    for (const n of notes) {
      if ((n.colour === 'chords') !== pass || n.to <= now || n.from >= now + ahead) continue;
      const lane = lanes.get(n.pitch);
      if (!lane) continue;
      const bottom = Math.min(height, height * (1 - (n.from - now) / ahead));
      const top = height * (1 - (n.to - now) / ahead);
      const x = lane[0] * width + 1, w = Math.max(2, lane[1] * width - 2);
      const h = Math.max(2, bottom - top - 2); // the gap parts repeated notes
      g.globalAlpha = n.from <= now ? 1 : 0.75;
      g.fillStyle = colour(n.colour);
      g.fillRect(x, top + 1, w, h);
      if (w >= 18 && h >= 14) {
        g.globalAlpha = 1;
        g.fillStyle = css.getPropertyValue('--on-accent');
        g.fillText(noteName(n.pitch, piano.flats), x + w / 2, top + h - 3);
      }
    }
  }
  g.globalAlpha = 1;
}

function make(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}
