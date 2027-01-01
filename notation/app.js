import { findAbcFences, replaceFence, splitTunes } from './abc.js';
import { ScoreCard } from './score.js';
import { providers, providerById, finishSignIn, redirectUri, NeedsSignIn, Conflict } from './providers.js';
import { recents, remember, forget, getFile, putFile, keyForHandle, claimDraft, keepDraft, dropDraft, choice, keepChoice } from './store.js';
import { setUpEditor, setText, counts, isShortcut } from './editor.js';
import { openLink, parseLink } from './remote.js';
import { samples, categories } from './samples.js';
import { date, language, languages, number, onLanguage, setLanguage, t, translate } from './i18n.js';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(['homeBtn', 'docName', 'openBtn', 'saveBtn', 'saveAsBtn', 'settingsBtn', 'language', 'workbar', 'modes', 'tools',
  'syncRow', 'sync', 'notice', 'noticeAct', 'noticeClose', 'home', 'recent', 'work', 'editor', 'preview', 'doc', 'status', 'counts', 'drop', 'picker',
  'files', 'filesTitle', 'nameRow', 'saveName', 'places', 'filesStatus', 'fileList', 'urlForm', 'url', 'urlGo', 'urlStatus', 'urlRecent', 'urlList',
  'samples', 'samplesStatus', 'sampleTabs', 'samplePanel', 'sampleList', 'settings', 'redirect', 'copyBtn', 'providers'].map((id) => [id, $(id)]));
const DRAFT = 'notation.draft'; // in sessionStorage, only while signing in

// { name, text, eol, dirty, source: { type, id, rev, key } }
// type: file (with a handle) | copy (kept in this browser) | google | dropbox | url | sample | new
let doc = null;
let leaving = false;

const placeName = ({ type, id }) => {
  if (type === 'url') { try { return new URL(id).host; } catch { return id; } }
  return providerById(type)?.name || t(`place.${type}`);
};

