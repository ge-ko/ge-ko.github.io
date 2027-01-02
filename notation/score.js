// One score card: staff, other views, transport, mixer, effects.
//
// There is a single clock. player.js plans every note on the AudioContext, and the
// card asks it where the music is on every frame. Which notes sound there comes from
// abcjs: its timing events for the staff and its note sequence, the same one that is
// played, for everything else.
import { readVoices, readVelocities, voiceAt, voiceGroups, programAt, setVoiceProgram, setVoiceDrums, clearVoiceDrums } from './abc.js';
import { Blocked, audioRuns, audioSupported, clearSounds, confirmAudio, wakeAudio, loadSounds } from './audio.js';
import { effects, PRESETS, RANGES } from './effects.js';
import { Piano, drawFalling } from './piano.js';
import { ownSignatures, partId, partName, placeSignatures, showPartNames } from './parts.js';
import { DRUMS, closePanel, drumName, instrumentButton, instrumentName, openPanel } from './picker.js';
import { Player } from './player.js';
import { choice, keepChoice } from './store.js';
import { Guitar, Scope, Words } from './views.js';
import { announce } from './live.js';
import { language, number, t } from './i18n.js';

const ABCJS = window.ABCJS;
const VIEWS = ['staff', 'keys', 'both', 'fall', 'guitar', 'words', 'wave'];
const COLOURS = 4;
const CHORDS = 'chords'; // the chord-symbol accompaniment: its colour, and its place in the mixer
const PLAIN = { volume: 1, pan: 0, mute: false, solo: false, transpose: 0 };

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const signed = (n) => n > 0 ? `+${number(n)}` : number(n).replace('-', '−');
// The player's buttons: the usual shapes, and the name for those who do not see them.
const ICONS = {
  play: 'M7 4.5v15l12.5-7.5z', pause: 'M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z', start: 'M5 5h2.6v14H5zM19 5v14L8.6 12z',
  settings: 'M4 5.2h6.3a2.5 2.5 0 0 1 4.8 0H20v1.7h-4.9a2.5 2.5 0 0 1-4.8 0H4zM4 11.2h1.3a2.5 2.5 0 0 1 4.8 0H20v1.7h-9.9a2.5 2.5 0 0 1-4.8 0H4zM4 17.2h9.3a2.5 2.5 0 0 1 4.8 0H20v1.7h-1.9a2.5 2.5 0 0 1-4.8 0H4z',
  close: 'M6.2 4.9 12 10.7l5.8-5.8 1.3 1.3L13.3 12l5.8 5.8-1.3 1.3L12 13.3l-5.8 5.8-1.3-1.3L10.7 12 4.9 6.2z',
  volume: 'M4 9v6h3.8L13 19.5v-15L7.8 9zM15 8.4v1.9a2 2 0 0 1 0 3.4v1.9a3.8 3.8 0 0 0 0-7.2z',
  loading: 'M5 10.2a1.8 1.8 0 1 0 .01 0zM12 10.2a1.8 1.8 0 1 0 .01 0zM19 10.2a1.8 1.8 0 1 0 .01 0z',
};
function face(button, icon, name) {
  if (button.dataset.icon !== icon) {
    button.dataset.icon = icon;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', ICONS[icon]);
    svg.append(path);
    button.replaceChildren(svg, el('span', { className: 'unseen' }));
  }
  button.lastChild.textContent = button.title = name;
  button.setAttribute('aria-label', name);
}
const calm = matchMedia('(prefers-reduced-motion: reduce)'); // then nothing slides: see still()
let uid = 0;
const cards = new Set();

// The sounds of the document come before anyone presses Play, so that the music starts soon
// after the tap. But not before the first tap or key on the page: reading alone loads nothing.
let touched = false, fetchTimer;
function fetchAhead(wait = 1200) {
  clearTimeout(fetchTimer);
  if (!touched || !audioSupported || navigator.connection?.saveData) return;
  fetchTimer = setTimeout(() => {
    // What goes wrong here is told when Play is pressed.
    loadSounds(new Set([...cards].flatMap((c) => c.notes.map(soundOf))), () => {}).catch(() => {});
  }, wait);
}
for (const type of ['pointerdown', 'keydown']) {
  document.addEventListener(type, () => { touched = true; fetchAhead(150); }, { once: true, capture: true, passive: true });
}
// Another set of sounds was chosen: nothing of the old one stays, and the new one comes as for a document just opened.
export function changeSounds() {
  for (const c of cards) if (c.state === 'playing' || c.state === 'loading') c.pause();
  clearSounds();
  fetchAhead(150);
}
const soundOf = (n) => `${ABCJS.synth.instrumentIndexToName[n.instrument]}/${ABCJS.synth.pitchToNoteName[n.pitch]}`;

let latest = null; // the card that was used last; the keyboard goes to it

