// A piano keyboard drawn as SVG that lights the keys it is told to.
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
    this.el.append(this.now, this.box);
    this.keys = new Map();
    this.flats = false;
    this.show(new Map());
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
    const whites = ((to - from + 1) / 12) * 7;
    const svg = make('svg', { viewBox: `0 0 ${whites * W} ${H}`, role: 'img', 'aria-label': 'Piano keyboard' });
    svg.style.maxWidth = `${whites * 34}px`;
    const blacks = make('g', {});
    let x = 0;
    for (let p = from; p <= to; p++) {
      const white = WHITE.includes(p % 12);
      const g = make('g', { class: white ? 'key white' : 'key black' });
      const left = white ? x : x - BW / 2;
      const w = white ? W : BW;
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
    this.box.replaceChildren(svg);
  }

  // active: Map of MIDI pitch -> colour index
  show(active) {
    for (const [p, g] of this.keys) {
      const c = active.get(p);
      if (g.dataset.on === (c === undefined ? undefined : String(c))) continue;
      if (c === undefined) delete g.dataset.on; else g.dataset.on = c;
    }
    const names = [...active.keys()].sort((a, b) => a - b).map((p) => noteName(p, this.flats));
    this.now.textContent = names.length ? names.join('  ') : '–';
  }
}

function make(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}