function make(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

/* ---------- Messages ---------- */

let noticeTimer;
function notice(text, { kind = 'info', action, run } = {}) {
  clearTimeout(noticeTimer);
  ui.notice.hidden = !text;
  ui.notice.dataset.kind = kind;
  ui.notice.firstElementChild.textContent = text || '';
  ui.noticeAct.hidden = !action;
  ui.noticeAct.textContent = action || '';
  ui.noticeAct.onclick = run || null;
  if (text && kind === 'info' && !action) noticeTimer = setTimeout(() => notice(''), 5000);
}
ui.noticeClose.onclick = () => notice('');

function report(e) {
  if (e?.name === 'AbortError') return; // the person closed a picker
  if (e instanceof NeedsSignIn) {
    closeDialogs(); // a modal would cover the message
    notice(e.message, { kind: 'error', action: t('app.signInAgain'), run: () => connect(e.provider) });
    return;
  }
  notice(e?.message || t('app.wrong'), { kind: 'error' });
}
const guard = (fn) => (...args) => Promise.resolve().then(() => fn(...args)).catch(report);
function closeDialogs() { for (const d of [ui.files, ui.samples, ui.settings]) if (d.open) d.close(); }

/* ---------- Markdown ---------- */

const { Marked } = window.marked;
const nonce = crypto.randomUUID(); // so that HTML in a document cannot pose as one of our slots
let fenceTexts = [];
let slugs = new Set();
const markdown = new Marked({
  gfm: true,
  renderer: {
    code({ text, lang }) {
      if (/^abc(\s|$)/i.test(lang || '')) return `<div data-abc="${nonce}-${fenceTexts.push(text) - 1}"></div>`;
      return false;
    },
    heading({ tokens, depth }) {
      const html = this.parser.parseInline(tokens);
      const base = html.replace(/<[^>]*>|&[^;]+;/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
      let slug = base;
      for (let i = 1; slugs.has(slug); i++) slug = `${base}-${i}`;
      slugs.add(slug);
      return `<h${depth} id="${slug}">${html}</h${depth}>\n`;
    },
  },
});

// The rendered document. Every ABC fence has a slot, { el, fence, drawn, want, cards, timer },
// that outlives a re-render: its cards are redrawn only when the fence's own text changes.
let slots = [];
const keys = new WeakMap(); // a top-level node of the document -> what it was made from

function parse(text) {
  fenceTexts = [];
  slugs = new Set();
  const fragment = window.DOMPurify.sanitize(markdown.parse(text), {
    RETURN_DOM_FRAGMENT: true, SANITIZE_NAMED_PROPS: true,
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'dialog'], FORBID_ATTR: ['style'],
  });
  for (const a of fragment.querySelectorAll('a[href]')) {
    if (!a.getAttribute('href').startsWith('#')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  }
  for (const table of fragment.querySelectorAll('table')) {
    const box = make('div', { className: 'table' });
    table.replaceWith(box);
    box.append(table);
  }
  return fragment;
}

// Each rendered fence with its number and text in the source. The two readers can
// differ on odd input (a fence inside an HTML comment), so they are matched by text.
function locateFences() {
  const found = findAbcFences(doc.text);
  const plain = (s) => s.replace(/\s+/g, ' ').trim();
  let from = 0;
  return fenceTexts.map((text) => {
    const at = found.findIndex((f, i) => i >= from && plain(f.content) === plain(text));
    if (at < 0) return { fence: -1, text };
    from = at + 1;
    return { fence: at, text: found[at].content };
  });
}

// Changed scores are drawn at once when a document opens, and a little later while typing.
function render({ now = false } = {}) {
  clearTimeout(renderTimer);
  renderTimer = null;
  const fragment = parse(doc.text);
  const wanted = locateFences();

  // Same text first, then whatever is left, in order: that is a fence being edited.
  const spare = new Set(slots);
  const next = wanted.map(({ text }) => {
    const same = [...spare].find((s) => s.want === text);
    spare.delete(same);
    return same;
  });
  next.forEach((slot, i) => {
    if (slot) return;
    const [left] = spare;
    spare.delete(left);
    next[i] = left || { el: make('div'), drawn: null, want: null, cards: [] };
  });
  for (const s of spare) dropSlot(s);
  slots = next;

  const places = [...fragment.querySelectorAll('div[data-abc]')].filter((e) => e.dataset.abc.startsWith(`${nonce}-`));
  const tops = new Map();
  for (const place of places) {
    const { el } = slots[Number(place.dataset.abc.slice(nonce.length + 1))];
    if (place.parentNode === fragment) tops.set(place, el);
    else {
      let top = place;
      while (top.parentNode !== fragment) top = top.parentNode;
      tops.set(top, null); // holds a score further in: always put in afresh
      place.replaceWith(el);
    }
  }
  const fresh = [...fragment.childNodes].map((node) => {
    const el = tops.get(node);
    if (el) { keys.set(el, el); return el; }
    keys.set(node, tops.has(node) ? {} : node.outerHTML ?? `text ${node.nodeValue}`);
    return node;
  });
  replaceChanged(ui.doc, fresh);

  slots.forEach((slot, i) => {
    slot.fence = wanted[i].fence;
    const { text } = wanted[i];
    if (text === slot.drawn) { clearTimeout(slot.timer); slot.want = text; return; }
    if (text === slot.want && !now) return; // already on its way
    clearTimeout(slot.timer);
    slot.want = text;
    if (now) drawSlot(slot); else slot.timer = setTimeout(() => drawSlot(slot), SCORE_WAIT - PREVIEW_WAIT);
  });
}

// Keeps the nodes at both ends that did not change, so that pictures do not
// load again and scores stay where they are.
function replaceChanged(parent, fresh) {
  const old = [...parent.childNodes];
  const same = (a, b) => a === b || keys.get(a) === keys.get(b);
  let from = 0, end = 0;
  const most = Math.min(old.length, fresh.length);
  while (from < most && same(old[from], fresh[from])) from++;
  while (end < most - from && same(old[old.length - 1 - end], fresh[fresh.length - 1 - end])) end++;
  const anchor = end ? old[old.length - end] : null;
  const middle = fresh.slice(from, fresh.length - end);
  for (const node of old.slice(from, old.length - end)) if (!middle.includes(node)) node.remove();
  for (const node of middle) parent.insertBefore(node, anchor);
}

function dropSlot(slot) {
  clearTimeout(slot.timer);
  for (const c of slot.cards) c?.destroy();
  slot.cards = [];
  slot.el.remove();
}
function clearDocument() {
  clearTimeout(renderTimer);
  renderTimer = null;
  for (const s of slots) dropSlot(s);
  slots = [];
  ui.doc.replaceChildren();
}

function drawSlot(slot) {
  if (!doc || mode === 'edit') return; // drawn when the preview comes back
  const text = slot.drawn = slot.want;
  const before = slot.tunes || [];
  const tunes = slot.tunes = splitTunes(text);
  const keep = slot.cards.length === tunes.length;
  if (!keep) {
    for (const c of slot.cards) c?.destroy();
    slot.cards = tunes.map(() => null);
    slot.el.replaceChildren(...tunes.map(() => make('div')));
  }
  tunes.forEach((abc, i) => {
    if (keep && abc === before[i]) return;
    const shown = slot.el.children[i];
    try {
      if (slot.cards[i]) return slot.cards[i].update(abc);
      const card = new ScoreCard(abc, { onChange: (abcNow) => scoreChanged(slot, i, abcNow) });
      slot.cards[i] = card;
      shown.replaceWith(card.el);
      card.draw(); // now that it has a width
    } catch (e) {
      console.warn('ABC block could not be drawn', e);
      slot.cards[i]?.destroy();
      slot.cards[i] = null;
      slot.el.children[i].replaceWith(make('div', { className: 'score bad', lang: language() },
        make('p', { className: 'status', textContent: t('doc.badBlock') }), make('pre', { textContent: abc, lang: '' })));
    }
  });
}

// Someone chose another instrument on a card, which rewrites its ABC.
function scoreChanged(slot, i, abc) {
  if (findAbcFences(doc.text)[slot.fence]?.content !== slot.drawn) return render({ now: true }); // newer text was just typed
  slot.tunes[i] = abc;
  slot.drawn = slot.want = slot.tunes.join('');
  doc.text = replaceFence(doc.text, slot.fence, slot.drawn);
  setText(ui.editor, doc.text);
  changed();
}

ui.doc.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  e.preventDefault();
  let slug = a.getAttribute('href').slice(1);
  try { slug = decodeURIComponent(slug); } catch { /* use as written */ }
  document.getElementById(`user-content-${slug}`)?.scrollIntoView();
});