export class ScoreCard {
  constructor(abc, { onChange, ownNames = false }) {
    this.abc = this.original = abc;
    this.onChange = onChange;
    this.ownNames = ownNames; // in a book the names beside the staves stay as written
    this.state = 'idle';  // idle | loading | playing | paused
    this.pos = 0;         // playback position, in whole notes at the opening tempo
    this.volume = 0.8;
    this.loop = { on: false, from: null, to: null }; // null: from the start, to the end
    this.metronome = this.countIn = false;
    this.mix = new Map(); // voice -> what differs from PLAIN
    this.run = 0;         // bumped to cancel work in flight
    this.taps = [];
    this.id = `score${++uid}`;
    this.build();
    this.render();
    cards.add(this);
    this.scheme = matchMedia('(prefers-color-scheme: dark)');
    this.repaint = () => this.paint();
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
      this.drawView();
    });
    for (const e of [this.piano.el, this.guitar.el, this.scope.el]) this.panelSizer.observe(e);
    // The open settings are pinned right below the player.
    this.barSizer = new ResizeObserver(() => { this.el.style.setProperty('--player', `${this.transport.offsetHeight}px`); this.showTab(); });
    this.barSizer.observe(this.transport);
    this.unlisten = effects.listen(() => this.showEffects());
  }

  destroy() {
    this.setZen(false);
    this.stop();
    this.player?.destroy();
    this.resizer.disconnect();
    this.panelSizer.disconnect();
    this.barSizer.disconnect();
    this.scheme.removeEventListener('change', this.repaint);
    this.unlisten();
    clearTimeout(this.tempoTimer);
    cards.delete(this);
    if (latest === this) latest = null;
  }

  /* ---------- Layout ---------- */

  build() {
    const { id } = this;
    const button = (props, run) => el('button', { type: 'button', ...props, onclick: run });
    this.staff = el('div', { className: 'staff', lang: '' });
    this.piano = new Piano();
    this.guitar = new Guitar();
    this.words = new Words();
    this.scope = new Scope();

    const views = this.views = el('div', { className: 'views' });
    views.setAttribute('role', 'tablist');
    for (const key of VIEWS) {
      const b = button({}, () => { this.setView(key); keepChoice('view', key); });
      b.dataset.view = key;
      b.id = `${id}-tab-${key}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', `${id}-panel`);
      views.append(b);
    }
    views.addEventListener('keydown', (e) => {
      const all = [...views.children], at = all.indexOf(e.target);
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[e.key];
      if (at < 0 || to === undefined) return;
      e.preventDefault();
      const next = all[(to + all.length) % all.length];
      next.click();
      next.focus();
    });

    this.playBtn = button({ className: 'icon primary play' }, () => this.toggle());
    this.startBtn = button({ className: 'icon' }, () => this.toStart());
    this.settingsBtn = button({ className: 'icon settings-button' }, () => this.openSettings(this.settings.hidden));
    this.settingsBtn.setAttribute('aria-controls', `${id}-settings`);
    this.settingsBtn.setAttribute('aria-expanded', 'false');
    this.zenOut = button({ className: 'icon', hidden: true }, () => this.setZen(false));
    this.time = el('span', { className: 'time' });
    this.count = el('span', { className: 'count', hidden: true });
    this.count.setAttribute('aria-hidden', 'true');

    this.loopBtn = button({}, () => this.setLoop({ ...this.loop, on: !this.loop.on }));
    this.aBtn = button({ className: 'step', textContent: 'A' }, () => this.markLoop('from'));
    this.bBtn = button({ className: 'step', textContent: 'B' }, () => this.markLoop('to'));
    this.noAB = button({ className: 'step quiet', textContent: '✕', hidden: true }, () => { this.setLoop({ ...this.loop, from: null, to: null }); this.loopBtn.focus(); });
    this.clickBtn = button({}, () => this.setMetronome(!this.metronome));
    this.countBtn = button({}, () => { this.countIn = !this.countIn; this.showToggles(); });
    this.followBtn = button({}, () => { this.setFollow(!this.following); keepChoice('follow', this.following); });
    this.zenBtn = button({ className: 'zen-button' }, () => this.setZen(!this.zen));
    this.helpBtn = button({ className: 'step', textContent: '?' }, () => this.help());
    this.helpBtn.setAttribute('aria-expanded', 'false');
    this.following = choice('follow', true);

    this.buildSeek();

    this.beat = el('label', { htmlFor: `${id}-bpm` });
    this.tempoBar = el('input', { type: 'range', step: 1, oninput: () => this.setTempo(Number(this.tempoBar.value)) });
    this.bpm = el('input', { type: 'number', id: `${id}-bpm`, min: 20, max: 400, step: 1, inputMode: 'numeric',
      onchange: () => this.setTempo(Number(this.bpm.value)) });
    this.tapBtn = button({}, () => this.tap());
    this.tempoBack = button({}, () => this.setTempo(this.baseTempo));
    this.volumeBar = el('input', { type: 'range', id: `${id}-vol`, min: 0, max: 100, value: this.volume * 100,
      oninput: () => this.setVolume(this.volumeBar.value / 100) });
    this.volumeLabel = el('label', { htmlFor: this.volumeBar.id });
    this.allBox = el('div', { className: 'group anchor all-voices' }); // the instruments, many voices at a time

    this.voicesBox = el('div', { className: 'voices' });
    this.mixSummary = el('summary');
    this.resetBtn = button({}, () => this.resetMix());
    this.mixer = el('details', { className: 'mixer', open: choice('mixer', false), ontoggle: () => keepChoice('mixer', this.mixer.open) }, this.mixSummary, this.voicesBox, el('p', { className: 'mixer-foot' }, this.resetBtn));
    this.fxSummary = el('summary');
    this.fxBox = el('div', { className: 'fx' });
    this.fx = el('details', { className: 'effects', ontoggle: () => this.showEffects(true) }, this.fxSummary, this.fxBox);

    this.status = el('p', { className: 'status', hidden: true });
    this.warn = el('p', { className: 'abc-warning', hidden: true });

    // In sight all the time: two buttons, the place in the piece, the volume, the views, and the way to the rest.
    // The rest is folded away, so that the staff comes right after.
    this.el = el('section', { className: 'score' },
      this.transport = el('div', { className: 'transport' },
        el('div', { className: 'group main' }, this.startBtn, this.playBtn, this.count),
        this.seekBox, this.time,
        el('div', { className: 'group volume' }, this.volumeLabel, this.volumeBar),
        this.settingsBtn, this.zenOut, views, this.status),
      this.settings = el('div', { className: 'settings', id: `${id}-settings`, hidden: true },
        el('div', { className: 'knobs' },
          el('div', { className: 'group tempo' }, this.beat, this.tempoBar, this.bpm, this.tapBtn, this.tempoBack), this.allBox,
          el('div', { className: 'group options' }, this.clickBtn, this.countBtn, this.followBtn, this.zenBtn, el('span', { className: 'anchor' }, this.helpBtn)),
          this.loopGroup = el('div', { className: 'group loop' }, this.loopBtn, this.aBtn, this.bBtn, this.noAB, this.lane)),
        this.mixer, this.fx),
      this.warn,
      this.panel = el('div', { className: 'view-panel', id: `${id}-panel` }, this.legend = el('ul', { className: 'legend', hidden: true }), this.staff, this.piano.el, this.guitar.el, this.words.el, this.scope.el));
    this.loopGroup.setAttribute('role', 'group');
    this.settings.setAttribute('role', 'group');
    // Escape folds the settings again, unless something open in them takes it first.
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || this.settings.hidden) return;
      e.preventDefault();
      this.openSettings(false);
    });
    this.panel.setAttribute('role', 'tabpanel');
    for (const type of ['pointerdown', 'focusin']) this.el.addEventListener(type, () => { latest = this; });
    const view = choice('view', 'staff');
    this.setView(VIEWS.includes(view) ? view : 'staff');
    this.setState('idle');
    this.showToggles();
  }

  // Every word on the card that does not come from the ABC.
  label() {
    this.el.lang = language();
    const name = (e, id, values) => e.setAttribute('aria-label', t(id, values));
    const tip = (e, id) => { e.title = t(id); name(e, id); };
    const title = this.tune?.metaText.title;
    this.el.setAttribute('aria-label', typeof title === 'string' && title ? t('score.labelNamed', { title }) : t('score.label'));
    name(this.views, 'score.view');
    for (const b of this.views.children) b.textContent = t(`score.${b.dataset.view}`);
    face(this.startBtn, 'start', t('play.toStart'));
    face(this.settingsBtn, 'settings', t('play.settings'));
    face(this.zenOut, 'close', t('play.leaveZen'));
    name(this.settings, 'play.settings');
    this.loopBtn.textContent = t('play.loop');
    name(this.loopGroup, 'play.loopGroup');
    tip(this.aBtn, 'play.markA');
    tip(this.bBtn, 'play.markB');
    tip(this.noAB, 'play.clearAB');
    this.clickBtn.textContent = t('play.metronome');
    this.countBtn.textContent = t('play.countIn');
    this.followBtn.textContent = t('play.follow');
    this.followBtn.title = t('play.followTip');
    this.zenBtn.textContent = t(this.zen ? 'play.leaveZen' : 'play.zen');
    tip(this.helpBtn, 'play.help');
    name(this.track, 'play.seek');
    name(this.handleA, 'play.loopStart');
    name(this.handleB, 'play.loopEnd');
    this.lane.title = t('play.laneTip');
    this.laneText.textContent = t('play.lane');
    face(this.volumeLabel, 'volume', t('score.volume'));
    this.mixSummary.textContent = t('mix.title');
    this.resetBtn.textContent = t('mix.reset');
    this.fxSummary.textContent = t('fx.title');
    this.beat.textContent = t('score.tempo', { beat: beatSymbol(this.beatLength) });
    name(this.tempoBar, 'play.tempoBar');
    this.tapBtn.textContent = t('play.tap');
    this.tapBtn.title = t('play.tapTip');
    this.tempoBack.textContent = t('play.tempoBack', { bpm: number(this.baseTempo) });
    for (const v of [this.piano, this.guitar, this.words, this.scope]) v.label();
  }

  // The interface language changed.
  relabel() {
    closePanel();
    this.label();
    if (this.drawn && this.info.voices.some((v) => partId(v.name))) this.draw(); // the names beside the staves
    this.showWarnings();
    this.drawVoices();
    this.fxBox.replaceChildren();
    this.showEffects();
    this.setState(this.state);
    this.showTime(true);
    if (this.playable && audioSupported) this.say(this.state === 'playing' ? this.missingNote?.() : '');
    else this.sayUnplayable();
  }

  setView(view) {
    this.el.dataset.view = view;
    for (const b of this.views.children) {
      const on = b.dataset.view === view;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) this.panel.setAttribute('aria-labelledby', b.id);
    }
    this.showTab();
    this.freshen();
    if (this.notes) this.paint();
    if (this.state === 'playing') this.follow(true);
  }
  // On a narrow screen the switch slides in its own row: brings the current view into it, with a bit of its neighbours.
  showTab() {
    const row = this.views, tab = row.querySelector('[aria-selected=true]');
    if (!tab || row.scrollWidth <= row.clientWidth) return;
    const a = tab.getBoundingClientRect(), b = row.getBoundingClientRect(), room = 36;
    if (a.left < b.left + room) row.scrollLeft += a.left - b.left - room; else if (a.right > b.right - room) row.scrollLeft += a.right - b.right + room;
  }

  say(text, kind = 'info', quiet = false) {
    if (!quiet && text !== this.status.textContent) announce(text || '', kind);
    this.status.hidden = !text;
    this.status.textContent = text || '';
    this.status.dataset.kind = kind;
  }

  showToggles() {
    const press = (b, on) => b.setAttribute('aria-pressed', String(on));
    press(this.loopBtn, this.loop.on);
    press(this.aBtn, this.loop.from !== null);
    press(this.bBtn, this.loop.to !== null);
    press(this.clickBtn, this.metronome);
    press(this.countBtn, this.countIn);
    press(this.followBtn, this.following);
    this.noAB.hidden = this.loop.from === null && this.loop.to === null;
  }

  help() {
    if (this.helpBtn.getAttribute('aria-expanded') === 'true') return closePanel();
    const mod = t('key.mod');
    const groups = [
      ['help.player', [[t('key.space'), 'help.space'], ['← →', 'help.seek'], ['↑ ↓', 'help.volume'], ['Esc', 'help.escape']]],
      ['help.document', [[`${mod}+S`, 'help.save'], [`${mod}+Enter`, 'help.preview'], [`${mod}+Z`, 'help.undo'], ['Alt+Page Up / Down', 'help.chapter']]],
      ['help.editor', [[`${mod}+B / I / K`, 'help.format'], ['Tab / Shift+Tab', 'help.indent'], ['Esc', 'help.leave']]],
    ];
    const panel = el('div', { className: 'panel help-panel', tabIndex: 0 }, el('h2', { textContent: t('play.help') }),
      ...groups.flatMap(([title, rows]) => [el('h3', { textContent: t(title) }),
        el('dl', {}, ...rows.flatMap(([key, id]) => [el('dt', {}, el('kbd', { textContent: key })), el('dd', { textContent: t(id) })]))]),
      el('p', { className: 'hint', textContent: t('help.note') }));
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', t('play.help'));
    openPanel(this.helpBtn, panel);
    panel.focus({ preventScroll: true });
  }

  /* ---------- Notation ---------- */

  // Everything that depends on the ABC text.
  render() {
    this.info = readVoices(this.abc);
    this.draw();
    if (this.tempo === undefined) {
      const q = this.tune.metaText.tempo;
      this.baseTempo = this.tempo = q?.bpm ? Math.round(q.bpm) : this.naturalBpm();
      this.beatLength = q?.duration?.[0] ?? this.tune.getBeatLength();
      this.tempoBar.min = Math.max(20, Math.round(this.baseTempo / 4));
      this.tempoBar.max = Math.min(400, this.baseTempo * 2);
      this.showTempo();
    }
    this.label();
    this.drawVoices();
    this.showLoop();
    this.showTime(true);
  }

  // New text for the same score, as it is being written: keeps the view, the volume, the
  // mixer, a tempo the person chose and, if it is playing, the place.
  update(abc) {
    const { tempo, baseTempo } = this;
    this.capture();
    this.abc = this.original = abc;
    this.tempo = undefined;
    this.render();
    if (tempo !== baseTempo && this.baseTempo === baseTempo) {
      this.tempo = tempo;
      this.showTempo();
      this.showTime(true);
    }
    if (!this.playable) { this.stop(); return this.sayUnplayable(); }
    if (this.state !== 'loading') this.say('');
    if (this.pos > this.length) this.stop();
    else if (this.state === 'idle') this.setState('idle'); // clears “Try again”
    this.refresh();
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
    const options = { add_classes: true, responsive: 'resize', foregroundColor: 'currentColor', afterParsing: (tune) => { if (!this.ownNames) showPartNames(tune); placeSignatures(tune); },
      paddingleft: 0, paddingright: 0, paddingtop: 6, paddingbottom: 6 };
    const reflow = width < 640;
    if (reflow) { // re-flow the bars instead of shrinking the notes
      options.staffwidth = Math.max(300, width);
      // Smaller words above the staff: they fit, and the music comes sooner. A score's own fonts stay.
      options.format = this.smallWords(options.staffwidth);
      options.afterParsing = (tune) => {
        if (!this.ownNames) showPartNames(tune);
        placeSignatures(tune);
        ownSignatures(tune);
        // Less empty paper between the player and the first staff, unless the score asks for it.
        tune.formatting = { staffsep: 24, musicspace: 0, composerspace: 2, subtitlespace: 0, titlespace: 0, ...tune.formatting };
      };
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
    fetchAhead();
    this.lit = new Set();
    this.hear();
    this.paint();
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

  // Font sizes at which the words above the staff fit the width, for abcjs, in points.
  smallWords(width) {
    const pen = document.createElement('canvas').getContext('2d');
    const titles = [...this.abc.matchAll(/^T:(.*)$/gm)].map((m) => m[1].trim());
    const fit = (size, texts) => {
      pen.font = '100px "Times New Roman"';
      const widest = Math.max(1, ...texts.map((text) => pen.measureText(text).width)) / 100 * 4 / 3; // per point
      return Math.max(8, Math.min(size, Math.floor(width * 0.97 / widest * 2) / 2));
    };
    const sizes = { titlefont: fit(17, titles.slice(0, 1)), subtitlefont: fit(12, titles.slice(1)), composerfont: 11 };
    return Object.fromEntries(Object.entries(sizes).filter(([name]) => !this.abc.includes(`%%${name}`)).map(([name, size]) => [name, `"Times New Roman" ${size}`]));
  }

  // The notes abcjs would play, each with the instrument its voice calls for and the
  // mixer's transposing. abcjs itself only applies %%MIDI program in some positions (not
  // in the header per voice, nor after an inline [V:]), so the program is set per note here.
  makeSequence() {
    const seq = this.tune.setUpAudio({ defaultQpm: this.naturalBpm() });
    const swing = this.swing = this.makeSwing();
    this.notes = [];
    this.drums = new Map(); // voice -> the drums it uses
    this.hasChords = false;
    const velocityAt = readVelocities(this.abc, this.info);
    for (const track of seq.tracks) {
      // Chord-symbol tracks have no place in the text. A voice track can hold
      // notes of more than one V: when overlays are used, so ask per note.
      let char = track.find((e) => e.startChar !== undefined)?.startChar;
      const written = char !== undefined;
      let current = 0;
      for (const e of track) {
        if (e.cmd === 'program') { current = e.instrument; continue; }
        if (e.cmd !== 'note') continue;
        char = e.startChar ?? char;
        const voice = written ? voiceAt(this.info, char) : CHORDS;
        let instrument = e.instrument ?? current;
        const drum = instrument === DRUMS;
        if (!drum && written) instrument = programAt(this.info, voice, char);
        if (drum) this.drums.set(voice, (this.drums.get(voice) || new Set()).add(e.pitch));
        const volume = (written ? velocityAt(voice, char) : null) ?? e.volume;
        if (!(e.duration > 0) || !(volume > 0)) continue;
        if (!written) this.hasChords = true;
        const from = swing(e.start), to = swing(e.start + e.duration);
        const pitch = drum ? e.pitch : Math.min(127, Math.max(0, e.pitch + this.mixOf(voice).transpose));
        this.notes.push({ from, to, stop: to - Math.min(e.gap || 0, (to - from) * 2 / 3), pitch, instrument, volume, cents: e.cents || 0, char: e.startChar, drum, voice,
          colour: written ? this.colourOf(voice) : CHORDS });
      }
    }
    this.notes.sort((a, b) => a.from - b.from);
    this.length = seq.totalDuration;
    this.flats = (this.tune.getKeySignature().accidentals || []).some((a) => a.acc === 'flat');
    const pitches = this.notes.filter((n) => !n.drum).map((n) => n.pitch); // drums have no key on the piano
    if (pitches.length) this.piano.setRange(Math.min(...pitches), Math.max(...pitches), this.flats);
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
  // The same events say where the bars are, and when each place in the text comes.
  makeStaffSpans() {
    this.spans = [];
    this.bars = [];
    this.when = new Map(); // place in the text -> every time it comes, rests included
    this.folds = [];
    this.stale = true;
    if (!this.notes.length) { this.clicks = []; return; }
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
      // abcjs gives whole milliseconds; the music stands on a grid, triplets included.
      const rough = ev.milliseconds / scale, grid = Math.round(rough * 384) / 384;
      const straight = Math.abs(rough - grid) < 8e-4 ? grid : rough, from = this.swing(straight);
      if (ev.measureStart) this.bars.push({ from: straight });
      let first = Infinity;
      for (const [i, char] of ev.startCharArray.entries()) {
        const times = this.when.get(char) || this.when.set(char, []).get(char);
        if (times.at(-1) !== from) times.push(from);
        first = Math.min(first, times[0]);
        // No elements: an invisible rest that fills an overlay, not a note.
        if (!ev.elements[i].length || !written.has(char) || !drawn.has(char)) continue;
        const hits = (played.get(char) || []).filter((n) => Math.abs(n.from - from) < 0.02);
        const to = hits.length ? Math.max(...hits.map((n) => n.to)) : from + written.get(char);
        this.spans.push({ from, to, ...drawn.get(char), colour: this.colourOf(voiceAt(this.info, char)) });
      }
      if (first < Infinity) this.folds.push({ at: from, first });
    }
    if (!this.bars.length || this.bars[0].from > 1e-3) this.bars.unshift({ from: 0 });
    this.bars.forEach((b, i) => { b.to = this.bars[i + 1]?.from ?? this.length; });
    this.makeClicks();
  }

  // The same place the first time it is played: repeats go back to where they began.
  fold(pos) {
    let low = 0, high = this.folds.length;
    while (low < high) { const mid = (low + high) >> 1; if (this.folds[mid].at <= pos + 1e-6) low = mid + 1; else high = mid; }
    const f = this.folds[low - 1];
    return f ? f.first + pos - f.at : pos;
  }

  // The metronome's beats: dotted ones in 6/8 and the like. A short bar before a full
  // one is an upbeat, counted from its end.
  makeClicks() {
    const { num, den } = this.tune.getMeterFraction();
    this.fullBar = num && den ? num / den : 1;
    this.beatOf = den >= 8 && num > 3 && num % 3 === 0 ? 3 / den : 1 / (den || 4);
    this.clicks = [];
    const short = (b) => b && b.to - b.from < this.fullBar - 1e-3;
    this.bars.forEach((b, i) => {
      const before = this.bars[i - 1];
      const upbeat = short(b) && (!before || (short(before) && Math.abs(before.to - before.from + b.to - b.from - this.fullBar) < 1e-3));
      if (upbeat) {
        const mine = [];
        for (let at = b.to - this.beatOf; at > b.from - 1e-3; at -= this.beatOf) mine.unshift({ at, accent: false });
        this.clicks.push(...mine);
      } else for (let at = b.from; at < b.to - 1e-3; at += this.beatOf) this.clicks.push({ at, accent: at === b.from });
    });
  }
  // One bar of clicks before `pos`, in step with the beats that follow it.
  leadIn(pos) {
    const bar = this.bars.findLast((b) => b.from <= pos + 1e-6) || this.bars[0];
    const upbeat = bar === this.bars[0] && bar.to - bar.from < this.fullBar - 1e-3;
    const one = upbeat ? bar.to : bar.from; // the first beat of a bar
    const out = [];
    const first = Math.ceil((pos - this.fullBar - one) / this.beatOf - 1e-6);
    for (let k = first; one + k * this.beatOf < pos - 1e-6; k++) {
      const at = one + k * this.beatOf, inBar = (at - one) / this.fullBar;
      out.push({ before: pos - at, accent: Math.abs(inBar - Math.round(inBar)) < 1e-3 });
    }
    return out;
  }

  // The views that are only worked out when they are looked at.
  freshen() {
    if (!this.stale || !this.heard) return;
    const view = this.el.dataset.view;
    if (view !== 'guitar' && view !== 'words') return;
    this.stale = false;
    const pitched = this.heard.filter((n) => !n.drum);
    const own = pitched.filter((n) => n.colour !== CHORDS);
    const single = own.length > 0 && own.every((n, i) => !i || n.from >= own[i - 1].to - 0.01);
    this.guitar.set(single ? own : pitched, this.bars, single, this.flats);
    const written = [];
    for (const voice of this.tune.makeVoicesArray()) {
      for (const { elem } of voice) {
        const from = this.when.get(elem.abcelem?.startChar)?.[0];
        for (const c of (from !== undefined && elem.abcelem.chord) || []) {
          if (c.position === 'default' && !written.some((w) => Math.abs(w.from - from) < 1e-3)) written.push({ from, name: c.name.split('\n')[0] });
        }
      }
    }
    this.words.set({ tune: this.tune, when: this.when, written: written.sort((a, b) => a.from - b.from), notes: this.notes.filter((n) => !n.drum), bars: this.bars,
      beat: this.beatOf, flats: this.flats, fold: (pos) => this.fold(pos), length: this.length });
  }

  /* ---------- Mixer ---------- */

  mixOf(voice) { return { ...PLAIN, ...this.mix.get(voice) }; }
  setMix(voice, change) {
    this.mix.set(voice, { ...this.mix.get(voice), ...change });
    if ('transpose' in change) { this.draw(); return this.refresh(); }
    this.hear();
    this.paint();
  }
  audible(voice) {
    const { mute, solo } = this.mixOf(voice);
    return [...this.mix.values()].some((m) => m.solo) ? solo : !mute;
  }
  // Takes the mixer's levels to the player, and to the views that show what sounds.
  hear() {
    const voices = [...this.info.voices.map((v) => v.id), CHORDS];
    this.heard = this.notes.filter((n) => this.audible(n.voice));
    this.falling = this.heard.filter((n) => !n.drum);
    this.stale = true;
    this.freshen();
    this.player?.level(new Map(voices.map((v) => {
      const m = this.mixOf(v);
      return [v, { volume: this.audible(v) ? m.volume * m.volume : 0, pan: m.pan }];
    })));
  }
  resetMix() {
    this.mix.clear();
    if (this.abc !== this.original) {
      this.abc = this.original;
      this.render();
      this.onChange(this.abc);
    } else {
      this.draw();
      this.drawVoices();
    }
    this.refresh();
  }

  drawVoices() {
    const many = this.info.voices.length > 1;
    const focused = this.voicesBox.contains(document.activeElement) && document.activeElement.id;
    const rows = this.info.voices.map((v, i) => ({ voice: v.id, key: `v${i}`, colour: this.colourOf(v.id),
      name: partName(v.name) || (many ? t('score.voice', { id: v.id }) : t('score.instrument')), program: this.drums.has(v.id) ? DRUMS : v.program }));
    if (this.hasChords) rows.push({ voice: CHORDS, key: 'chords', colour: CHORDS, name: t('mix.accompaniment') });
    // The voices one choice of instrument can be for: a bracket of the score, or all of them.
    // Drums stay drums then.
    const pitched = rows.filter((r) => r.program !== undefined && r.program !== DRUMS);
    const several = (label, some) => ({ label, voices: some.map((r) => r.voice), several: true, current: some.every((r) => r.program === some[0].program) ? some[0].program : undefined });
    const groups = voiceGroups(this.abc).map((ids) => pitched.filter((r) => ids.includes(r.voice))).filter((g) => g.length > 1 && g.length < pitched.length);
    this.targets = [...groups.map((g) => several(`${g[0].name} – ${g.at(-1).name}`, g)), ...(pitched.length > 1 ? [several(t('mix.allVoices'), pitched)] : [])];
    const choose = (voices, n) => this.setInstruments(voices, n);
    const single = rows[0]?.program === undefined ? [] : [{ label: rows[0].name, voices: [rows[0].voice], current: rows[0].program }];
    this.allBox.replaceChildren(instrumentButton({ id: `${this.id}-all`, text: t('mix.instruments'), label: t('mix.instruments'), targets: this.targets.length ? this.targets : single, choose }));
    this.voicesBox.replaceChildren(...rows.map((r, i) => this.voiceRow(r, i && rows[0].program !== DRUMS && r.program !== rows[0].program ? rows[0] : null)));
    // Which colour is whose, for the views where the staves are out of sight.
    this.legend.hidden = rows.length < 2;
    this.legend.setAttribute('aria-label', t('mix.legend'));
    this.legend.replaceChildren(...rows.map(({ colour, name }) => {
      const swatch = el('span', { className: 'swatch' });
      swatch.dataset.colour = colour;
      return el('li', {}, swatch, name);
    }));
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  }
  // first: the first voice, when this one could take over its instrument
  voiceRow({ voice, key, colour, name, program }, first) {
    const id = `${this.id}-${key}`, now = this.mixOf(voice);
    const swatch = el('span', { className: 'swatch' });
    swatch.dataset.colour = colour;
    const slider = (part, min, max, value, say, change) => {
      const input = el('input', { type: 'range', id: `${id}-${part}`, min, max, step: 1, value });
      const out = el('output', { textContent: say(value), htmlFor: input.id });
      input.setAttribute('aria-label', `${name}: ${t(`mix.${part}`)}`);
      input.setAttribute('aria-valuetext', say(value));
      input.oninput = () => { const v = Number(input.value); out.textContent = say(v); input.setAttribute('aria-valuetext', say(v)); change(v); };
      input.ondblclick = () => { input.value = part === 'volume' ? 100 : 0; input.oninput(); };
      return el('label', { className: `mix-${part}` }, el('span', { textContent: t(`mix.${part}`) }), input, out);
    };
    const side = (v) => v ? t(v < 0 ? 'mix.left' : 'mix.right', { percent: number(Math.abs(v)) }) : t('mix.centre');
    const toggle = (part) => {
      const b = el('button', { type: 'button', id: `${id}-${part}`, className: `mix-${part}`, textContent: t(`mix.${part}`) });
      b.setAttribute('aria-pressed', String(now[part]));
      b.setAttribute('aria-label', `${t(`mix.${part}`)}: ${name}`);
      b.onclick = () => { const on = !this.mixOf(voice)[part]; b.setAttribute('aria-pressed', String(on)); this.setMix(voice, { [part]: on }); };
      return b;
    };
    const drums = this.drums.get(voice);
    const shift = el('input', { type: 'number', id: `${id}-transpose`, min: -24, max: 24, step: 1, value: now.transpose, disabled: Boolean(drums),
      onchange: () => {
        const v = Math.min(24, Math.max(-24, Math.round(Number(shift.value) || 0)));
        shift.value = v;
        if (v !== this.mixOf(voice).transpose) this.setMix(voice, { transpose: v });
      } });
    shift.setAttribute('aria-label', `${name}: ${t('mix.transposeLong')}`);
    const row = el('div', { className: 'voice' },
      el('div', { className: 'voice-name' }, swatch, el('span', { textContent: name }),
        program === undefined ? '' : el('span', { className: 'anchor' }, instrumentButton({ id, text: instrumentName(program), label: name,
          targets: [{ label: name, voices: [voice], current: program }, ...this.targets], copy: first && { label: t('mix.copyFrom', { name: first.name, instrument: instrumentName(first.program) }), program: first.program },
          choose: (voices, n) => this.setInstruments(voices, n) }))),
      slider('volume', 0, 100, Math.round(now.volume * 100), (v) => `${number(v)}%`, (v) => this.setMix(voice, { volume: v / 100 })),
      slider('pan', -100, 100, Math.round(now.pan * 100), side, (v) => this.setMix(voice, { pan: v / 100 })),
      el('label', { className: 'mix-transpose' }, el('span', { textContent: t('mix.transpose') }), shift),
      el('div', { className: 'mix-switches' }, toggle('mute'), toggle('solo')));
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    if (drums) row.append(el('p', { className: 'hint drum-list', textContent: [...drums].sort((a, b) => a - b).map(drumName).join(', ') }));
    return row;
  }

  // Writes the instrument into the ABC, for one voice or several, as one change.
  setInstruments(voices, program) {
    const before = this.abc;
    for (const voice of voices) {
      const now = readVoices(this.abc).voices.find((v) => v.id === voice), drums = this.drums.has(voice);
      if (!now || (drums ? program === DRUMS : now.explicit && now.program === program)) continue;
      if (drums) this.abc = clearVoiceDrums(this.abc, voice);
      this.abc = program === DRUMS ? setVoiceDrums(this.abc, voice) : setVoiceProgram(this.abc, voice, program);
    }
    if (this.abc === before) return;
    this.render();
    this.onChange(this.abc);
    this.refresh();
  }

  /* ---------- Effects ---------- */

  // The panel is filled when it is first opened, and follows changes made on other cards.
  showEffects(opened = false) {
    if (!this.fx.open) return;
    if (!this.fxBox.firstChild) this.buildEffects();
    if (opened) this.fx.scrollIntoView({ block: 'nearest' });
    const s = effects.settings;
    for (const [key, { input, out, say }] of Object.entries(this.fxInputs)) {
      if (document.activeElement !== input) input.value = s[key];
      out.textContent = say(s[key]);
      input.setAttribute('aria-valuetext', say(s[key]));
    }
    this.fxPress.setAttribute('aria-pressed', String(s.compress));
    this.fxBypass.setAttribute('aria-pressed', String(effects.bypass));
    this.fxPreset.value = effects.preset;
  }
  buildEffects() {
    const { id } = this;
    const percent = (v) => `${number(Math.round(v * 100))}%`, seconds = (v) => t('fx.seconds', { n: number(Math.round(v * 100) / 100) }), level = (v) => t('fx.decibels', { n: signed(v) });
    const says = { reverb: percent, size: seconds, delay: percent, time: seconds, feedback: percent, bass: level, treble: level };
    this.fxInputs = {};
    const sliders = (...keys) => keys.map((key) => {
      const [min, max, step] = RANGES[key];
      const input = el('input', { type: 'range', id: `${id}-fx-${key}`, min, max, step, oninput: () => effects.set(key, Number(input.value)) });
      const out = el('output', { htmlFor: input.id });
      this.fxInputs[key] = { input, out, say: says[key] };
      return el('label', {}, el('span', { textContent: t(`fx.${key}`) }), input, out);
    });
    this.fxPreset = el('select', { id: `${id}-fx-preset`, onchange: () => effects.choose(this.fxPreset.value) },
      ...[...Object.keys(PRESETS), 'mine'].map((p) => new Option(t(`fx.preset.${p}`), p)));
    this.fxPress = el('button', { type: 'button', textContent: t('fx.compress'), title: t('fx.compressTip'), onclick: () => effects.set('compress', !effects.settings.compress) });
    this.fxBypass = el('button', { type: 'button', textContent: t('fx.bypass'), title: t('fx.bypassTip'), onclick: () => effects.setBypass(!effects.bypass) });
    const part = (title, ...kids) => { const f = el('fieldset', {}, el('legend', { textContent: t(title) }), ...kids); return f; };
    this.fxBox.replaceChildren(
      el('div', { className: 'group' }, el('label', { htmlFor: `${id}-fx-preset`, textContent: t('fx.preset') }), this.fxPreset, this.fxBypass),
      part('fx.reverbTitle', ...sliders('reverb', 'size')), part('fx.delayTitle', ...sliders('delay', 'time', 'feedback')),
      part('fx.toneTitle', ...sliders('bass', 'treble'), this.fxPress));
  }

  /* ---------- Playback ---------- */

  showTempo() {
    this.bpm.value = this.tempoBar.value = this.tempo;
    this.tempoBar.setAttribute('aria-valuetext', String(this.tempo));
    this.tempoBack.hidden = this.tempo === this.baseTempo;
  }
  setTempo(bpm) {
    if (!Number.isFinite(bpm) || bpm <= 0) bpm = this.baseTempo;
    bpm = Math.min(400, Math.max(20, Math.round(bpm)));
    if (bpm === this.tempo) return this.showTempo();
    if (this.tempoBack.contains(document.activeElement)) this.bpm.focus();
    this.capture();
    this.tempo = bpm;
    this.showTempo();
    this.showTime(true);
    clearTimeout(this.tempoTimer); // a slider on the move sends many
    this.tempoTimer = setTimeout(() => this.replay(), 90);
  }
  // Each tap is one beat; the tempo is the average of the last few.
  tap() {
    const now = performance.now();
    if (now - (this.taps.at(-1) || 0) > 2500) this.taps = [];
    this.taps.push(now);
    this.taps = this.taps.slice(-6);
    if (this.taps.length > 1) this.setTempo(60000 * (this.taps.length - 1) / (now - this.taps[0]));
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    this.volumeBar.value = Math.round(this.volume * 100);
    this.sendVolume();
  }
  sendVolume() {
    if (this.player && ['playing', 'loading'].includes(this.state)) this.player.master.volume.gain.setTargetAtTime(this.volume * this.volume, this.ctx.currentTime, 0.015);
  }
  setMetronome(on) { this.metronome = on; this.player?.setMetronome(on); this.showToggles(); }
  setFollow(on) { this.following = on; this.showToggles(); if (on) this.follow(true); }

  toggle() {
    if (this.state === 'playing') return this.pause();
    if (this.state === 'loading') return;
    this.play();
  }

  async play() {
    const run = ++this.run;
    latest = this;
    for (const c of cards) if (c !== this && (c.state === 'playing' || c.state === 'loading')) c.pause();
    this.say('');
    this.setState('loading');
    try {
      this.ctx = await wakeAudio(); // the call itself happens inside the tap
      if (run !== this.run) return;
      if (!await this.prepare(run)) return;
      if (this.pos >= this.length - 1e-6) this.pos = 0;
      const { from, to } = this.loopRange() || {};
      if (to !== undefined && (this.pos < from - 1e-6 || this.pos >= to - 1e-6)) this.pos = from;
      await this.start(this.countIn);
    } catch (e) {
      if (run !== this.run) return;
      if (e instanceof Blocked) return this.blocked(e);
      this.setState(this.pos > 0 ? 'paused' : 'idle');
      this.say(e.message || t('score.failed'), 'error');
      face(this.playBtn, 'play', t('score.again'));
    }
  }

  // Gets the sounds the notes need and hands both to the player. False when overtaken.
  async prepare(run) {
    const { pitchToNoteName } = ABCJS.synth;
    const notes = this.notes.map((n) => ({ from: n.from, to: n.stop, volume: n.volume, cents: n.cents, voice: n.voice, sound: soundOf(n) }));
    const missing = await loadSounds(new Set(notes.map((n) => n.sound)), (done, all) => {
      if (run === this.run) this.say(done < all ? t('score.sounds', { done: number(done), all: number(all) }) : t('score.preparing'), 'info', true);
    });
    if (run !== this.run) return false;
    this.missingNote = () => missing.size ? t('score.silent', { notes: [...missing].map((m) => {
      const [instrument, note] = m.split('/');
      return instrument === 'percussion' ? drumName(Number(Object.keys(pitchToNoteName).find((p) => pitchToNoteName[p] === note))) : note;
    }).join(', ') }) : '';
    if (this.player && this.player.ctx !== this.ctx) { this.player.destroy(); this.player = null; } // see wakeAudio()
    this.player ||= new Player(this.ctx, () => this.stop());
    this.player.set({ notes, clicks: this.clicks, length: this.length, whole: this.whole() });
    return true;
  }

  // The notes changed. What plays goes on from the same place once their sounds are here.
  async refresh() {
    if (this.state === 'loading') return this.play();
    if (this.state !== 'playing') return;
    const run = ++this.run;
    try {
      if (!await this.prepare(run)) return;
      this.capture();
      await this.start();
    } catch (e) {
      if (run !== this.run) return;
      this.pause();
      this.say(e.message || t('score.failed'), 'error');
    }
  }
  // The same notes, from this.pos: after a jump, or with another tempo or loop.
  replay() {
    if (this.state !== 'playing') return;
    this.player.set({ whole: this.whole() });
    this.start();
  }

  // The only way into `playing`, for the music, the count-in and the metronome alike.
  // First it makes sure that the audio clock runs: a stopped one would leave a Pause button
  // over a time that stands still. While the music plays this takes no time at all.
  async start(countIn = false) {
    if (this.state === 'playing' && audioRuns()) return this.sound(countIn);
    const run = this.state === 'playing' ? ++this.run : this.run;
    if (this.state === 'playing') { this.silence(); this.setState('loading'); }
    const runs = await confirmAudio();
    if (run !== this.run) return;
    if (runs) this.sound(countIn); else this.blocked();
  }
  // No sound, so no playing: back to Play, at the same place, and say what to do.
  blocked(why = new Blocked()) {
    this.run++;
    this.silence();
    this.setState(this.pos > 0 ? 'paused' : 'idle');
    this.paint();
    this.showTime(true);
    this.say(why.message, 'error');
  }

  sound(countIn = false) {
    const { player } = this;
    this.hear();
    player.setMetronome(this.metronome);
    player.play(this.pos, { loop: this.loopRange(), ...(countIn && { lead: this.fullBar, leadClicks: this.leadIn(this.pos) }) });
    this.say(this.missingNote());
    const starting = this.state !== 'playing';
    this.setState('playing');
    this.sendVolume();
    if (starting) { this.reveal(); this.follow(true); }
    const turn = this.ticking = {};
    let clock = -1, moved = performance.now();
    const tick = () => {
      if (turn !== this.ticking || !player.on) return;
      // A call, or the phone itself, can stop the audio clock in the middle.
      const now = performance.now();
      if (player.ctx.currentTime !== clock) { clock = player.ctx.currentTime; moved = now; }
      else if (now - moved > 700) { this.capture(); return this.restart(); }
      this.capture();
      this.paint();
      this.showTime();
      requestAnimationFrame(tick);
    };
    tick();
  }

  // The clock has stopped: go on from here if it can be started again, else say so.
  restart() {
    this.silence();
    this.setState('loading');
    return this.start();
  }

  // Asks the player where the music is.
  capture() {
    if (this.state !== 'playing' || !this.player?.on) return;
    const { pos, count } = this.player.position();
    this.pos = pos;
    if (count !== this.counted) {
      this.counted = count;
      this.count.hidden = !count;
      this.count.textContent = count || '';
    }
  }

  silence() {
    this.ticking = null;
    this.player?.stop();
    this.counted = 0;
    this.count.hidden = true;
  }

  pause() {
    this.capture();
    this.run++;
    this.silence();
    this.say('');
    this.setState(this.pos > 0 ? 'paused' : 'idle');
    this.paint();
  }

  stop() {
    this.run++;
    this.silence();
    this.pos = 0;
    this.line = undefined;
    if (this.playable) this.say('');
    this.setState('idle');
    this.paint();
    this.showTime(true);
  }

  // pos in whole notes. Plays on from there if it was playing.
  seek(pos) {
    this.pos = Math.min(Math.max(0, pos), this.length);
    this.line = undefined;
    if (this.state === 'playing') this.start();
    else if (this.state !== 'loading') this.setState(this.pos > 0 ? 'paused' : 'idle');
    this.paint();
    this.showTime(true);
    this.follow(true);
  }
  // Plays on from the start if it was playing.
  toStart() { this.seek(0); }
  // A bar back or forward. Going back from well inside a bar returns to its start.
  step(by) {
    this.capture();
    const at = this.bars.findLastIndex((b) => b.from <= this.pos + 1e-3);
    const inside = this.pos - (this.bars[at]?.from ?? 0) > 0.3 / this.whole();
    const to = by > 0 ? this.bars[at + 1]?.from : this.bars[Math.max(0, inside ? at : at - 1)]?.from;
    this.seek(to ?? this.length - 1e-3);
  }

  setState(state) {
    this.state = state;
    this.el.dataset.state = state;
    face(this.playBtn, { loading: 'loading', playing: 'pause' }[state] || 'play', t({ idle: 'score.play', loading: 'score.loading', playing: 'score.pause', paused: 'score.play' }[state]));
    this.playBtn.setAttribute('aria-busy', String(state === 'loading'));
    // At the start there is nowhere to go back to. The button goes dim and hands the focus on.
    const still = state === 'idle';
    if (still && document.activeElement === this.startBtn) this.playBtn.focus({ preventScroll: true });
    this.startBtn.disabled = still;
  }

  /* ---------- Seek bar and loop ---------- */

  // Above, a lane to drag a loop in, with a handle at either end; below, the bar to
  // jump in. Loops go from bar line to bar line.
  buildSeek() {
    const slider = (className) => {
      const e = el('div', { className, tabIndex: 0 });
      e.setAttribute('role', 'slider');
      e.setAttribute('aria-valuemin', '0');
      return e;
    };
    this.track = slider('track');
    this.track.append(this.loopMark = el('div', { className: 'loop-mark', hidden: true }), this.fill = el('div', { className: 'fill' }), this.knob = el('div', { className: 'knob' }));
    this.handleA = slider('handle');
    this.handleB = slider('handle');
    this.handleA.textContent = 'A';
    this.handleB.textContent = 'B';
    this.range = el('div', { className: 'range', hidden: true });
    this.lane = el('div', { className: 'lane' }, this.laneText = el('span', { className: 'lane-text' }), this.range, this.handleA, this.handleB);
    this.laneText.setAttribute('aria-hidden', 'true');
    this.seekBox = el('div', { className: 'seek' }, this.track);

    const at = (e, on = this.track) => {
      const box = on.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * this.length;
    };
    // move(e) while the pointer is down, done(e) at the end, or null when it was taken away
    const drag = (target, begin) => target.addEventListener('pointerdown', (e) => {
      if (e.button || !this.playable) return;
      const { move, done } = begin(e);
      target.setPointerCapture(e.pointerId);
      const end = (last) => {
        target.removeEventListener('pointermove', move);
        for (const type of ['pointerup', 'pointercancel']) target.removeEventListener(type, end);
        done(last.type === 'pointerup' ? last : null);
      };
      target.addEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel']) target.addEventListener(type, end);
      move(e);
    });
    drag(this.track, () => ({
      move: (e) => { this.scrub = at(e); this.showTime(true); },
      done: (e) => { const to = this.scrub; this.scrub = null; if (e) this.seek(to); else this.showTime(true); },
    }));
    drag(this.lane, (e) => {
      const before = this.loop, grabbed = e.target === this.handleA ? 'from' : e.target === this.handleB ? 'to' : null;
      const now = this.loopRange(true);
      const fixed = grabbed === 'from' ? now.to - 1e-3 : grabbed === 'to' ? now.from : at(e, this.lane);
      return {
        move: (m) => {
          const [low, high] = [fixed, at(m, this.lane)].sort((a, b) => a - b);
          this.loop = { on: true, from: this.barAt(low).from, to: this.barAt(high).to };
          this.showLoop();
        },
        done: (m) => { const chosen = this.loop; this.loop = before; this.setLoop(m ? chosen : before); },
      };
    });
    for (const [handle, side] of [[this.handleA, 'from'], [this.handleB, 'to']]) {
      handle.addEventListener('keydown', (e) => {
        const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.noAB.click(); return; }
        if (!by) return;
        e.preventDefault();
        const r = this.loopRange(true), marks = [...new Set([...this.bars.map((b) => b.from), this.length])];
        const i = marks.findIndex((m) => Math.abs(m - r[side]) < 1e-3);
        const to = marks[Math.min(marks.length - 1, Math.max(0, i + by))];
        if (side === 'from' ? to < r.to - 1e-3 : to > r.from + 1e-3) this.setLoop({ ...r, on: true, [side]: to });
      });
    }
    this.track.addEventListener('keydown', (e) => {
      const go = { ArrowLeft: () => this.step(-1), ArrowRight: () => this.step(1), Home: () => this.seek(0), End: () => this.seek(this.bars.at(-1).from) }[e.key];
      if (!go) return;
      e.preventDefault();
      go();
    });
  }
  barAt(pos) { return this.bars.findLast((b) => b.from <= pos + 1e-6) || this.bars[0]; }

  // What repeats, as { from, to }, or null. `always` ignores whether the loop is on.
  loopRange(always = false) {
    if (!always && !this.loop.on) return null;
    const from = Math.min(this.loop.from ?? 0, this.length), to = Math.min(this.loop.to ?? this.length, this.length);
    return to - from > 1e-3 ? { from, to } : { from: 0, to: this.length };
  }
  setLoop(loop) {
    this.loop = { on: loop.on, from: loop.from ?? null, to: loop.to ?? null };
    this.showToggles();
    this.showLoop();
    if (this.state !== 'playing') return;
    this.capture();
    const r = this.loopRange();
    if (r && (this.pos < r.from - 1e-6 || this.pos >= r.to - 1e-6)) this.pos = r.from;
    this.sound();
  }
  // The A and B buttons: this bar is the first, or the last, of the loop.
  markLoop(side) {
    this.capture();
    const bar = this.barAt(this.pos), loop = { ...this.loop, on: true, [side]: bar[side] };
    const from = loop.from ?? 0, to = loop.to ?? this.length;
    if (from >= to - 1e-3) loop[side === 'from' ? 'to' : 'from'] = null;
    this.setLoop(loop);
  }
  showLoop() {
    const shown = this.loop.from !== null || this.loop.to !== null, r = this.loopRange(true);
    const share = (pos) => `${pos / (this.length || 1) * 100}%`;
    this.range.hidden = !shown;
    this.laneText.hidden = shown;
    // The seek bar shows the loop too, since the settings may be folded.
    this.loopMark.hidden = !shown || !this.loop.on;
    for (const e of [this.range, this.loopMark]) {
      e.style.left = share(r.from);
      e.style.width = share(r.to - r.from);
    }
    for (const [handle, pos] of [[this.handleA, r.from], [this.handleB, r.to]]) {
      handle.hidden = !shown;
      handle.style.left = share(pos);
      handle.setAttribute('aria-valuemax', Math.round(this.length * this.whole()));
      handle.setAttribute('aria-valuenow', Math.round(pos * this.whole()));
      handle.setAttribute('aria-valuetext', this.sayPlace(pos));
    }
  }
  sayPlace(pos) {
    const bar = Math.max(0, this.bars.findLastIndex((b) => b.from <= pos + 1e-3)) + 1;
    return t('play.place', { time: mmss(pos * this.whole()), total: mmss(this.length * this.whole()), bar: number(Math.min(bar, this.bars.length || 1)) });
  }

  showTime(all = false) {
    const pos = this.scrub ?? this.pos, whole = this.whole(), total = this.length * whole;
    const share = this.length ? Math.min(1, pos / this.length) : 0;
    const text = `${mmss(Math.min(pos * whole, total))} / ${mmss(total)}`, same = this.time.textContent === text && !all;
    if (!same || !calm.matches) this.fill.style.width = this.knob.style.left = `${share * 100}%`;
    if (same) return;
    this.time.textContent = text;
    this.track.setAttribute('aria-valuemax', Math.round(total));
    this.track.setAttribute('aria-valuenow', Math.round(pos * whole));
    this.track.setAttribute('aria-valuetext', this.sayPlace(pos));
  }

  /* ---------- Showing the music ---------- */

  // Colours something on the staff, or takes that back. The colour goes on the shapes
  // themselves, since each has a fill of its own, and a patch of the same colour goes behind
  // them, so that a thin note can be found on a phone in the sun.
  light(e, colour) {
    const shapes = e.matches('path, polygon, polyline, rect, circle, ellipse, text') ? [e] : e.querySelectorAll('path, polygon, polyline, rect, circle, ellipse, text');
    if (colour === null) {
      delete e.dataset.on;
      for (const s of shapes) for (const p of ['fill', 'stroke', 'stroke-width']) s.style.removeProperty(p);
      e.glow?.remove();
      return;
    }
    const paint = `var(--${colour === CHORDS ? CHORDS : `c${colour}`})`;
    e.dataset.on = colour;
    for (const s of shapes) {
      s.style.setProperty('fill', paint, 'important');
      if (s.localName === 'text') continue;
      s.style.setProperty('stroke', paint, 'important');
      s.style.setProperty('stroke-width', '1.2', 'important');
    }
    if (!e.glow) {
      const box = e.getBBox(), by = 5;
      if (!box.width && !box.height) return;
      e.glow = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      for (const [k, v] of Object.entries({ class: 'glow', x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by, rx: 5 })) e.glow.setAttribute(k, v);
      e.glow.style.fill = paint;
    }
    e.before(e.glow);
  }

  // Light what sounds at this.pos, on the staff and in the view that is open.
  paint() {
    if (!this.heard) return;
    const t = this.pos, running = this.state === 'playing' || this.pos > 0;
    const active = running && !(this.state === 'playing' && this.counted);
    const gap = 0.025 / this.whole(); // let go just early, so repeated notes re-strike
    const on = (n) => active && t >= n.from && t < n.to - Math.min(gap, (n.to - n.from) / 4);

    const lit = new Set();
    let line = null;
    for (const s of this.spans) {
      if (!on(s)) continue;
      line = s.line;
      for (const e of s.els) { lit.add(e); if (!this.lit.has(e)) this.light(e, s.colour); }
    }
    for (const e of this.lit) if (!lit.has(e)) this.light(e, null);
    this.lit = lit;

    const view = this.el.dataset.view;
    if (view !== 'staff' && view !== 'wave' && view !== 'words') {
      const now = this.heard.filter(on), drums = [...new Set(now.filter((n) => n.drum).map((n) => drumName(n.pitch)))];
      if (view === 'guitar') this.guitar.show(now.filter((n) => !n.drum), drums);
      else {
        const keys = new Map();
        for (const n of now) if (!n.drum && (n.colour !== CHORDS || !keys.has(n.pitch))) keys.set(n.pitch, n.colour);
        this.piano.show(keys, drums);
      }
    }
    if (view === 'words') {
      const at = this.words.show(t, this.fold(t), active);
      const row = at?.closest('.words-line, .chart-bar');
      if (row && row !== this.row && this.state === 'playing') this.follow();
      this.row = row;
    }
    this.drawView();
    if (this.state === 'playing' && line !== null && line !== this.line) { this.line = line; this.follow(); }
  }

  // For people who asked for less motion, the sliding views turn a page for each bar
  // instead, the seek bar moves once a second, and the waveform is a picture a second.
  still() { return calm.matches && this.pos < this.length ? this.barAt(this.pos)?.from ?? 0 : this.pos; }

  // The views that are drawn afresh on every frame.
  drawView() {
    const second = 1 / this.whole();
    switch (this.notes && this.el.dataset.view) {
      case 'fall': return drawFalling(this.piano, this.falling, this.still(), 3 * second); // three seconds, whatever the tempo
      case 'guitar': return this.guitar.slide(this.still(), second, this.pos);
      case 'wave':
        if (calm.matches && this.state === 'playing' && performance.now() - (this.drawnAt || 0) < 1000) return undefined;
        this.drawnAt = performance.now();
        return this.scope.draw(this.state === 'playing' ? this.player?.master.meter : null);
    }
  }

  // The views that do not scroll with the music: just make sure they are on screen.
  openSettings(open) {
    closePanel();
    if (!open && this.settings.contains(document.activeElement)) this.settingsBtn.focus({ preventScroll: true });
    this.settings.hidden = !open;
    this.settings.scrollTop = 0;
    this.settingsBtn.setAttribute('aria-expanded', String(open));
  }

  reveal() {
    const shown = { keys: this.piano.el, fall: this.piano.el, guitar: this.guitar.el, wave: this.scope.el }[this.el.dataset.view];
    if (!shown || !this.following) return;
    const view = this.viewport();
    const over = Math.min(shown.getBoundingClientRect().bottom + 8 - view.bottom, this.transport.getBoundingClientRect().top - view.top);
    if (over > 0) view.scrollBy(over);
  }

  // On a new line of music, or of words, bring the whole of it into the space between
  // the pinned controls and the pinned keys.
  follow(now = false) {
    if (!this.following || (now && this.state !== 'playing')) return;
    const view = this.el.dataset.view;
    const at = view === 'words' ? this.row : ['staff', 'both'].includes(view) ? this.lit.values().next().value : null;
    if (!at) return;
    const box = (at.closest('.abcjs-staff-wrapper') || at).getBoundingClientRect();
    const port = this.viewport();
    const top = port.top + this.transport.offsetHeight + this.settings.offsetHeight + 8;
    const bottom = port.bottom - (view === 'both' ? this.piano.el.offsetHeight : 0) - 8;
    if (box.top >= top && box.bottom <= bottom) return;
    const spare = Math.max(0, bottom - top - box.height);
    port.scrollBy(box.top - top - Math.min(spare, 24));
  }

  // What the score scrolls in: itself when it fills the screen, the preview pane beside
  // the editor, or the page.
  viewport() {
    const behavior = calm.matches ? 'auto' : 'smooth';
    const pane = this.zen ? this.el : this.el.closest('#preview');
    if (pane && getComputedStyle(pane).overflowY === 'auto') {
      const { top, bottom } = pane.getBoundingClientRect();
      return { top, bottom, scrollBy: (y) => pane.scrollBy({ top: y, behavior }) };
    }
    const bar = document.querySelector('.bar'), pinned = bar && getComputedStyle(bar).position === 'sticky';
    return { top: pinned ? bar.offsetHeight : 0, bottom: innerHeight, scrollBy: (y) => scrollBy({ top: y, behavior }) };
  }

  /* ---------- Only the score ---------- */

  // The card covers the page, and everything else on it is out of reach until it is left.
  setZen(on) {
    if (Boolean(this.zen) === on) return;
    closePanel();
    this.zen = on;
    this.el.classList.toggle('zen', on);
    document.body.toggleAttribute('data-zen', on);
    if (on) {
      this.outside = [];
      for (let e = this.el; e !== document.body; e = e.parentElement) {
        for (const other of e.parentElement.children) if (other !== e && !other.inert && other.tagName !== 'SCRIPT') { other.inert = true; this.outside.push(other); }
      }
      // iPhones have no full screen for this; covering the page does there.
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      for (const e of this.outside) e.inert = false;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    this.zenBtn.textContent = t(on ? 'play.leaveZen' : 'play.zen');
    this.zenOut.hidden = !on;
    this.openSettings(false);
    if (on) { this.el.scrollTop = 0; this.zenOut.focus(); } else if (this.el.isConnected) { this.settingsBtn.focus({ preventScroll: true }); this.el.scrollIntoView({ block: 'nearest' }); }
  }
}

/* ---------- Keyboard ---------- */

document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) return;
  for (const c of cards) c.setZen(false); // Escape leaves the full screen without telling the page
});

// The card the keys are for: the one the focus is in, one that plays, the one used last, or the first in sight.
function cardForKeys(target) {
  const all = [...cards].filter((c) => c.playable && c.el.offsetParent !== null || c.zen);
  const own = all.find((c) => c.zen) || all.find((c) => c.el.contains(target));
  if (own) return { card: own, chosen: true };
  const used = all.find((c) => c.state === 'playing') || all.find((c) => c === latest);
  if (used) return { card: used, chosen: true };
  return { card: all.find((c) => { const b = c.el.getBoundingClientRect(); return b.bottom > 60 && b.top < innerHeight; }), chosen: false };
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return;
  const { target } = e;
  if (e.key === 'Escape') {
    const zen = [...cards].find((c) => c.zen);
    if (zen) { e.preventDefault(); zen.setZen(false); }
    return;
  }
  // Fields, lists and links keep their own keys, and so does the rest of the page.
  if (target.closest?.('input, textarea, select, [contenteditable], [role=slider], [role=tab], .panel')) return;
  const inCard = target.closest?.('.score');
  if (!inCard && target !== document.body && target.id !== 'doc' && target.id !== 'preview') return;
  const { card, chosen } = cardForKeys(target);
  if (!card) return;
  const act = {
    ' ': target.closest?.('button, summary, a') ? null : () => card.toggle(),
    ArrowLeft: () => card.step(-1),
    ArrowRight: () => card.step(1),
    // Up and down scroll the page until a score has been used.
    ArrowUp: chosen ? () => card.setVolume(card.volume + 0.05) : null,
    ArrowDown: chosen ? () => card.setVolume(card.volume - 0.05) : null,
  }[e.key];
  if (!act) return;
  e.preventDefault();
  act();
});

function beatSymbol(d) {
  const near = (x) => Math.abs(d - x) < 1e-6;
  if (near(1 / 4)) return '♩';
  if (near(1 / 8)) return '♪';
  if (near(3 / 8)) return '♩.';
  for (const den of [2, 4, 8, 16, 32]) if (near(Math.round(d * den) / den)) return `${Math.round(d * den)}/${den}`;
  return t('score.beat');
}
