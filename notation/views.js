// More ways to see the music: a guitar neck with tablature, chords above the words,
// and a live waveform. score.js decides when each is drawn.
import { noteName } from './piano.js';
import { t } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const svgNode = (tag, attrs, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  e.append(...kids);
  return e;
};
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const colourVar = (c) => c === 'chords' ? '--chords' : `--c${c}`;

// A canvas as sharp as the screen. Returns its context, in CSS pixels, or null when hidden.
function surface(canvas) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width) return null;
  const ratio = Math.min(3, devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  return { g, width, height, css: getComputedStyle(canvas) };
}

/* ---------- Guitar ---------- */

const TUNING = [64, 59, 55, 50, 45, 40]; // top string first
const FRETS = 15;
const LOW = TUNING[5], HIGH = TUNING[0] + FRETS;

// Gives every note a string and a fret: { string, fret, shift }, shift being the octaves
// it had to move to be on the neck, or nothing when the strings are all taken. A note
// keeps its place while it sounds, and the hand moves as little as it can.
export function placeOnNeck(notes) {
  const places = new Map();
  let busy = [], hand = 2;
  for (let i = 0; i < notes.length;) {
    const together = [];
    for (const from = notes[i].from; i < notes.length && notes[i].from - from < 0.004; i++) together.push(notes[i]);
    const now = together[0].from;
    busy = busy.filter((b) => b.to > now + 0.004);
    const taken = new Set(busy.map((b) => b.string));
    const wanted = new Map();
    for (const n of together) {
      let pitch = n.pitch;
      while (pitch < LOW) pitch += 12;
      while (pitch > HIGH) pitch -= 12;
      if (!wanted.has(pitch)) wanted.set(pitch, []);
      wanted.get(pitch).push(n);
    }
    // The written voices go before the accompaniment, high notes before low ones.
    const list = [...wanted].sort((a, b) => (a[1][0].colour === 'chords') - (b[1][0].colour === 'chords') || b[0] - a[0]).slice(0, 6);
    let best = null;
    const search = (at, used, picks, cost) => {
      if (best && cost >= best.cost) return;
      if (at === list.length) { best = { cost, picks: [...picks] }; return; }
      const [pitch] = list[at];
      for (let s = 0; s < 6; s++) {
        const fret = pitch - TUNING[s];
        if (fret < 0 || fret > FRETS || used.has(s)) continue;
        used.add(s);
        picks.push([s, fret]);
        search(at + 1, used, picks, cost + (fret ? Math.abs(fret - hand) + fret * 0.15 : 0.5));
        picks.pop();
        used.delete(s);
      }
      picks.push(null); // no string left for it
      search(at + 1, used, picks, cost + 60);
      picks.pop();
    };
    search(0, taken, [], 0);
    best.picks.forEach((pick, k) => {
      if (!pick) return;
      const [string, fret] = pick;
      if (fret) hand += (fret - hand) * 0.4;
      for (const n of list[k][1]) {
        places.set(n, { string, fret, shift: Math.round((TUNING[string] + fret - n.pitch) / 12) });
        busy.push({ string, to: n.to });
      }
    });
  }
  return places;
}