/* ---------- The current document ---------- */

function show(next, { edit = false } = {}) {
  const eol = /\r\n/.test(next.text) ? '\r\n' : '\n';
  clearDocument();
  clearTimeout(draftTimer);
  dropDraft(); // the last document was saved, or given up
  doc = { dirty: false, eol, ...next, text: next.text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n') };
  ui.home.hidden = true;
  for (const e of [ui.work, ui.workbar, ui.saveBtn, ui.saveAsBtn]) e.hidden = false;
  ui.editor.value = doc.text;
  ui.editor.setSelectionRange(0, 0);
  const usual = modes[width()];
  setMode(edit && usual === 'view' ? (narrow.matches ? 'edit' : 'split') : usual);
  showName();
  showCounts();
  for (const pane of [document.scrollingElement, ui.editor, ui.preview]) pane.scrollTop = 0;
  driver = null;
}

function showName() {
  ui.docName.textContent = doc ? `${doc.dirty ? '• ' : ''}${doc.name}` : '';
  ui.docName.title = doc ? t(doc.dirty ? 'doc.tipDirty' : 'doc.tip', { name: doc.name, place: placeName(doc.source) }) : '';
  document.title = doc ? `${doc.name} – Notation` : 'Notation';
}
function showCounts() {
  if (!doc) return;
  const n = counts(doc.text, findAbcFences(doc.text).length);
  ui.counts.textContent = t('stat.counts', { lines: number(n.lines), words: number(n.words), blocks: number(n.blocks) });
}

// The text is no longer what was saved. A copy goes to this browser, in case the page goes away.
let draftTimer = null;
function changed() {
  if (!doc.dirty) { doc.dirty = true; showName(); }
  clearTimeout(draftTimer);
  draftTimer = setTimeout(keepDraftNow, 300);
}
function keepDraftNow() {
  clearTimeout(draftTimer);
  draftTimer = null;
  if (!doc?.dirty || keepDraft(doc) || doc.warned) return;
  doc.warned = true;
  notice(t('doc.noDraft'), { kind: 'error' });
}
addEventListener('pagehide', () => { if (draftTimer) keepDraftNow(); });

/* ---------- Editor and preview ---------- */

const PREVIEW_WAIT = 200; // ms after the last key
const SCORE_WAIT = 500;
const narrow = matchMedia('(max-width: 48rem)');
const width = () => narrow.matches ? 'narrow' : 'wide';
// Split is for wide screens; a phone shows one pane at a time and starts with the music.
const modes = { wide: 'split', narrow: 'view', ...choice('layout', {}) };
let mode = 'view';
let renderTimer = null;

function setMode(next) {
  if (next === 'split' && narrow.matches) next = 'view';
  const place = doc && ui.work.dataset.mode ? scrollPart(mode === 'view' ? document.scrollingElement : mode === 'edit' ? ui.editor : driver || ui.editor) : 0;
  mode = next;
  ui.work.dataset.mode = document.body.dataset.mode = next;
  for (const b of ui.modes.children) {
    b.hidden = b.dataset.mode === 'split' && narrow.matches;
    b.setAttribute('aria-pressed', String(b.dataset.mode === next));
  }
  ui.editor.hidden = ui.tools.hidden = ui.status.hidden = next === 'view';
  ui.preview.hidden = next === 'edit';
  ui.syncRow.hidden = next !== 'split';
  if (next === 'edit') { for (const s of slots) for (const c of s.cards) c?.pause(); } else render({ now: true });
  for (const pane of next === 'view' ? [document.scrollingElement] : [ui.editor, ui.preview]) scrollToPart(pane, place);
}
function chooseMode(next) {
  modes[width()] = next;
  keepChoice('layout', modes);
  setMode(next);
}
let beforeView = null;
function toggleView() {
  if (mode !== 'view') { beforeView = mode; chooseMode('view'); return ui.modes.querySelector('[data-mode=view]').focus(); }
  chooseMode(beforeView && !(beforeView === 'split' && narrow.matches) ? beforeView : narrow.matches ? 'edit' : 'split');
  ui.editor.focus();
}
ui.modes.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) chooseMode(b.dataset.mode); });
narrow.addEventListener('change', () => {
  if (doc) setMode(narrow.matches && document.activeElement === ui.editor ? 'edit' : modes[width()]);
});

