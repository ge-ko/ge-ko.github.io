// One score card: staff, piano keys, transport, instruments, source.
//
// There is a single clock. The audio is one buffer rendered by abcjs, and its
// position is read from the AudioContext on every frame. Which notes sound at
// that position comes from abcjs: its timing events for the staff and its note
// sequence, the same one the audio is made from, for the keys.
import { readVoices, voiceAt, programAt, setVoiceProgram } from './abc.js';
import { audioSupported, wakeAudio, loadSamples } from './audio.js';
import { Piano, drawFalling } from './piano.js';
import { has, language, number, t } from './i18n.js';

const ABCJS = window.ABCJS;

// Group and General MIDI programs; their names are in i18n.js.
const INSTRUMENTS = [
  ['group.keyboards', [0, 4, 6, 19, 16, 21]],
  ['group.plucked', [24, 25, 29, 32, 33, 46, 11, 12]],
  ['group.strings', [40, 41, 42, 43, 48, 45, 52]],
  ['group.winds', [73, 74, 68, 71, 70, 65, 56, 57, 60]],
];
const DRUMS = 128; // abcjs's number for the percussion channel
function instrumentName(n) {
  if (has(`inst.${n}`)) return t(`inst.${n}`);
  const name = ABCJS.synth.instrumentIndexToName[n].replaceAll('_', ' ');
  return name[0].toUpperCase() + name.slice(1);
}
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
    this.staff = el('div', { className: 'staff', lang: '' });
    this.piano = new Piano();

    const views = this.views = el('div', { className: 'views' });
    views.setAttribute('role', 'group');
    for (const key of ['staff', 'keys', 'both', 'fall']) {
      const b = el('button', { type: 'button', onclick: () => this.setView(key) });
      b.dataset.view = key;
      views.append(b);
    }

    this.playBtn = el('button', { type: 'button', className: 'primary play', onclick: () => this.toggle() });
    this.stopBtn = el('button', { type: 'button', disabled: true, onclick: () => this.stop() });
    this.time = el('span', { className: 'time' });

    this.beat = el('label', { htmlFor: `${id}-bpm` });
    this.bpm = el('input', { type: 'number', id: `${id}-bpm`, min: 20, max: 400, step: 1, inputMode: 'numeric',
      onchange: () => this.setTempo(Number(this.bpm.value)) });
    const step = (n, label) => el('button', { type: 'button', className: 'step', textContent: label, onclick: () => this.setTempo(this.tempo + n) });
    this.slower = step(-5, '−');
    this.faster = step(5, '+');
    const vol = el('input', { type: 'range', id: `${id}-vol`, min: 0, max: 100, value: this.volume * 100,
      oninput: () => this.setVolume(vol.value / 100) });
    this.volumeLabel = el('label', { htmlFor: vol.id });

    this.voicesBox = el('div', { className: 'voices' });
    this.status = el('p', { className: 'status', hidden: true });
    this.status.setAttribute('role', 'status');
    this.warn = el('p', { className: 'abc-warning', hidden: true });
    this.source = el('code', { lang: '' });
    this.summary = el('summary');

    this.el = el('section', { className: 'score' },
      views,
      this.transport = el('div', { className: 'transport' },
        el('div', { className: 'group' }, this.playBtn, this.stopBtn, this.time),
        el('div', { className: 'group' }, this.beat, this.slower, this.bpm, this.faster),
        el('div', { className: 'group volume' }, this.volumeLabel, vol)),
      this.status, this.voicesBox, this.warn, this.staff, this.piano.el,
      el('details', { className: 'source' }, this.summary, el('pre', {}, this.source)));
    this.setView('staff');
    this.setState('idle');
  }

  // Every word on the card that does not come from the ABC.
  label() {
    this.el.lang = language();
    const title = this.tune?.metaText.title;
    this.el.setAttribute('aria-label', typeof title === 'string' && title ? t('score.labelNamed', { title }) : t('score.label'));
    this.views.setAttribute('aria-label', t('score.view'));
    for (const b of this.views.children) b.textContent = t(`score.${b.dataset.view}`);
    this.stopBtn.textContent = t('score.stop');
    this.slower.setAttribute('aria-label', t('score.slower'));
    this.faster.setAttribute('aria-label', t('score.faster'));
    this.volumeLabel.textContent = t('score.volume');
    this.summary.textContent = t('score.source');
    this.beat.textContent = t('score.tempo', { beat: beatSymbol(this.beatLength) });
    this.piano.label();
  }

  // The interface language changed.
  relabel() {
    this.label();
    this.showWarnings();
    this.drawVoices();
    this.setState(this.state);
    if (this.playable && audioSupported) this.say(this.state === 'playing' ? this.missingNote?.() : '');
    else this.sayUnplayable();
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
      this.beatLength = q?.duration?.[0] ?? this.tune.getBeatLength();
      this.bpm.value = this.tempo;
    }
    this.label();
    this.drawVoices();
    this.showTime();
  }

  // New text for the same score, as it is being written: keeps the view, the
  // volume, a tempo the person chose and, if it is playing, the place.
  update(abc) {
    const { tempo, baseTempo } = this;
    this.abc = abc;
    this.tempo = undefined;
    this.render();
    if (tempo !== baseTempo && this.baseTempo === baseTempo) {
      this.tempo = this.bpm.value = tempo;
      this.showTime();
    }
    if (!this.playable) { this.stop(); return this.sayUnplayable(); }
    if (this.state !== 'loading') this.say('');
    this.rebuild();
    if (this.pos > this.length) this.stop();
    else if (this.state === 'idle') this.setState('idle'); // clears “Try again”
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

    this.showWarnings();

    this.makeSequence();
    this.makeStaffSpans();
    this.playable = this.notes.length > 0;
    this.playBtn.disabled = !this.playable || !audioSupported;
    this.sayUnplayable();
    this.lit = new Set();
    if (this.state === 'playing' || this.pos > 0) this.paint();
  }

  sayUnplayable() {
    if (!this.playable) this.say(t('score.noNotes'));
    else if (!audioSupported) this.say(t('score.noAudio'), 'error');
  }

  showWarnings() {
    const warnings = (this.tune.warnings || []).map((w) => new DOMParser().parseFromString(w, 'text/html').body.textContent);
    this.warn.hidden = !warnings.length;
    this.warn.textContent = warnings.length ? t('score.problems', { list: warnings.slice(0, 3).join('; ') }) : '';
  }

  colourOf(voiceId) {
    return Math.max(0, this.info.voices.findIndex((v) => v.id === voiceId)) % COLOURS;
  }

  // The notes abcjs will play, each with the instrument its voice calls for.
  // abcjs itself only applies %%MIDI program in some positions (not in the header
  // per voice, nor after an inline [V:]), so the program is set per note here.
  makeSequence() {
    const seq = this.tune.setUpAudio({ defaultQpm: this.naturalBpm() });
    const swing = this.swing = this.makeSwing();
    this.notes = [];
    this.drumVoices = new Set();
    for (const track of seq.tracks) {
      // Chord-symbol tracks have no place in the text. A voice track can hold
      // notes of more than one V: when overlays are used, so ask per note.
      let char = track.find((e) => e.startChar !== undefined)?.startChar;
      const written = char !== undefined;
      let current = 0;
      for (const e of track) {
        if (e.cmd === 'program') { current = e.instrument; continue; }
        if (e.cmd !== 'note') continue;
        const from = swing(e.start);
        e.duration = swing(e.start + e.duration) - from;
        e.start = from;
        if (e.instrument === undefined) e.instrument = current;
        char = e.startChar ?? char;
        const voice = written ? voiceAt(this.info, char) : null;
        const drum = e.instrument === DRUMS;
        if (drum) this.drumVoices.add(voice);
        else if (written) e.instrument = programAt(this.info, voice, char);
        if (e.duration > 0 && e.volume > 0) {
          this.notes.push({ from: e.start, to: e.start + e.duration, pitch: e.pitch, char: e.startChar, drum,
            colour: voice === null ? CHORDS : this.colourOf(voice) });
        }
      }
    }
    this.sequence = seq;
    this.length = seq.totalDuration;
    const pitches = this.notes.filter((n) => !n.drum).map((n) => n.pitch); // drums have no key on the piano
    if (pitches.length) {
      const flats = (this.tune.getKeySignature().accidentals || []).some((a) => a.acc === 'flat');
      this.piano.setRange(Math.min(...pitches), Math.max(...pitches), flats);
    }
  }

  // %%MIDI swing 66: abcjs reads the line but plays it straight. So eighths off the
  // beat are moved here, to that percentage of the beat, for the sound, the staff
  // and the keys alike. 50 is straight, 66 is triplet feel; abcjs's own limit is 75.
  makeSwing() {
    const percent = Math.min(75, Number(this.abc.match(/^(?:%%|I:)\s*MIDI\s+swing\s+(\d+)/m)?.[1]) || 50);
    const { num, den } = this.tune.getMeterFraction();
    if (percent <= 50 || den > 4 || !num) return (time) => time;
    const late = (percent / 100 - 0.5) / 4;
    const pickup = this.tune.getPickupLength();
    return (time) => {
      const beat = ((time - pickup) / 0.25 + 100) % 1;
      return Math.abs(beat - 0.5) < 0.01 ? time + late : time;
    };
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
        const from = this.swing(ev.milliseconds / scale);
        const hits = (played.get(char) || []).filter((n) => Math.abs(n.from - from) < 0.02);
        const to = hits.length ? Math.max(...hits.map((n) => n.to)) : from + written.get(char);
        this.spans.push({ from, to, ...drawn.get(char), colour: this.colourOf(voiceAt(this.info, char)) });
      }
    }
  }

  /* ---------- Instruments ---------- */

  drawVoices() {
    const many = this.info.voices.length > 1;
    const focused = this.voicesBox.contains(document.activeElement) && document.activeElement.id;
    this.voicesBox.replaceChildren(...this.info.voices.map((v, i) => {
      const id = `${this.id}-v${i}`;
      const name = v.name || (many ? t('score.voice', { id: v.id }) : t('score.instrument'));
      const swatch = el('span', { className: 'swatch' });
      swatch.dataset.colour = this.colourOf(v.id);
      if (this.drumVoices.has(v.id)) return el('div', { className: 'voice' }, swatch, el('span', {}, `${name}: ${instrumentName(DRUMS)}`));
      const select = el('select', { id, onchange: () => this.setInstrument(v.id, Number(select.value)) });
      const groups = INSTRUMENTS.some(([, list]) => list.includes(v.program)) ? INSTRUMENTS : [['group.other', [v.program]], ...INSTRUMENTS];
      for (const [group, list] of groups) {
        select.append(el('optgroup', { label: t(group) }, ...list.map((n) => new Option(instrumentName(n), n))));
      }
      select.value = String(v.program);
      return el('div', { className: 'voice' }, swatch, el('label', { htmlFor: id, textContent: name }), select);
    }));
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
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
      this.say(e.message || t('score.failed'), 'error');
      this.playBtn.textContent = t('score.again');
    }
  }

  async makeBuffer(run) {
    const { pitchToNoteName, instrumentIndexToName, CreateSynth } = ABCJS.synth;
    const sampleOf = (e) => `${instrumentIndexToName[e.instrument]}/${pitchToNoteName[e.pitch]}`;
    const need = new Set();
    for (const track of this.sequence.tracks) for (const e of track) if (e.cmd === 'note') need.add(sampleOf(e));
    const missing = await loadSamples(need, (done, all) => {
      if (run === this.run) this.say(done < all ? t('score.sounds', { done: number(done), all: number(all) }) : t('score.preparing'));
    });
    if (run !== this.run) return null;

    const tracks = this.sequence.tracks.map((t) => t.filter((e) => e.cmd !== 'note' || !missing.has(sampleOf(e))));
    const synth = new CreateSynth();
    // For a bare sequence, abcjs's "measure" is one whole note.
    await synth.init({ audioContext: this.ctx, sequence: { ...this.sequence, tracks }, millisecondsPerMeasure: this.whole() * 1000 });
    try {
      await synth.prime();
    } catch {
      throw new Error(t('score.notPrepared'));
    }
    const buffer = synth.getAudioBuffer();
    if (!buffer) throw new Error(t('score.noNotes'));
    let peak = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      for (const s of buffer.getChannelData(c)) { const a = s < 0 ? -s : s; if (a > peak) peak = a; }
    }
    if (run !== this.run) return null;
    this.headroom = peak > 0 ? 0.95 / Math.max(peak, 0.95) : 1; // loud mixes would clip
    this.missingNote = () => missing.size ? t('score.silent', { notes: [...missing].map((m) => m.split('/')[1]).join(', ') }) : '';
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
    this.say(this.missingNote());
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
    this.playBtn.textContent = t({ idle: 'score.play', loading: 'score.loading', playing: 'score.pause', paused: 'score.play' }[state]);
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
    for (const n of this.notes) if (!n.drum && on(n) && (n.colour !== CHORDS || !keys.has(n.pitch))) keys.set(n.pitch, n.colour);
    this.piano.show(keys);
    this.fall();
  }

  // The falling notes show the next three seconds, whatever the tempo.
  fall() {
    if (this.el.dataset.view === 'fall' && this.notes) drawFalling(this.piano, this.notes.filter((n) => !n.drum), this.pos, 3 / this.whole());
  }

  // The keys views do not scroll with the music; just make sure they are on screen.
  reveal() {
    if (!['keys', 'fall'].includes(this.el.dataset.view)) return;
    const view = this.viewport();
    const over = this.piano.el.getBoundingClientRect().bottom + 8 - view.bottom;
    if (over > 0) view.scrollBy(over);
  }

  // On a new line of music, bring the whole system (every staff of it) into the
  // space between the pinned controls and the pinned keys.
  follow(lit) {
    const note = lit.values().next().value;
    if (!note || !['staff', 'both'].includes(this.el.dataset.view)) return;
    const box = (note.closest('.abcjs-staff-wrapper') || note).getBoundingClientRect();
    const view = this.viewport();
    const top = view.top + this.transport.offsetHeight + 8;
    const bottom = view.bottom - (this.el.dataset.view === 'both' ? this.piano.el.offsetHeight : 0) - 8;
    if (box.top >= top && box.bottom <= bottom) return;
    const spare = Math.max(0, bottom - top - box.height);
    view.scrollBy(box.top - top - Math.min(spare, 24));
  }

  // What the score scrolls in: the preview pane beside the editor, or the page.
  viewport() {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    const pane = this.el.closest('#preview');
    if (pane && getComputedStyle(pane).overflowY === 'auto') {
      const { top, bottom } = pane.getBoundingClientRect();
      return { top, bottom, scrollBy: (y) => pane.scrollBy({ top: y, behavior }) };
    }
    return { top: document.querySelector('.bar')?.offsetHeight || 0, bottom: innerHeight, scrollBy: (y) => scrollBy({ top: y, behavior }) };
  }
}

function beatSymbol(d) {
  const near = (x) => Math.abs(d - x) < 1e-6;
  if (near(1 / 4)) return '♩';
  if (near(1 / 8)) return '♪';
  if (near(3 / 8)) return '♩.';
  for (const den of [2, 4, 8, 16, 32]) if (near(Math.round(d * den) / den)) return `${Math.round(d * den)}/${den}`;
  return t('score.beat');
}
