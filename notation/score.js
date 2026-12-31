// One score card: staff, piano keys, transport, instruments, source.
//
// There is a single clock. The audio is one buffer rendered by abcjs, and its
// position is read from the AudioContext on every frame. Which notes sound at
// that position comes from abcjs: its timing events for the staff and its note
// sequence, the same one the audio is made from, for the keys.
import { readVoices, voiceAt, programAt, setVoiceProgram } from './abc.js';
import { audioSupported, wakeAudio, loadSamples } from './audio.js';
import { Piano, drawFalling } from './piano.js';

const ABCJS = window.ABCJS;

const INSTRUMENTS = [
  ['Keyboards', [[0, 'Piano'], [4, 'Electric piano'], [6, 'Harpsichord'], [19, 'Organ (church)'], [16, 'Organ (drawbar)'], [21, 'Accordion']]],
  ['Plucked and mallets', [[24, 'Guitar (nylon)'], [25, 'Guitar (steel)'], [32, 'Bass (acoustic)'], [33, 'Bass (electric)'], [46, 'Harp'], [11, 'Vibraphone'], [12, 'Marimba']]],
  ['Strings and voices', [[40, 'Violin'], [41, 'Viola'], [42, 'Cello'], [43, 'Double bass'], [48, 'Strings'], [45, 'Pizzicato strings'], [52, 'Choir']]],
  ['Winds', [[73, 'Flute'], [74, 'Recorder'], [68, 'Oboe'], [71, 'Clarinet'], [70, 'Bassoon'], [65, 'Alto sax'], [56, 'Trumpet'], [57, 'Trombone'], [60, 'French horn']]],
];
const KNOWN = new Map(INSTRUMENTS.flatMap(([, list]) => list));
const COLOURS = 4;
const CHORDS = 'chords'; // colour of the chord-symbol accompaniment

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
let uid = 0;
const cards = new Set();