const commands = setUpEditor(ui.editor, { leave: () => ui.modes.querySelector('[aria-pressed=true]').focus() });
ui.tools.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) commands[b.dataset.cmd](); });
// Keeps the caret, and on a phone the keyboard, while a tool is pressed.
ui.tools.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
ui.editor.addEventListener('input', () => {
  doc.text = ui.editor.value;
  changed();
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { showCounts(); if (mode !== 'edit') render(); }, PREVIEW_WAIT);
});

// The pane that the person is using leads and the other follows, each by the
// share of its own length. Only the leader is listened to, so they never fight.
let driver = null;
const scrollPart = (e) => e.scrollTop / Math.max(1, e.scrollHeight - e.clientHeight);
const scrollToPart = (e, part) => { e.scrollTop = part * (e.scrollHeight - e.clientHeight); };
let frame = 0;
for (const [pane, other] of [[ui.editor, ui.preview], [ui.preview, ui.editor]]) {
  for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown', 'focusin']) pane.addEventListener(type, () => { driver = pane; }, { passive: true });
  pane.addEventListener('scroll', () => {
    driver ||= pane;
    if (driver !== pane || mode !== 'split' || !ui.sync.checked) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => scrollToPart(other, scrollPart(pane)));
  }, { passive: true });
}
ui.sync.checked = choice('sync', true);
ui.sync.onchange = () => {
  keepChoice('sync', ui.sync.checked);
  if (ui.sync.checked) scrollToPart(driver === ui.preview ? ui.editor : ui.preview, scrollPart(driver || ui.editor));
};

/* ---------- Leaving ---------- */

const mayLeave = () => !doc?.dirty || confirm(t('doc.leave', { name: doc.name }));

function goHome() {
  if (!mayLeave()) return;
  clearDocument();
  clearTimeout(draftTimer);
  dropDraft();
  doc = null;
  for (const e of [ui.work, ui.workbar, ui.status, ui.saveBtn, ui.saveAsBtn]) e.hidden = true;
  delete document.body.dataset.mode;
  delete ui.work.dataset.mode;
  ui.home.hidden = false;
  showName();
  drawRecent();
}
ui.homeBtn.onclick = goHome;

addEventListener('beforeunload', (e) => { if (doc?.dirty && !leaving) e.preventDefault(); });

/* ---------- Opening ---------- */

async function openSample(id) {
  const name = `${id}.md`;
  const r = await fetch(`samples/${name}`).catch(() => null);
  if (!r?.ok) throw new Error(t('samples.failed'));
  const text = await r.text();
  closeDialogs();
  show({ name, text, source: { type: 'sample', id } });
  remember({ key: `sample:${id}`, type: 'sample', id, name });
}

function newDocument() {
  show({ name: `${t('doc.untitled')}.md`, source: { type: 'new' }, text: t('doc.template') }, { edit: true });
  ui.editor.focus();
}

async function openFromLink(input) {
  const f = await openLink(input);
  if (!mayLeave()) return;
  closeDialogs();
  show({ name: f.name, text: f.text, source: { type: 'url', id: f.url } });
  remember({ key: `url:${f.url}`, type: 'url', id: f.url, name: f.name });
}

async function readText(file) {
  if (file.size > 5e6) throw new Error(t('open.tooBig', { name: file.name }));
  const text = await file.text();
  if (text.includes('\0')) throw new Error(t('open.notText', { name: file.name }));
  return text;
}

async function openHandle(handle, key) {
  const text = await readText(await handle.getFile());
  key ||= await keyForHandle(handle);
  await putFile(key, { handle });
  show({ name: handle.name, text, source: { type: 'file', key } });
  remember({ key, type: 'file', name: handle.name });
}

// Without a handle the browser cannot reach the file again, so keep a copy.
async function openPlainFile(file) {
  const text = await readText(file);
  const key = `copy:${file.name}`;
  show({ name: file.name, text, source: { type: 'copy', key } });
  if (await putFile(key, { text })) remember({ key, type: 'copy', name: file.name });
}