export class Guitar {
  constructor() {
    this.now = el('p', { className: 'now' });
    this.neck = el('div', { className: 'neck', tabIndex: 0 }); // it slides sideways on a phone
    this.neck.setAttribute('role', 'group');
    this.strip = el('canvas', { className: 'tab-strip' });
    this.strip.setAttribute('role', 'img');
    this.hint = el('p', { className: 'hint' });
    this.el = el('div', { className: 'guitar' }, this.now, this.neck, this.strip, this.hint);
    this.draw();
  }
  label() {
    for (const e of [this.svg, this.neck]) e.setAttribute('aria-label', t('view.neck'));
    this.strip.setAttribute('aria-label', t('view.tab'));
    this.hint.textContent = this.single ? '' : t('view.noTab');
    this.hint.hidden = this.single;
  }
  draw() {
    const W = 46, H = 26, LEFT = 44, TOP = 14, width = LEFT + FRETS * W + 8, height = TOP + 5 * H + 32;
    const x = (fret) => fret ? LEFT + (fret - 0.5) * W : LEFT - 20;
    const y = (string) => TOP + string * H;
    const svg = this.svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img' });
    for (const f of [3, 5, 7, 9, 12, 15]) {
      for (const dy of f === 12 ? [-H, H] : [0]) svg.append(svgNode('circle', { class: 'inlay', cx: x(f), cy: TOP + 2.5 * H + dy, r: 5 }));
      const n = svgNode('text', { class: 'fret-number', x: x(f), y: height - 6, 'text-anchor': 'middle' });
      n.textContent = f;
      svg.append(n);
    }
    for (let f = 0; f <= FRETS; f++) svg.append(svgNode('path', { class: f ? 'fret' : 'nut', d: `M${LEFT + f * W} ${TOP}v${5 * H}` }));
    TUNING.forEach((pitch, s) => svg.append(svgNode('path', { class: 'string', d: `M${LEFT - 34} ${y(s)}H${width - 8}`, 'stroke-width': 0.8 + s * 0.35 })));
    this.dots = new Map();
    TUNING.forEach((_, s) => {
      for (let f = 0; f <= FRETS; f++) {
        const text = svgNode('text', { x: x(f), y: y(s) + 4.5, 'text-anchor': 'middle' });
        text.textContent = f;
        const dot = svgNode('g', { class: 'dot' }, svgNode('circle', { cx: x(f), cy: y(s), r: 11.5 }), text);
        this.dots.set(`${s}:${f}`, dot);
        svg.append(dot);
      }
    });
    this.neck.replaceChildren(svg);
  }

  // notes: the pitched ones, in order. single: one line of melody, so tablature makes sense.
  set(notes, bars, single, flats) {
    Object.assign(this, { notes, bars, single, flats, places: placeOnNeck(notes) });
    this.strip.hidden = !single;
    this.lit = new Set();
    for (const d of this.dots.values()) delete d.dataset.on;
    this.label();
  }

  // sounding: the notes heard now
  show(sounding, drums) {
    const on = new Map(), off = [];
    for (const n of sounding) {
      const p = this.places.get(n);
      if (!p) { if (!this.single) off.push(n); continue; } // beside a melody, the accompaniment is left out
      const key = `${p.string}:${p.fret}`;
      if (!on.has(key) || on.get(key) === 'chords') on.set(key, n.colour);
    }
    for (const key of this.lit) if (!on.has(key)) delete this.dots.get(key).dataset.on;
    for (const [key, colour] of on) { const d = this.dots.get(key); if (d.dataset.on !== String(colour)) d.dataset.on = colour; }
    this.lit = new Set(on.keys());
    const names = (list) => [...new Set(list.map((n) => n.pitch))].sort((a, b) => a - b).map((p) => noteName(p, this.flats)).join('  ');
    const text = [names(sounding.filter((n) => this.places.has(n))), off.length && t('view.offNeck', { notes: names(off) }), drums.join(', ')].filter(Boolean).join('  ·  ') || '–';
    if (text !== this.text) this.now.textContent = this.text = text;
  }

  // The tablature slides past a line that marks now. `second` is a second in whole notes.
  // `heard` is the true position when `pos` stands still.
  slide(pos, second, heard = pos) {
    if (!this.single) return;
    const s = surface(this.strip);
    if (!s) return;
    const { g, width, height, css } = s, left = Math.min(120, width * 0.25), scale = Math.max(70, Math.min(120, width / 6)) / second;
    const gap = (height - 28) / 5, y = (string) => 14 + string * gap, x = (at) => left + (at - pos) * scale;
    g.strokeStyle = css.getPropertyValue('--line');
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < 6; i++) { g.moveTo(0, Math.round(y(i)) + 0.5); g.lineTo(width, Math.round(y(i)) + 0.5); }
    for (const b of this.bars) { const at = x(b.from) - 9; if (at > 0 && at < width) { g.moveTo(at, y(0)); g.lineTo(at, y(5)); } }
    g.stroke();
    g.font = '600 14px ui-monospace, Menlo, Consolas, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const n of this.notes) {
      const at = x(n.from);
      if (at < -20 || at > width + 20) continue;
      const p = this.places.get(n);
      if (!p) continue;
      const text = String(p.fret), w = text.length * 9 + 6, lit = heard >= n.from && heard < n.to;
      g.fillStyle = css.getPropertyValue(lit ? colourVar(n.colour) : '--bg');
      g.fillRect(at - w / 2, y(p.string) - 9, w, 18);
      g.fillStyle = css.getPropertyValue(lit ? '--on-accent' : '--text');
      g.fillText(text, at, y(p.string) + 1);
    }
    g.strokeStyle = css.getPropertyValue('--accent');
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(left, 2);
    g.lineTo(left, height - 2);
    g.stroke();
  }
}