export class ScoreCard {
  constructor(abc, { onChange }) {
    this.abc = abc;
    this.onChange = onChange;
    this.state = 'idle';  // idle | loading | playing | paused
    this.pos = 0;         // playback position, in whole notes at the opening tempo
    this.volume = 0.8;
    this.run = 0;         // bumped to cancel work in flight
    this.id = `score${++uid}`;
    this.build();
    this.render();
    cards.add(this);
    this.scheme = matchMedia('(prefers-color-scheme: dark)');
    this.repaint = () => this.fall();
    this.scheme.addEventListener('change', this.repaint);
    let width = 0;
    this.resizer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (!w || Math.abs(w - width) < 24) return;
      const first = width === 0 && w === this.renderedWidth;
      width = w;
      if (!first) this.draw();
    });
    this.resizer.observe(this.staff);
    // The pinned keys cover this much of the staff, so that much room is kept below it.
    this.panelSizer = new ResizeObserver(() => {
      this.el.style.setProperty('--panel-height', `${this.piano.el.offsetHeight}px`);
      this.fall();
    });
    this.panelSizer.observe(this.piano.el);
  }

  destroy() {
    this.stop();
    this.resizer.disconnect();
    this.panelSizer.disconnect();
    this.scheme.removeEventListener('change', this.repaint);
    clearTimeout(this.rebuildTimer);
    cards.delete(this);
  }

  /* ---------- Layout ---------- */

  build() {
    const id = this.id;
    this.staff = el('div', { className: 'staff' });
    this.piano = new Piano();

    const views = el('div', { className: 'views' });
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'View');
    for (const [key, label] of [['staff', 'Notation'], ['keys', 'Piano keys'], ['both', 'Both'], ['fall', 'Falling notes']]) {
      const b = el('button', { type: 'button', textContent: label, onclick: () => this.setView(key) });
      b.dataset.view = key;
      views.append(b);
    }
    this.views = views;

    this.playBtn = el('button', { type: 'button', className: 'primary play', textContent: 'Play', onclick: () => this.toggle() });
    this.stopBtn = el('button', { type: 'button', textContent: 'Stop', disabled: true, onclick: () => this.stop() });
    this.time = el('span', { className: 'time' });

    this.beat = el('label', { htmlFor: `${id}-bpm` });
    this.bpm = el('input', { type: 'number', id: `${id}-bpm`, min: 20, max: 400, step: 1, inputMode: 'numeric',
      onchange: () => this.setTempo(Number(this.bpm.value)) });
    const step = (n, label, name) => {
      const b = el('button', { type: 'button', className: 'step', textContent: label, onclick: () => this.setTempo(this.tempo + n) });
      b.setAttribute('aria-label', name);
      return b;
    };
    const vol = el('input', { type: 'range', id: `${id}-vol`, min: 0, max: 100, value: this.volume * 100,
      oninput: () => this.setVolume(vol.value / 100) });

    this.voicesBox = el('div', { className: 'voices' });
    this.status = el('p', { className: 'status', hidden: true });
    this.status.setAttribute('role', 'status');
    this.warn = el('p', { className: 'abc-warning', hidden: true });
    this.source = el('code');

    this.el = el('section', { className: 'score' },
      views,
      this.transport = el('div', { className: 'transport' },
        el('div', { className: 'group' }, this.playBtn, this.stopBtn, this.time),
        el('div', { className: 'group' }, this.beat, step(-5, '−', 'Slower'), this.bpm, step(5, '+', 'Faster')),
        el('div', { className: 'group volume' }, el('label', { htmlFor: vol.id, textContent: 'Volume' }), vol)),
      this.status, this.voicesBox, this.warn, this.staff, this.piano.el,
      el('details', { className: 'source' }, el('summary', { textContent: 'Show source' }), el('pre', {}, this.source)));
    this.el.setAttribute('aria-label', 'Score');
    this.setView('staff');
  }

  setView(view) {
    this.el.dataset.view = view;
    for (const b of this.views.children) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    if (this.state === 'playing') { this.follow(this.lit); this.reveal(); }
    this.fall();
  }

  say(text, kind = 'info') {
    this.status.hidden = !text;
    this.status.textContent = text || '';
    this.status.dataset.kind = kind;
  }

  /* ---------- Notation ---------- */

  // Everything that depends on the ABC text.
  render() {
    this.info = readVoices(this.abc);
    this.source.textContent = this.abc.replace(/\n+$/, '');
    this.draw();
    if (this.tempo === undefined) {
      const q = this.tune.metaText.tempo;
      this.baseTempo = this.tempo = q?.bpm ? Math.round(q.bpm) : this.naturalBpm();
      const beat = q?.duration?.[0] ?? this.tune.getBeatLength();
      this.beat.textContent = `Tempo ${beatSymbol(beat)} =`;
      this.bpm.value = this.tempo;
    }
    this.drawVoices();
    this.showTime();
  }

  naturalBpm() { // beats per minute in abcjs's own beat; 120 when the ABC has no usable Q:
    const q = this.tune.metaText.tempo;
    return q?.bpm ? this.tune.getBpm(q) : 120;
  }

  // Seconds per whole note at the ABC's own tempo, and at the chosen one.
  baseWhole() { return 60 / this.naturalBpm() / this.tune.getBeatLength(); }
  whole() { return this.baseWhole() * this.baseTempo / this.tempo; }

  draw() {
    const width = Math.floor(this.staff.clientWidth || this.staff.parentElement?.clientWidth || 700);
    this.renderedWidth = width;
    const options = { add_classes: true, responsive: 'resize', foregroundColor: 'currentColor',
      paddingleft: 0, paddingright: 0, paddingtop: 6, paddingbottom: 6 };
    const reflow = width < 640;
    if (reflow) { // re-flow the bars instead of shrinking the notes
      options.staffwidth = Math.max(300, width);
      options.wrap = { minSpacing: 1.5, maxSpacing: 2.6, preferredMeasuresPerLine: 3 };
    } else options.staffwidth = Math.min(860, width) - 20;
    this.drawn = ABCJS.renderAbc(this.staff, this.abc, options)[0];
    // Re-flowing makes abcjs mix up voices around `&` overlays, in the sound as
    // well as the timing. So both come from the lines as written, never drawn,
    // and are matched to the drawn notes by their position in the text.
    this.tune = reflow ? ABCJS.renderAbc(document.createElement('div'), this.abc, { staffwidth: 740 })[0] : this.drawn;

    const warnings = (this.tune.warnings || []).map((w) => new DOMParser().parseFromString(w, 'text/html').body.textContent);
    this.warn.hidden = !warnings.length;
    this.warn.textContent = warnings.length ? `The ABC has problems: ${warnings.slice(0, 3).join('; ')}` : '';

    this.makeSequence();
    this.makeStaffSpans();
    this.playable = this.notes.length > 0;
    this.playBtn.disabled = !this.playable || !audioSupported;
    if (!this.playable) this.say('There are no notes to play in this block.');
    else if (!audioSupported) this.say('This browser cannot play audio (no Web Audio support). The score still shows.', 'error');
    this.lit = new Set();
    if (this.state === 'playing' || this.pos > 0) this.paint();
  }

  colourOf(voiceId) {
    return Math.max(0, this.info.voices.findIndex((v) => v.id === voiceId)) % COLOURS;
  }

  // The notes abcjs will play, each with the instrument its voice calls for.
  // abcjs itself only applies %%MIDI program in some positions (not in the header
  // per voice, nor after an inline [V:]), so the program is set per note here.
  makeSequence() {
    const seq = this.tune.setUpAudio({ defaultQpm: this.naturalBpm() });
    this.notes = [];
    for (const track of seq.tracks) {
      // Chord-symbol tracks have no place in the text. A voice track can hold
      // notes of more than one V: when overlays are used, so ask per note.
      let char = track.find((e) => e.startChar !== undefined)?.startChar;
      const written = char !== undefined;
      let current = 0;
      for (const e of track) {
        if (e.cmd === 'program') { current = e.instrument; continue; }
        if (e.cmd !== 'note') continue;
        if (e.instrument === undefined) e.instrument = current;
        char = e.startChar ?? char;
        const voice = written ? voiceAt(this.info, char) : null;
        if (written && e.instrument !== 128) e.instrument = programAt(this.info, voice, char); // 128 is percussion
        if (e.duration > 0 && e.volume > 0) {
          this.notes.push({ from: e.start, to: e.start + e.duration, pitch: e.pitch, char: e.startChar,
            colour: voice === null ? CHORDS : this.colourOf(voice) });
        }
      }
    }
    this.sequence = seq;
    this.length = seq.totalDuration;
    const pitches = this.notes.map((n) => n.pitch);
    if (pitches.length) {
      const flats = (this.tune.getKeySignature().accidentals || []).some((a) => a.acc === 'flat');
      this.piano.setRange(Math.min(...pitches), Math.max(...pitches), flats);
    }
  }

  // When each engraved note is due, from abcjs's timing events (which unfold
  // repeats and ties). Lengths come from the played note, or the written one.
  makeStaffSpans() {
    this.spans = [];
    if (!this.notes.length) return;
    const written = new Map();
    for (const voice of this.tune.makeVoicesArray()) {
      for (const { elem } of voice) {
        if (elem.abcelem?.pitches && elem.duration) written.set(elem.abcelem.startChar, elem.duration);
      }
    }
    const drawn = new Map();
    for (const voice of this.drawn.makeVoicesArray()) {
      for (const { elem, line } of voice) {
        if (elem.abcelem?.pitches) drawn.set(elem.abcelem.startChar, { els: elem.elemset.filter(Boolean), line });
      }
    }
    const played = new Map();
    for (const n of this.notes) {
      if (n.char !== undefined) (played.get(n.char) || played.set(n.char, []).get(n.char)).push(n);
    }
    const base = this.baseWhole();
    const timing = new ABCJS.TimingCallbacks(this.tune, { qpm: Math.round(this.naturalBpm()) });
    const scale = 1000 * base * this.naturalBpm() / Math.round(this.naturalBpm());
    for (const ev of timing.noteTimings) {
      if (ev.type !== 'event') continue;
      for (const [i, char] of ev.startCharArray.entries()) {
        // No elements: an invisible rest that fills an overlay, not a note.
        if (!ev.elements[i].length || !written.has(char) || !drawn.has(char)) continue;
        const from = ev.milliseconds / scale;
        const hits = (played.get(char) || []).filter((n) => Math.abs(n.from - from) < 0.02);
        const to = hits.length ? Math.max(...hits.map((n) => n.to)) : from + written.get(char);
        this.spans.push({ from, to, ...drawn.get(char), colour: this.colourOf(voiceAt(this.info, char)) });
      }
    }
  }

  /* ---------- Instruments ---------- */

  drawVoices() {
    const many = this.info.voices.length > 1;
    this.voicesBox.replaceChildren(...this.info.voices.map((v, i) => {
      const id = `${this.id}-v${i}`;
      const select = el('select', { id, onchange: () => this.setInstrument(v.id, Number(select.value)) });
      for (const [group, list] of INSTRUMENTS) {
        const og = el('optgroup', { label: group });
        for (const [n, name] of list) og.append(new Option(name, n));
        select.append(og);
      }
      if (!KNOWN.has(v.program)) {
        const name = ABCJS.synth.instrumentIndexToName[v.program].replaceAll('_', ' ');
        select.prepend(new Option(name[0].toUpperCase() + name.slice(1), v.program));
      }
      select.value = String(v.program);
      const swatch = el('span', { className: 'swatch' });
      swatch.dataset.colour = this.colourOf(v.id);
      return el('div', { className: 'voice' }, swatch,
        el('label', { htmlFor: id, textContent: v.name || (many ? `Voice ${v.id}` : 'Instrument') }), select);
    }));
  }

  setInstrument(voiceId, program) {
    this.abc = setVoiceProgram(this.abc, voiceId, program);
    this.render();
    this.onChange(this.abc);
    this.rebuild();
  }

  /* ---------- Playback ---------- */

  setTempo(bpm) {
    if (!Number.isFinite(bpm) || bpm <= 0) bpm = this.baseTempo;
    bpm = Math.min(400, Math.max(20, Math.round(bpm)));
    this.bpm.value = bpm;
    if (bpm === this.tempo) return;
    this.capture();
    this.silence(); // the old audio runs at the old rate, so the clock stops here
    this.tempo = bpm;
    this.rebuild();
    this.showTime();
    this.fall();
  }

  setVolume(v) {
    this.volume = v;
    if (this.gain) this.gain.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.015);
  }
  level() { return this.volume * this.volume * (this.headroom || 1); }

  // The rendered audio no longer matches the settings: drop it, and if the
  // score was playing carry on from the same place with a new one.
  rebuild() {
    const wasOn = this.state === 'playing' || this.state === 'loading';
    this.capture();
    this.silence();
    this.buffer = null;
    this.run++;
    clearTimeout(this.rebuildTimer);
    if (!wasOn) return;
    this.setState('loading');
    this.rebuildTimer = setTimeout(() => this.play(), 250);
  }

  toggle() {
    if (this.state === 'playing') return this.pause();
    if (this.state === 'loading') return;
    this.play();
  }

  async play() {
    const run = ++this.run;
    clearTimeout(this.rebuildTimer);
    for (const c of cards) if (c !== this && (c.state === 'playing' || c.state === 'loading')) c.pause();
    this.say('');
    this.setState('loading');
    try {
      this.ctx = await wakeAudio(); // the call itself happens inside the tap
      if (run !== this.run) return;
      if (!this.buffer) {
        const made = await this.makeBuffer(run);
        if (run !== this.run) return;
        this.buffer = made;
      }
      this.sound();
    } catch (e) {
      if (run !== this.run) return;
      this.setState(this.pos > 0 ? 'paused' : 'idle');
      this.say(e.message || 'The score could not be played.', 'error');
      this.playBtn.textContent = 'Try again';
    }
  }

  async makeBuffer(run) {
    const { pitchToNoteName, instrumentIndexToName, CreateSynth } = ABCJS.synth;
    const sampleOf = (e) => `${instrumentIndexToName[e.instrument]}/${pitchToNoteName[e.pitch]}`;
    const need = new Set();
    for (const track of this.sequence.tracks) for (const e of track) if (e.cmd === 'note') need.add(sampleOf(e));
    const missing = await loadSamples(need, (done, all) => {
      if (run === this.run) this.say(done < all ? `Loading instruments… ${done} of ${all} sounds` : 'Preparing the sound…');
    });
    if (run !== this.run) return null;

    const tracks = this.sequence.tracks.map((t) => t.filter((e) => e.cmd !== 'note' || !missing.has(sampleOf(e))));
    const synth = new CreateSynth();
    // For a bare sequence, abcjs's "measure" is one whole note.
    await synth.init({ audioContext: this.ctx, sequence: { ...this.sequence, tracks }, millisecondsPerMeasure: this.whole() * 1000 });
    try {
      await synth.prime();
    } catch {
      throw new Error('The instrument sounds arrived but could not be prepared. Reload the page to try again.');
    }
    const buffer = synth.getAudioBuffer();
    if (!buffer) throw new Error('There is nothing to play in this score.');
    let peak = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      for (const s of buffer.getChannelData(c)) { const a = s < 0 ? -s : s; if (a > peak) peak = a; }
    }
    if (run !== this.run) return null;
    this.headroom = peak > 0 ? 0.95 / Math.max(peak, 0.95) : 1; // loud mixes would clip
    this.missingNote = missing.size
      ? `Some notes are silent: the instrument has no sound for ${[...missing].map((m) => m.split('/')[1]).join(', ')}.` : '';
    return buffer;
  }

  sound() {
    const at = Math.min(this.pos * this.whole(), this.buffer.duration);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = this.level();
    this.gain.connect(this.ctx.destination);
    const node = this.node = this.ctx.createBufferSource();
    node.buffer = this.buffer;
    node.connect(this.gain);
    node.onended = () => { if (node === this.node) this.stop(); };
    this.origin = this.ctx.currentTime - at;
    node.start(0, at);
    this.say(this.missingNote);
    this.setState('playing');
    this.reveal();
    const tick = () => {
      if (node !== this.node) return;
      this.capture();
      this.paint();
      this.showTime();
      requestAnimationFrame(tick);
    };
    tick();
  }

  // Read the audio clock into this.pos. outputLatency covers the delay between
  // the browser and the ear, which is large on Bluetooth.
  capture() {
    if (this.state !== 'playing' || !this.node) return;
    const heard = this.ctx.currentTime - this.origin - (this.ctx.outputLatency || 0);
    this.pos = Math.max(0, heard / this.whole());
  }

  silence() {
    const node = this.node;
    this.node = null;
    if (node) { try { node.stop(); } catch { /* already over */ } node.disconnect(); this.gain.disconnect(); }
    this.gain = null;
  }

  pause() {
    this.capture();
    this.run++;
    clearTimeout(this.rebuildTimer);
    this.silence();
    this.say('');
    this.setState(this.pos > 0 ? 'paused' : 'idle');
  }

  stop() {
    this.run++;
    clearTimeout(this.rebuildTimer);
    this.silence();
    this.pos = 0;
    this.line = undefined;
    this.paint(true);
    if (this.playable) this.say('');
    this.setState('idle');
    this.showTime();
  }

  setState(state) {
    this.state = state;
    this.el.dataset.state = state;
    this.playBtn.textContent = { idle: 'Play', loading: 'Loading…', playing: 'Pause', paused: 'Play' }[state];
    this.playBtn.setAttribute('aria-busy', String(state === 'loading'));
    this.stopBtn.disabled = state === 'idle';
  }

  showTime() {
    const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const total = this.length * this.whole();
    const text = `${mmss(Math.min(this.pos * this.whole(), total))} / ${mmss(total)}`;
    if (this.time.textContent !== text) this.time.textContent = text;
  }

  // Light what sounds at this.pos, on the staff and on the keys.
  paint(clear = false) {
    const t = this.pos;
    const gap = 0.025 / this.whole(); // let go just early, so repeated notes re-strike
    const on = (n) => !clear && t >= n.from && t < n.to - Math.min(gap, (n.to - n.from) / 4);

    const lit = new Set();
    let line = null;
    for (const s of this.spans) {
      if (!on(s)) continue;
      line = s.line;
      for (const e of s.els) { lit.add(e); if (!this.lit.has(e)) e.dataset.on = s.colour; }
    }
    for (const e of this.lit) if (!lit.has(e)) delete e.dataset.on;
    if (this.state === 'playing' && line !== null && line !== this.line) this.follow(lit);
    if (line !== null) this.line = line;
    this.lit = lit;

    const keys = new Map();
    for (const n of this.notes) if (on(n) && (n.colour !== CHORDS || !keys.has(n.pitch))) keys.set(n.pitch, n.colour);
    this.piano.show(keys);
    this.fall();
  }

  // The falling notes show the next three seconds, whatever the tempo.
  fall() {
    if (this.el.dataset.view === 'fall' && this.notes) drawFalling(this.piano, this.notes, this.pos, 3 / this.whole());
  }

  // The keys views do not scroll with the music; just make sure they are on screen.
  reveal() {
    if (!['keys', 'fall'].includes(this.el.dataset.view)) return;
    const over = this.piano.el.getBoundingClientRect().bottom + 8 - innerHeight;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (over > 0) scrollBy({ top: over, behavior: calm ? 'auto' : 'smooth' });
  }

  // On a new line of music, bring the whole system (every staff of it) into the
  // space between the pinned controls and the pinned keys.
  follow(lit) {
    const note = lit.values().next().value;
    if (!note || !['staff', 'both'].includes(this.el.dataset.view)) return;
    const box = (note.closest('.abcjs-staff-wrapper') || note).getBoundingClientRect();
    const header = document.querySelector('.bar')?.offsetHeight || 0;
    const top = header + this.transport.offsetHeight + 8;
    const bottom = innerHeight - (this.el.dataset.view === 'both' ? this.piano.el.offsetHeight : 0) - 8;
    if (box.top >= top && box.bottom <= bottom) return;
    const spare = Math.max(0, bottom - top - box.height);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollBy({ top: box.top - top - Math.min(spare, 24), behavior: calm ? 'auto' : 'smooth' });
  }
}

function beatSymbol(d) {
  const near = (x) => Math.abs(d - x) < 1e-6;
  if (near(1 / 4)) return '♩';
  if (near(1 / 8)) return '♪';
  if (near(3 / 8)) return '♩.';
  for (const den of [2, 4, 8, 16, 32]) if (near(Math.round(d * den) / den)) return `${Math.round(d * den)}/${den}`;
  return 'beat';
}