async function openFromDevice() {
  if (window.showOpenFilePicker) {
    const [handle] = await showOpenFilePicker({ types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] } }] });
    closeDialogs();
    return openHandle(handle);
  }
  ui.picker.value = '';
  ui.picker.click();
}
ui.picker.onchange = guard(async () => {
  closeDialogs();
  if (ui.picker.files[0]) await openPlainFile(ui.picker.files[0]);
});

async function openFromCloud(provider, id) {
  const f = await provider.open(id);
  if (f.text.includes('\0')) throw new Error(t('open.notText', { name: f.name }));
  closeDialogs();
  show({ name: f.name, text: f.text, source: { type: provider.id, id: f.id, rev: f.rev } });
  remember({ key: `${provider.id}:${f.id}`, type: provider.id, id: f.id, name: f.name });
}

async function openRecent(r) {
  if (r.type === 'url') { // asks about unsaved changes itself, once the link has answered
    notice(t('open.opening', { name: r.name }));
    await openFromLink(r.id);
    return notice('');
  }
  if (!mayLeave()) return;
  if (r.type === 'sample') return openSample(r.id || 'first-steps'); // entries from before the library have no id
  if (r.type === 'file') {
    const kept = await getFile(r.key);
    if (!kept?.handle) throw new Error(t('open.lostAccess', { name: r.name }));
    if (await kept.handle.requestPermission({ mode: 'read' }) !== 'granted') throw new Error(t('open.noRead', { name: r.name }));
    return openHandle(kept.handle, r.key).catch((e) => {
      throw e.name === 'NotFoundError' ? new Error(t('open.moved', { name: r.name })) : e;
    });
  }
  if (r.type === 'copy') {
    const kept = await getFile(r.key);
    if (kept?.text === undefined) throw new Error(t('open.copyGone', { name: r.name }));
    show({ name: r.name, text: kept.text, source: { type: 'copy', key: r.key } });
    return remember(r);
  }
  notice(t('open.opening', { name: r.name }));
  await openFromCloud(providerById(r.type), r.id);
  notice('');
}

// Recent entries as rows with a button to forget each; `again` redraws the list.
function recentRows(list, run, again) {
  return list.map((r) => {
    const drop = make('button', { type: 'button', className: 'quiet', textContent: '✕', onclick: () => { forget(r.key); again(); } });
    drop.setAttribute('aria-label', t('home.forget', { name: r.name }));
    return make('li', {}, fileButton(r.name, placeName(r), run(r)), drop);
  });
}
function drawRecent() {
  const list = recents();
  ui.recent.replaceChildren(...(list.length ? recentRows(list, (r) => guard(() => openRecent(r)), drawRecent)
    : [make('li', { className: 'hint', textContent: t('home.none') })]));
}
function fileButton(name, detail, onclick) {
  return make('button', { type: 'button', className: 'file', onclick }, make('span', { textContent: name, lang: '' }), make('small', { textContent: detail }));
}

/* ---------- Drag and drop ---------- */

let depth = 0;
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; ui.drop.hidden = false; } });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; ui.drop.hidden = true; } });
addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  ui.drop.hidden = true;
  const file = e.dataTransfer.files[0];
  // The handle has to be asked for before this event ends.
  const asking = e.dataTransfer.items?.[0]?.getAsFileSystemHandle?.();
  guard(async () => {
    if (!file || !mayLeave()) return;
    closeDialogs();
    const handle = await Promise.resolve(asking).catch(() => null);
    if (handle?.kind === 'directory') throw new Error(t('open.folder'));
    await (handle ? openHandle(handle) : openPlainFile(file));
  })();
});

/* ---------- Saving ---------- */

const output = () => doc.eol === '\r\n' ? doc.text.replace(/\n/g, '\r\n') : doc.text;

// Text typed while a save is on its way must still count as unsaved.
function saved(current, text, message) {
  if (doc === current) {
    if (current.text === text) {
      current.dirty = false;
      clearTimeout(draftTimer);
      dropDraft();
    } else changed(); // the draft now belongs to the saved file
    showName();
  }
  notice(message);
}