/* ---------- Chords ---------- */

const SHAPES = [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['m7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]], ['dim', [0, 3, 6]], ['5', [0, 7]]];
const pitchClass = (n, flats) => noteName(n + 60, flats).replace(/-?\d+$/, '');

// Names the harmony beat by beat from the notes alone: [{ from, name }], one for each change.
export function findChords(notes, bars, beat, flats) {
  const out = [];
  let before = null;
  for (const bar of bars) {
    for (let from = bar.from; from < bar.to - 1e-3; from += beat) {
      const to = Math.min(bar.to, from + beat), weight = new Array(12).fill(0);
      let bass = null, total = 0;
      for (const n of notes) {
        const share = Math.min(to, n.to) - Math.max(from, n.from);
        if (share <= 1e-3) continue;
        weight[n.pitch % 12] += share;
        total += share;
        if (!bass || n.pitch < bass.pitch) bass = n;
      }
      if (!total) continue;
      let best = null;
      for (let root = 0; root < 12; root++) {
        for (const [kind, shape] of SHAPES) {
          const tones = shape.map((i) => weight[(root + i) % 12]);
          if (!tones[0] || (kind !== '5' && tones.filter(Boolean).length < Math.min(3, shape.length))) continue;
          const inside = tones.reduce((a, b) => a + b, 0);
          const score = inside - 1.1 * (total - inside) - 0.06 * total * shape.length + (bass.pitch % 12 === root ? 0.3 * total : 0) - (kind === '5' ? 0.25 * total : 0)
            + (before === `${root}${kind}` ? 0.25 * total : 0);
          if (!best || score > best.score) best = { score, id: `${root}${kind}`, name: pitchClass(root, flats) + kind };
        }
      }
      // Too few notes, or none that fit, change nothing.
      if (!best || best.score < 0.25 * total || best.id === before) continue;
      before = best.id;
      out.push({ from, name: best.name });
    }
  }
  return out;
}

export class Words {
  constructor() {
    this.el = el('div', { className: 'words' });
    this.hint = el('p', { className: 'hint' });
    this.sheet = el('div', { className: 'sheet', lang: '' });
    this.el.append(this.hint, this.sheet);
  }
  label() {
    this.hint.textContent = [this.found && t('view.chordsFound'), this.sheet.firstChild && !this.sung && t('view.noWords'), !this.sheet.firstChild && t('view.noChords')].filter(Boolean).join(' ');
    this.hint.hidden = !this.hint.textContent;
  }

  // tune: abcjs's, with its lines as written. when: Map of a note's place in the text -> the
  // times it sounds. written: chord symbols [{ from, name }], first time through only.
  set({ tune, when, written, notes, bars, beat, flats, fold, length }) {
    this.when = when;
    this.found = !written.length;
    const first = (time) => Math.abs(fold(time) - time) < 1e-3;
    const chords = (written.length ? written : findChords(notes, bars, beat, flats)).filter((c) => first(c.from));
    chords.forEach((c, i) => { c.to = chords[i + 1]?.from ?? length + 1; });
    this.chords = chords;
    this.cells = [];
    this.lit = { chord: null, word: null, bar: null };
    const sung = this.sung = tune.makeVoicesArray().find((voice) => voice.some(({ elem }) => elem.abcelem?.lyric?.some((l) => l.syllable.trim())));
    this.sheet.classList.toggle('chart', !sung);
    this.sheet.replaceChildren(...(sung ? this.lyrics(sung) : this.chart(bars.filter((b) => first(b.from)))));
    this.label();
  }

  lyrics(voice) {
    const notes = voice.filter(({ elem }) => elem.abcelem?.lyric && when(this.when, elem.abcelem.startChar) !== undefined);
    const verses = Math.max(...notes.map(({ elem }) => elem.abcelem.lyric.length));
    const lines = new Map();
    const into = (line) => { if (!lines.has(line)) lines.set(line, el('div', { className: 'words-line' })); return lines.get(line); };
    const cell = (line, chord, syllables = []) => {
      const name = el('b', { textContent: chord?.name || '\u00a0' });
      const texts = Array.from({ length: verses }, (_, i) => el('span', { textContent: syllables[i] || '\u00a0' }));
      if (chord) chord.el = name;
      into(line).append(el('span', { className: 'cell' }, name, ...texts));
      return texts;
    };
    let next = 0;
    for (const { elem, line } of notes) {
      const { startChar: char, lyric } = elem.abcelem, at = when(this.when, char);
      while (next < this.chords.length && this.chords[next].from < at - 1e-3) cell(line, this.chords[next++]); // between two syllables
      const chord = this.chords[next] && Math.abs(this.chords[next].from - at) < 1e-3 ? this.chords[next++] : null;
      const said = lyric.map((l) => l.syllable.trim() ? l.syllable + (l.divider === '-' ? '-' : '') : '');
      if (!chord && !said.some(Boolean)) continue; // a syllable held on
      this.cells.push({ char, from: at, texts: cell(line, chord, said), said });
    }
    const last = [...lines.keys()].pop();
    while (next < this.chords.length) cell(last, this.chords[next++]);
    return [...lines.values()];
  }

  chart(bars) {
    this.bars = [];
    if (!this.chords.length) return [];
    let current = null;
    return bars.map((b) => {
      const mine = this.chords.filter((c) => c.from > b.from - 1e-3 && c.from < b.to - 1e-3);
      const box = el('div', { className: 'chart-bar' });
      if (current && (!mine.length || mine[0].from > b.from + 1e-3)) box.append(el('b', { className: 'same', textContent: '·' }));
      for (const c of mine) { c.el = el('b', { textContent: c.name }); box.append(c.el); current = c; }
      this.bars.push({ ...b, el: box });
      return box;
    });
  }

  // now: the position, and the same place the first time through. Returns what to keep in sight.
  show(pos, folded, playing) {
    const swap = (slot, next) => {
      if (this.lit[slot] === next) return;
      this.lit[slot]?.removeAttribute('data-now');
      next?.setAttribute('data-now', '');
      this.lit[slot] = next;
    };
    const inside = (list) => playing ? list?.find((x) => folded >= x.from - 1e-6 && folded < x.to - 1e-6) : null;
    swap('chord', inside(this.chords)?.el || null);
    swap('bar', this.sung ? null : inside(this.bars)?.el || null);
    let word = null;
    if (playing && this.sung) {
      const cell = this.cells.findLast((c) => c.from <= folded + 1e-6 && c.said.some(Boolean));
      if (cell) {
        const round = this.when.get(cell.char).filter((time) => time <= pos + 1e-6).length - 1;
        word = cell.texts[Math.min(Math.max(0, round), cell.texts.length - 1)];
        if (word.textContent === '\u00a0') word = null;
      }
    }
    swap('word', word);
    return this.lit.word || this.lit.chord || this.lit.bar;
  }
}
const when = (times, char) => times.get(char)?.[0];

/* ---------- Waveform ---------- */

export class Scope {
  constructor() {
    this.canvas = el('canvas', { className: 'scope' });
    this.canvas.setAttribute('role', 'img');
    this.el = el('div', { className: 'wave' }, this.canvas);
  }
  label() { this.canvas.setAttribute('aria-label', t('view.scope')); }
  // meter is an AnalyserNode, or null when nothing plays
  draw(meter) {
    const s = surface(this.canvas);
    if (!s) return;
    const { g, width, height, css } = s, middle = height / 2;
    g.strokeStyle = css.getPropertyValue('--line');
    g.beginPath();
    g.moveTo(0, middle);
    g.lineTo(width, middle);
    g.stroke();
    if (!meter) return;
    this.data ||= new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(this.data);
    const { data } = this, shown = data.length / 2;
    // Starting where the wave rises through zero makes a steady note stand still.
    let start = 0;
    for (let i = 1; i < shown; i++) if (data[i - 1] <= 0 && data[i] > 0) { start = i; break; }
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    this.reach = Math.max(peak, (this.reach || 0.1) * 0.985, 0.08); // quiet music is drawn larger
    g.strokeStyle = css.getPropertyValue('--accent');
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < shown; i++) g.lineTo(i / (shown - 1) * width, middle - data[start + i] / this.reach * middle * 0.9);
    g.stroke();
  }
}