async function save() {
  const current = doc, text = doc.text, { source } = doc;
  if (source.type === 'file') {
    const kept = await getFile(source.key);
    if (kept?.handle) {
      if (await kept.handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error(t('save.noWrite'));
      await writeHandle(kept.handle);
      return saved(current, text, t('save.saved', { name: current.name }));
    }
  }
  if (source.type === 'copy') {
    await putFile(source.key, { text });
    return download();
  }
  const provider = providerById(source.type);
  if (!provider) return chooseWhere('save');
  notice(t('save.savingTo', { place: provider.name }));
  let done;
  try {
    done = await provider.save(source.id, output(), source.rev);
  } catch (e) {
    if (!(e instanceof Conflict)) throw e;
    notice('');
    if (!confirm(t('save.replace', { problem: e.message }))) return notice(t('save.kept'), { kind: 'error' });
    done = await provider.save(source.id, output(), null);
  }
  source.rev = done.rev;
  saved(current, text, t('save.savedTo', { place: provider.name }));
}

async function writeHandle(handle) {
  const w = await handle.createWritable();
  await w.write(output());
  await w.close();
}

function download(name = doc.name) {
  const url = URL.createObjectURL(new Blob([output()], { type: 'text/markdown' }));
  const a = make('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  saved(doc, doc.text, t('save.downloaded'));
}

async function saveToDevice(name) {
  if (!window.showSaveFilePicker) { closeDialogs(); return download(name); }
  const current = doc, text = doc.text;
  const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }] });
  await writeHandle(handle);
  const key = await keyForHandle(handle);
  await putFile(key, { handle });
  closeDialogs();
  current.source = { type: 'file', key };
  current.name = handle.name;
  remember({ key, type: 'file', name: handle.name });
  saved(current, text, t('save.saved', { name: handle.name }));
}

async function saveToCloud(provider, name) {
  const current = doc, text = doc.text;
  ui.filesStatus.textContent = t('save.savingTo', { place: provider.name });
  let f;
  try {
    f = await provider.create(name, output());
  } catch (e) {
    if (e instanceof Conflict) throw new Error(t('save.taken', { place: provider.name, name }));
    throw e;
  }
  closeDialogs();
  current.source = { type: provider.id, id: f.id, rev: f.rev };
  current.name = f.name;
  remember({ key: `${provider.id}:${f.id}`, type: provider.id, id: f.id, name: f.name });
  saved(current, text, t('save.savedTo', { place: provider.name }));
}

ui.saveBtn.onclick = guard(save);
ui.saveAsBtn.onclick = () => chooseWhere('save');
addEventListener('keydown', (e) => {
  if (!doc) return;
  if (isShortcut(e, 's')) {
    e.preventDefault();
    if (!document.querySelector('dialog[open]')) guard(save)();
  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    toggleView();
  }
});

/* ---------- The Open / Save dialog ---------- */

function chooseWhere(mode) {
  const saving = mode === 'save';
  listing++; // whatever an earlier dialog was waiting for is no longer wanted
  ui.filesTitle.textContent = t(saving ? 'files.saveTo' : 'files.openFrom');
  ui.nameRow.hidden = !saving;
  ui.urlForm.hidden = saving;
  sayUrl('');
  drawLinks();
  if (saving) ui.saveName.value = doc.name;
  ui.filesStatus.textContent = '';
  ui.fileList.replaceChildren();
  const name = () => {
    const n = ui.saveName.value.trim() || t('doc.untitled');
    return /\.[A-Za-z0-9]+$/.test(n) ? n : `${n}.md`;
  };
  // Errors belong in the dialog while it is open.
  const step = (fn) => async () => {
    try { await fn(); } catch (e) {
      if (e?.name === 'AbortError') return;
      if (e instanceof NeedsSignIn || !ui.files.open) return report(e);
      ui.filesStatus.textContent = e.message;
    }
  };
  ui.places.replaceChildren(
    make('button', { type: 'button', textContent: t('place.file'), onclick: step(() => {
      if (saving) return saveToDevice(name());
      if (mayLeave()) return openFromDevice();
    }) }),
    ...providers.flatMap((p) => [make('button', { type: 'button', textContent: p.connected ? p.name : t('files.setUp', { place: p.name }),
      onclick: step(() => {
        if (!p.connected) { ui.files.close(); return openSettings(); }
        return saving ? saveToCloud(p, name()) : listCloud(p, step);
      }) }),
    ...(!saving && p.pick && p.connected ? [make('button', { type: 'button', textContent: p.pickLabel, onclick: step(() => pickFromCloud(p)) })] : [])]),
    ...(saving ? [] : [make('button', { type: 'button', textContent: t('home.samples'), onclick: () => { ui.files.close(); openSamples(); } })]));
  if (!ui.files.open) ui.files.showModal();
}

let listing = 0;
async function listCloud(provider, step) {
  const turn = ++listing;
  ui.fileList.replaceChildren();
  ui.filesStatus.textContent = t('files.looking', { place: provider.name });
  const files = await provider.list();
  if (turn !== listing) return;
  ui.filesStatus.textContent = files.length ? t('files.heading', { place: provider.listLabel || provider.name })
    : t(provider.pick ? 'files.nonePick' : 'files.none', { place: provider.name, pick: provider.pickLabel });
  ui.fileList.replaceChildren(...files.map((f) => make('li', {},
    fileButton(f.name, date(f.modified), step(async () => { if (mayLeave()) await openFromCloud(provider, f.id); })))));
}

async function pickFromCloud(provider) {
  const turn = ++listing;
  ui.fileList.replaceChildren();
  ui.filesStatus.textContent = t('files.picker', { place: provider.name });
  const file = await provider.pick(() => {
    if (turn !== listing || !ui.files.open) return false;
    ui.files.close(); // a modal would cover the picker
    return true;
  });
  if (!file || !mayLeave()) return;
  notice(t('open.opening', { name: file.name }));
  await openFromCloud(provider, file.id);
  notice('');
}

ui.openBtn.onclick = () => chooseWhere('open');
ui.home.addEventListener('click', guard(async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'open') return providers.some((p) => p.connected) ? chooseWhere('open') : openFromDevice();
  if (act === 'url') { chooseWhere('open'); return ui.url.focus(); }
  if (act === 'samples') return openSamples();
  if (act === 'new') return newDocument();
}));

/* ---------- Open from URL ---------- */

function sayUrl(text, kind = 'info') {
  ui.urlStatus.hidden = !text;
  ui.urlStatus.textContent = text;
  ui.urlStatus.dataset.kind = kind;
}
function drawLinks() {
  const list = recents().filter((r) => r.type === 'url').slice(0, 5);
  ui.urlRecent.hidden = !list.length;
  ui.urlList.replaceChildren(...recentRows(list, (r) => () => { ui.url.value = r.id; return readLink(); }, () => { drawLinks(); drawRecent(); }));
}
let reading = 0;
async function readLink() {
  const turn = ++reading;
  try {
    sayUrl(t('url.reading', { host: parseLink(ui.url.value).host }));
    await openFromLink(ui.url.value);
    if (turn === reading) { sayUrl(''); ui.url.value = ''; }
  } catch (e) {
    if (turn === reading) sayUrl(e.message, 'error');
  }
}
ui.urlForm.addEventListener('submit', (e) => { e.preventDefault(); readLink(); });

/* ---------- Samples ---------- */

let category = categories[0];
function openSamples() {
  saySamples('');
  drawSamples();
  if (!ui.samples.open) ui.samples.showModal();
}
function saySamples(text) {
  ui.samplesStatus.hidden = !text;
  ui.samplesStatus.textContent = text;
  ui.samplesStatus.dataset.kind = 'error';
}
function drawSamples() {
  ui.sampleTabs.replaceChildren(...categories.map((c) => {
    const tab = make('button', { type: 'button', id: `tab-${c}`, textContent: t(`cat.${c}`), tabIndex: c === category ? 0 : -1, onclick: () => pickCategory(c) });
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(c === category));
    tab.setAttribute('aria-controls', 'samplePanel');
    return tab;
  }));
  ui.samplePanel.setAttribute('aria-labelledby', `tab-${category}`);
  ui.sampleList.replaceChildren(...samples.filter((s) => s.category === category).map(({ id, key }) => make('li', {},
    make('button', { type: 'button', className: 'piece', onclick: async () => {
      if (!mayLeave()) return;
      try { await openSample(id); } catch (e) { saySamples(e.message); }
    } },
    make('strong', { textContent: t(`s.${id}.title`) }), ' ',
    make('small', { textContent: `${t(`s.${id}.by`)} · ${t(`key.${key}`)}` }), ' ',
    make('span', { textContent: t(`s.${id}.note`) })))));
}
function pickCategory(c, focus = true) {
  category = c;
  saySamples('');
  drawSamples();
  if (focus) $(`tab-${c}`).focus();
}
ui.sampleTabs.addEventListener('keydown', (e) => {
  const at = categories.indexOf(category), n = categories.length;
  const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: n - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  pickCategory(categories[(to + n) % n]);
});

for (const d of [ui.files, ui.samples, ui.settings]) {
  d.querySelector('[data-close]').onclick = () => d.close();
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}

/* ---------- Settings ---------- */

function openSettings() {
  drawSettings();
  if (!ui.settings.open) ui.settings.showModal();
}
ui.settingsBtn.onclick = openSettings;
ui.redirect.value = redirectUri;
ui.copyBtn.onclick = async () => {
  try { await navigator.clipboard.writeText(redirectUri); } catch { ui.redirect.select(); document.execCommand('copy'); }
  ui.copyBtn.textContent = t('set.copied');
  setTimeout(() => { ui.copyBtn.textContent = t('set.copy'); }, 1500);
};

function drawSettings() {
  ui.providers.replaceChildren(...providers.map((p) => {
    const input = make('input', { type: 'text', value: p.clientId, placeholder: p.placeholder, autocomplete: 'off', spellcheck: false });
    const builtIn = make('small', { className: 'built-in', textContent: t('set.builtIn') });
    const key = p.setApiKey && make('input', { type: 'text', value: p.needsApiKey ? p.apiKey : '', autocomplete: 'off', spellcheck: false,
      oninput: () => p.setApiKey(key.value) });
    const keyField = key ? make('div', {}, make('label', { className: 'field' }, `${t('set.apiKey')} `, key),
      make('p', { className: 'hint', textContent: t('set.apiKeyHint', { id: p.idLabel, pick: p.pickLabel }) })) : '';
    const status = make('p', { className: 'account' });
    const button = make('button', { type: 'button' });
    const refresh = () => {
      const who = p.account ? [p.account.name, p.account.email && `(${p.account.email})`].filter(Boolean).join(' ') : '';
      status.textContent = p.connected ? t('set.connectedAs', { who }) : t('set.notConnected');
      button.setAttribute('aria-label', `${t(p.connected ? 'set.disconnect' : 'set.connect')}: ${p.name}`);
      button.textContent = t(p.connected ? 'set.disconnect' : 'set.connect');
      button.className = p.connected ? '' : 'primary';
      button.disabled = !p.connected && !p.clientId;
      builtIn.hidden = !p.usesBuiltIn;
      if (key) keyField.hidden = !p.needsApiKey;
    };
    input.oninput = () => { p.setClientId(input.value); refresh(); };
    input.onchange = () => { input.value = p.clientId; }; // a cleared field shows the built-in ID again
    button.onclick = async () => {
      button.disabled = true;
      try {
        if (!p.connected) return await connect(p);
        await p.disconnect();
        if (p.builtInId) {
          p.setClientId('');
          input.value = p.clientId;
          if (key) { p.setApiKey(''); key.value = ''; }
        }
      } catch (e) { status.textContent = e.message; button.disabled = false; return; }
      refresh();
    };
    refresh();
    const steps = make('ol');
    steps.innerHTML = p.steps().map((s) => `<li>${s}</li>`).join(''); // fixed text from i18n.js
    for (const a of steps.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    const details = make('details', { open: !p.clientId }, make('summary', { textContent: t('set.howTo', { id: p.idLabel }) }), steps);
    return make('section', { className: 'provider' }, make('h3', { textContent: p.name }),
      make('label', { className: 'field' }, `${p.idLabel} `, builtIn, input), keyField,
      make('div', { className: 'connect' }, status, button), make('p', { className: 'hint', textContent: p.note }), details);
  }));
}

// Signing in leaves this page, so the open document is put aside and restored.
async function connect(provider) {
  if (doc) {
    try { sessionStorage.setItem(DRAFT, JSON.stringify(doc)); } catch {
      if (!mayLeave()) return;
    }
  }
  leaving = true;
  try { await provider.connect(); } catch (e) { leaving = false; sessionStorage.removeItem(DRAFT); throw e; }
}
// Coming back with the Back button can revive this page as it was.
addEventListener('pageshow', (e) => { if (e.persisted) { leaving = false; sessionStorage.removeItem(DRAFT); if (ui.settings.open) drawSettings(); } });

// What sticks below the header needs its height, which changes when it wraps.
const bar = document.querySelector('.bar');
new ResizeObserver(() => document.documentElement.style.setProperty('--bar', `${bar.offsetHeight}px`)).observe(bar);

/* ---------- Language ---------- */

ui.language.append(...Object.entries(languages).map(([code, name]) => make('option', { value: code, textContent: name, lang: code })));
ui.language.value = language();
ui.language.onchange = () => setLanguage(ui.language.value);
onLanguage(() => {
  notice(''); // whatever it said is in the other language
  showName();
  showCounts();
  drawRecent();
  for (const s of slots) for (const c of s.cards) c?.relabel();
  for (const e of ui.doc.querySelectorAll('.score.bad')) { e.lang = language(); e.firstElementChild.textContent = t('doc.badBlock'); }
});
translate();

/* ---------- Start ---------- */

async function start() {
  drawRecent();
  const back = /[?&#]state=/.test(location.search + location.hash);
  const aside = sessionStorage.getItem(DRAFT);
  sessionStorage.removeItem(DRAFT);
  const left = await claimDraft();
  const draft = aside ? JSON.parse(aside) : left && { ...left, dirty: true };
  if (draft && !doc) {
    const { dirty, eol, warned, ...kept } = draft;
    show(kept);
    doc.eol = eol;
    if (dirty) { changed(); keepDraftNow(); }
    if (!aside) notice(t('doc.restored', { name: doc.name }));
  }
  if (!back) return;
  const provider = await finishSignIn();
  if (provider) notice(t('set.connectedTo', { place: provider.name }));
}
guard(start)();
