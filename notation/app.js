import { findAbcFences, replaceFence, splitTunes } from './abc.js';
import { canSwap, musicIn, removeBlock, splitBlocks, swapBlocks } from './blocks.js';
import { ScoreCard, changeSounds } from './score.js';
import { soundSet } from './audio.js';
import { providers, providerById, finishSignIn, redirectUri, NeedsSignIn, Conflict, Missing } from './providers.js';
import { github, fileId, splitId, isMarkdown } from './github.js';
import { openFolder, deviceFolder, pickedFolder, findIndex } from './folders.js';
import { Book, resolveLink, splitFrontMatter } from './books.js';
import { recents, remember, forget, getFile, putFile, keyForHandle, claimDraft, keepDraft, dropDraft, choice, keepChoice } from './store.js';
import { setUpEditor, setText, counts, isShortcut } from './editor.js';
import { openRich } from './richtext.js';
import { setUpRichArea } from './rich.js';
import { openLink, parseLink } from './remote.js';
import { samples, books, categories } from './samples.js';
import { setUpAssistant } from './assist-panel.js';
import { announce } from './live.js';
import { showPartNames } from './parts.js';
import { date, language, languages, number, onLanguage, setLanguage, t, translate } from './i18n.js';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(['homeBtn', 'docName', 'openBtn', 'saveBtn', 'saveAsBtn', 'settingsBtn', 'language', 'workbar', 'tools',
  'notice', 'noticeLink', 'noticeAct', 'noticeClose', 'home', 'recent', 'work', 'editor', 'preview', 'doc', 'shelf', 'blockEdit', 'blockDone', 'blockBar', 'blockView', 'viewRich', 'viewSource', 'palette', 'rich', 'richNote', 'linkForm', 'linkUrl', 'linkDrop', 'counts', 'drop', 'picker',
  'files', 'filesTitle', 'nameRow', 'saveName', 'places', 'filesStatus', 'fileList', 'urlForm', 'url', 'urlGo', 'urlStatus', 'urlRecent', 'urlList',
  'bookBar', 'contentsBtn', 'prevBtn', 'nextBtn', 'contents', 'bookTitle', 'bookBy', 'bookSearch', 'searchStatus', 'hits', 'toc', 'pager', 'folderPicker',
  'folderActs', 'githubBox', 'samples', 'samplesStatus', 'sampleTabs', 'samplePanel', 'sampleList', 'settings', 'soundSet', 'redirect', 'copyBtn', 'providers'].map((id) => [id, $(id)]));
const DRAFT = 'notation.draft'; // in sessionStorage, only while signing in

// { name, text, eol, dirty, source: { type, id, rev, key } }
// type: file (with a handle) | copy (kept in this browser) | google | dropbox | github | url | sample | new
//     | book: a chapter, { type, book, path, rev }, where `book` is the book's desc, to find it again
// failed: set instead of text when a chapter could not be read
let doc = null;
let book = null; // the open Book, when doc is one of its chapters
let leaving = false;
const clouds = [...providers, github];
const cloudById = (id) => clouds.find((p) => p.id === id);

const placeName = ({ type, id }) => {
  if (type === 'url') { try { return new URL(id).host; } catch { return id; } }
  return cloudById(type)?.name || t(`place.${type}`);
};
// A book says where its folder is as well.
const entryPlace = (r) => r.type === 'book' ? t('book.in', { place: placeName({ type: r.book.type }) }) : placeName(r);

function make(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

/* ---------- Messages ---------- */

let noticeTimer;
function notice(text, { kind = 'info', action, run, link } = {}) {
  clearTimeout(noticeTimer);
  ui.notice.hidden = !text;
  ui.notice.dataset.kind = kind;
  ui.notice.firstElementChild.textContent = text || '';
  announce(text, kind);
  ui.noticeAct.hidden = !action;
  ui.noticeAct.textContent = action || '';
  ui.noticeAct.onclick = run || null;
  ui.noticeLink.hidden = !link;
  ui.noticeLink.textContent = link ? t('save.seeOnGitHub') : '';
  if (link) ui.noticeLink.href = link; else ui.noticeLink.removeAttribute('href');
  if (text && kind === 'info' && !action && !link) noticeTimer = setTimeout(() => notice(''), 5000);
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

// `apart` is for Markdown outside the document. With `blocks` the document is made block by block, with a mark before each.
function parse(text, { apart = false, blocks } = {}) {
  fenceTexts = [];
  slugs = new Set();
  const html = blocks ? blocks.map((b, i) => `<div data-block="${nonce}-${i}"></div>${markdown.parser(b.tokens)}`).join('') : markdown.parse(text);
  const fragment = window.DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true, SANITIZE_NAMED_PROPS: true,
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'dialog'], FORBID_ATTR: ['style'],
  });
  for (const a of fragment.querySelectorAll('a[href]')) {
    if (!a.getAttribute('href').startsWith('#')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  }
  if (!apart) { if (book) adoptLinks(fragment); else if (inDrive()) adoptDriveLinks(fragment); }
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

function render() {
  if (editing) return void finishEdit({ focus: false }); // which comes back here
  if (doc.failed) return showFailure();
  const made = splitBlocks(doc.text, (s) => markdown.lexer(s));
  const fragment = parse('', { blocks: made });
  const wanted = locateFences();

  // Same text first, then whatever is left, in order: that is a fence that was edited.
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
  const found = groupBlocks(fragment, made).map((b) => ({ ...b, nodes: b.nodes.map((node) => {
    const el = tops.get(node);
    if (el) { keys.set(el, el); return el; }
    keys.set(node, tops.has(node) ? {} : node.outerHTML ?? `text ${node.nodeValue}`);
    return node;
  }) }));
  drawBlocks(found);

  slots.forEach((slot, i) => {
    slot.fence = wanted[i].fence;
    clearTimeout(slot.timer);
    slot.want = wanted[i].text;
    if (slot.want !== slot.drawn) drawSlot(slot);
  });
}

// What was rendered between one mark and the next. HTML in the text can hold several blocks in one element, such as
// a <details> with headings in it: those cannot be taken apart on the page, so there they are one block.
function groupBlocks(fragment, made) {
  const groups = [];
  const number = (e) => e.dataset?.block?.startsWith(`${nonce}-`) ? Number(e.dataset.block.slice(nonce.length + 1)) : -1;
  for (const node of [...fragment.childNodes]) {
    const n = number(node);
    if (n < 0) { if (groups.length) groups.at(-1).nodes.push(node); continue; }
    groups.push({ kind: made[n].kind, start: groups.length ? made[n].start : 0, front: made[n].front, n, nodes: [] });
    node.remove();
  }
  for (const e of fragment.querySelectorAll('[data-block]')) if (number(e) >= 0) e.remove();
  groups.forEach((g, i) => {
    const after = groups[i + 1];
    g.end = after?.start ?? doc.text.length;
    if ((after?.n ?? made.length) > g.n + 1) Object.assign(g, { kind: 'md', front: false });
  });
  return groups;
}

// The blocks on the page: { el, kind, start, end, front, nodes, slot, name }, start and end being places in doc.text.
let views = [];
const sameNode = (a, b) => a === b || keys.get(a) === keys.get(b);
const sameBlock = (a, b) => a.kind === b.kind && a.nodes.length === b.nodes.length && a.nodes.every((n, i) => n.parentNode === a.el && sameNode(n, b.nodes[i]));
// Keeps the blocks at both ends that did not change, so that pictures do not load again and scores stay where they are.
function drawBlocks(fresh) {
  const old = views;
  let from = 0, end = 0;
  const most = Math.min(old.length, fresh.length);
  while (from < most && sameBlock(old[from], fresh[from])) from++;
  while (end < most - from && sameBlock(old[old.length - 1 - end], fresh[fresh.length - 1 - end])) end++;
  const spare = old.slice(from, old.length - end);
  views = fresh.map((b, i) => {
    const kept = i < from ? old[i] : i >= fresh.length - end ? old[old.length - (fresh.length - i)] : null;
    const view = kept || spare.shift() || newBlock(), { nodes, ...rest } = b;
    Object.assign(view, rest);
    if (!kept) fill(view, nodes);
    return view;
  });
  for (const v of spare) v.el.remove();
  if (ui.doc.firstChild && !views.some((v) => v.el === ui.doc.firstChild)) ui.doc.replaceChildren();
  views.forEach((v, i) => {
    if (ui.doc.children[i] !== v.el) ui.doc.insertBefore(v.el, ui.doc.children[i] || null);
    v.el.dataset.kind = v.kind;
    v.el.dataset.i = i;
    v.el.id = `blk-${i}`;
    v.slot = v.kind === 'abc' ? slots.find((s) => v.nodes.includes(s.el)) : null;
    const bare = !v.nodes.some((n) => n.nodeType === 1 || n.nodeValue.trim());
    v.note.hidden = !bare;
  });
  nameBlocks();
}
function newBlock() {
  const el = make('section', { className: 'block' }), note = make('p', { className: 'hint block-note', hidden: true });
  const gutter = makeGutter();
  el.append(gutter, note);
  return { el, gutter, note, nodes: [] };
}
function fill(view, fresh) {
  const old = view.nodes.filter((n) => n.parentNode === view.el);
  let from = 0, end = 0;
  const most = Math.min(old.length, fresh.length);
  while (from < most && sameNode(old[from], fresh[from])) from++;
  while (end < most - from && sameNode(old[old.length - 1 - end], fresh[fresh.length - 1 - end])) end++;
  const anchor = end ? old[old.length - end] : null, middle = fresh.slice(from, fresh.length - end);
  for (const node of old.slice(from, old.length - end)) if (!middle.includes(node)) node.remove();
  for (const node of middle) view.el.insertBefore(node, anchor);
  view.nodes = [...old.slice(0, from), ...middle, ...(end ? old.slice(-end) : [])];
}

function dropSlot(slot) {
  clearTimeout(slot.timer);
  for (const c of slot.cards) c?.destroy();
  slot.cards = [];
  slot.el.remove();
}
function clearDocument() {
  shelve();
  undone.length = 0;
  views = [];
  for (const s of slots) dropSlot(s);
  slots = [];
  ui.doc.replaceChildren();
}

function drawSlot(slot) {
  if (!doc) return;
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
      const card = new ScoreCard(abc, { ownNames: !!book, onChange: (abcNow) => scoreChanged(slot, i, abcNow) });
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
  if (editing && editing.slot !== slot) finishEdit({ focus: false });
  if (editing && slot.want !== slot.drawn) { clearTimeout(slot.timer); return drawSlot(slot); } // newer text was just typed
  if (!editing && findAbcFences(doc.text)[slot.fence]?.content !== slot.drawn) return render();
  slot.tunes[i] = abc;
  slot.drawn = slot.want = slot.tunes.join('');
  if (editing) { setText(ui.editor, slot.drawn); writeBlock(); } else {
    keepUndo(doc.text);
    const before = doc.text.length, at = views.findIndex((v) => v.el.contains(slot.el));
    doc.text = replaceFence(doc.text, slot.fence, slot.drawn);
    views.forEach((v, n) => { if (n > at) v.start += doc.text.length - before; if (n >= at) v.end += doc.text.length - before; });
  }
  changed();
}

ui.doc.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (ui.rich.contains(a)) return e.preventDefault(); // being edited
  if (bookLinks.has(a) && (book || inDrive())) { e.preventDefault(); return book ? followLink(bookLinks.get(a)) : guard(followFromDrive)(bookLinks.get(a)); }
  if (!a?.getAttribute('href').startsWith('#')) return;
  e.preventDefault();
  let slug = a.getAttribute('href').slice(1);
  try { slug = decodeURIComponent(slug); } catch { /* use as written */ }
  scrollToAnchor(slug);
});
const placeOf = (slug) => document.getElementById(`user-content-${slug}`) || (/^blk-\d+$/.test(slug) ? document.getElementById(slug) : null);
const scrollToAnchor = (slug) => placeOf(slug)?.scrollIntoView();
// For a link from outside: pictures above the place still load and would push it down, until the person moves the page.
function landOn(slug) {
  scrollToAnchor(slug);
  const stop = new AbortController(), { signal } = stop;
  for (const img of ui.doc.querySelectorAll('img')) for (const type of ['load', 'error']) img.addEventListener(type, () => scrollToAnchor(slug), { signal });
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(type, () => stop.abort(), { signal, capture: true, passive: true });
  setTimeout(() => stop.abort(), 10000);
}

/* ---------- The current document ---------- */

function show(next, { edit = false } = {}) {
  const eol = /\r\n/.test(next.text) ? '\r\n' : '\n';
  clearDocument();
  clearTimeout(draftTimer);
  dropDraft(); // the last document was saved, or given up
  doc = { dirty: false, eol, ...next, text: next.text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n') };
  if (next.source.type !== 'book') leaveBook();
  ui.home.hidden = true;
  for (const e of [ui.work, ui.saveBtn, ui.saveAsBtn]) e.hidden = false;
  ui.saveBtn.hidden = ui.saveAsBtn.hidden = Boolean(doc.failed);
  drawBook();
  document.body.dataset.mode = 'view';
  render();
  showName();
  document.scrollingElement.scrollTop = 0;
  if (edit && views.length) startEdit(views[0]);
  assistant?.refresh();
}

function showName() {
  const name = book && doc ? (doc.source.path === book.index ? book.title : `${book.title} › ${book.titleOf(doc.source.path)}`) : doc?.name;
  ui.docName.textContent = doc ? `${doc.dirty ? '• ' : ''}${name}` : '';
  const at = doc?.source.type === 'book' ? { name: doc.source.path, place: doc.source.book ? placeName(doc.source.book) : t('place.folder') } : doc && { name: doc.name, place: placeName(doc.source) };
  ui.docName.title = doc ? t(doc.dirty ? 'doc.tipDirty' : 'doc.tip', at) : '';
  document.title = doc ? `${name} – Notation` : 'Notation';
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

/* ---------- Blocks: the gutter ---------- */

const SCORE_WAIT = 500; // ms after the last key
const narrow = matchMedia('(max-width: 48rem)');
narrow.addEventListener('change', () => {
  sidebar = narrow.matches ? false : choice('contents', true);
  drawBook();
});

const GUTTER = {
  edit: 'm4 20 1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19z M14.500 6.500l3 3',
  clip: 'M16.500 7 9 14.500a2 2 0 0 0 3 3l8-8.200a4 4 0 0 0-5.800-5.600l-8 8.200a6 6 0 0 0 8.500 8.500l6.300-6.400',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  insert: 'M12 5v14M5 12h14',
  remove: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500',
};
function makeGutter() {
  const gutter = make('div', { className: 'gutter' });
  gutter.setAttribute('role', 'group');
  for (const [act, path] of Object.entries(GUTTER)) {
    const b = make('button', { type: 'button' });
    b.dataset.act = act;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`; // fixed text
    gutter.append(b);
  }
  return gutter;
}
// Every button says which block it is for; the tip stays short.
function nameBlocks() {
  const open = Boolean(publicAddress());
  views.forEach((v, i) => {
    const title = v.kind === 'abc' ? doc.text.slice(v.start, v.end).match(/^T:\s*(.+)$/m)?.[1] : v.nodes.find((n) => /^H[1-6]$/.test(n.tagName))?.textContent;
    v.name = title?.trim() || t(v.front ? 'block.front' : v.kind === 'abc' ? 'block.music' : 'block.text', { n: number(i + 1) });
    v.note.textContent = t(v.front ? 'block.front' : 'block.bare');
    v.note.lang = v.gutter.lang = language();
    v.gutter.setAttribute('aria-label', v.name);
    v.gutter.querySelector('[data-act=clip]').hidden = !open;
    for (const b of v.gutter.children) {
      const { act } = b.dataset;
      b.title = t(`block.${act}`);
      b.setAttribute('aria-label', `${t(`block.${act}`)}: ${v.name}`);
      b.disabled = act === 'up' ? !(i && canSwap(doc.text, views, i - 1)) : act === 'down' ? !canSwap(doc.text, views, i) : act === 'remove' && v.front;
    }
  });
}
const viewAt = (at) => views.find((v) => at >= v.start && at < v.end) || views.at(-1);

ui.doc.addEventListener('click', (e) => {
  const button = e.target.closest('.gutter button'), el = button?.closest('.block');
  if (!el) return;
  const { act } = button.dataset, own = editing?.view.el === el;
  if (act === 'clip') return guard(copyLink)(views.find((v) => v.el === el), button);
  if (act === 'edit' && own) return finishEdit();
  // Closing another editor can change which blocks there are, but not the one that was pressed.
  const view = own ? finishEdit({ focus: false }) : (finishEdit({ focus: false }), views.find((v) => v.el === el));
  if (!view) return;
  const i = views.indexOf(view);
  if (act === 'edit') return startEdit(view);
  if (act === 'insert') return insertBelow(view);
  if (act === 'remove') {
    const { name } = view;
    change(removeBlock(doc.text, views, i), Math.max(0, view.start - 1));
    (views[Math.min(i, views.length - 1)]?.gutter.querySelector('button') || ui.doc).focus({ preventScroll: true });
    return notice(t('block.removed', { name }), { action: t('block.undo'), run: undo });
  }
  const upper = act === 'up' ? i - 1 : i;
  if (!views[upper] || !canSwap(doc.text, views, upper)) return;
  const { text, first, second } = swapBlocks(doc.text, views, upper), at = act === 'up' ? first : second;
  change(text, at);
  const moved = viewAt(at), again = moved.gutter.querySelector(`[data-act=${act}]`);
  (again.disabled ? moved.gutter.firstChild : again).focus({ preventScroll: true });
});

// The clipper: copies the link to this very place. Its heading is the address; a block without one goes by its number.
async function copyLink(view, button) {
  const url = publicAddress();
  if (!view || !url) return;
  const first = view.nodes.find((n) => n.nodeType === 1);
  url.hash = /^H[1-6]$/.test(first?.tagName) ? first.id.replace(/^user-content-/, '') : view.el.id;
  const done = await navigator.clipboard?.writeText(url.href).then(() => true, () => false) || copyOldWay(url.href);
  if (document.activeElement === document.body) button.focus({ preventScroll: true });
  if (!done) return notice(t('block.notCopied', { link: url.href }), { kind: 'error' });
  button.querySelector('.copied')?.remove();
  const said = make('span', { className: 'copied', textContent: t('block.copied'), ariaHidden: 'true' });
  button.append(said);
  announce(t('block.copied'));
  setTimeout(() => said.remove(), 1000);
}
function copyOldWay(text) {
  const area = make('textarea', { value: text, readOnly: true });
  area.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(area);
  area.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}

/* ---------- Changing the whole text, and taking it back ---------- */

const UNDO = 50;
const undone = []; // the text before each change, the latest last
function keepUndo(before) {
  undone.push(before);
  if (undone.length > UNDO) undone.shift();
}
function change(text, at) {
  if (text === doc.text) return;
  keepUndo(doc.text);
  replaceText(text, at);
}
function replaceText(text, at) {
  doc.text = text;
  changed();
  render();
  viewAt(at)?.el.scrollIntoView({ block: 'nearest' });
}
function undo() {
  finishEdit({ focus: false });
  const text = undone.pop();
  if (text === undefined) return;
  let at = 0;
  while (at < text.length && text[at] === doc.text[at]) at++;
  replaceText(text, at);
  notice(t('block.undone'));
}
// In a text field the field's own undo is meant.
addEventListener('keydown', (e) => {
  if (!doc || e.defaultPrevented || !isShortcut(e, 'z') || !undone.length || document.querySelector('dialog[open]')) return;
  if (e.target.closest?.('textarea, select, [contenteditable], input:not([type=range], [type=checkbox], [type=radio])')) return;
  e.preventDefault();
  undo();
});

/* ---------- Editing a block in place ---------- */

// There is one text field. It stands in the block being edited, and on a hidden shelf otherwise. In rich text it is
// out of sight and holds the Markdown for what the rich text area shows.
// { view, pre, lead, post, was, slot, abc, fresh, rich, why }: the document is pre + lead + the field + what joins it to post.
let editing = null;
const commands = setUpEditor(ui.editor, { leave: () => finishEdit(), markdown: () => !editing?.abc });
ui.tools.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) commands[b.dataset.cmd](); });
// Keeps the caret, and on a phone the keyboard, while a tool is pressed.
ui.tools.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
ui.blockDone.onclick = () => finishEdit();
ui.blockEdit.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); finishEdit(); } });

function startEdit(view) {
  const music = view.kind === 'abc' && view.slot ? musicIn(doc.text, view) : null;
  const from = music?.from ?? view.start, to = music?.to ?? view.end;
  openEditor({ view, pre: doc.text.slice(0, from), lead: '', post: doc.text.slice(to), slot: music && view.slot, abc: Boolean(music), empty: music?.empty }, doc.text.slice(from, to));
}
// A new block is not in the text until something is written in it.
function insertBelow(after) {
  const view = newBlock(), pre = doc.text.slice(0, after.end);
  view.gutter.hidden = true;
  after.el.after(view.el);
  openEditor({ view, pre, lead: pre.endsWith('\n\n') ? '' : pre.endsWith('\n') ? '\n' : '\n\n', post: doc.text.slice(after.end), fresh: true }, '');
}
function openEditor(next, value) {
  const { view } = editing = { was: doc.text, slot: null, ...next };
  for (const s of slots) if (s !== editing.slot && view.el.contains(s.el)) for (const c of s.cards) c?.pause();
  view.el.classList.add('editing');
  view.el.toggleAttribute('data-music', Boolean(editing.abc));
  view.gutter.after(ui.blockEdit);
  ui.blockView.hidden = Boolean(editing.abc);
  ui.editor.setAttribute('aria-label', t(editing.abc ? 'ed.labelAbc' : 'ed.label'));
  ui.editor.value = value;
  showCounts();
  ui.editor.setSelectionRange(0, 0);
  ui.editor.scrollTop = 0;
  setView(!editing.abc);
  ui.blockEdit.scrollIntoView({ block: 'nearest' });
  assistant.refresh();
}
function withoutIds(text) {
  const fragment = parse(text, { apart: true });
  for (const e of fragment.querySelectorAll('[id]')) e.removeAttribute('id'); // the block itself still has them
  return fragment;
}
// Rich text or Markdown source. Some Markdown has no safe way back from rich text: that stays source, with a line saying why.
function setView(rich) {
  let open = null;
  if (rich) {
    const labels = Object.keys(markdown.lexer(editing.was).links || {});
    open = openRich(ui.rich, ui.editor.value, { lexer: (s) => markdown.lexer(s), render: withoutIds, labels });
  }
  editing.why = open?.reason || null;
  editing.rich = open && !open.reason ? open : null;
  const on = Boolean(editing.rich);
  ui.rich.hidden = ui.palette.hidden = !on;
  ui.editor.hidden = on;
  ui.tools.hidden = on || editing.abc;
  ui.linkForm.hidden = true;
  ui.viewRich.setAttribute('aria-pressed', String(on));
  ui.viewSource.setAttribute('aria-pressed', String(!on));
  sayWhy();
  if (on) return richArea.opened();
  ui.rich.replaceChildren();
  fitEditor();
  ui.editor.focus({ preventScroll: true });
}
function sayWhy() {
  ui.richNote.hidden = !editing?.why;
  ui.richNote.textContent = editing?.why ? t('rich.why', { what: t(`rich.why.${editing.why}`) }) : '';
}
const richArea = setUpRichArea({ area: ui.rich, palette: ui.palette, linkForm: ui.linkForm, linkUrl: ui.linkUrl, linkDrop: ui.linkDrop }, {
  bar: ui.blockBar,
  leave: () => finishEdit(),
  changed() {
    if (!editing?.rich) return;
    ui.editor.value = editing.rich.write();
    typed();
  },
});
ui.viewRich.onclick = () => { if (editing && !editing.rich) setView(true); };
ui.viewSource.onclick = () => { if (editing?.rich) setView(false); };
function shelve() {
  if (!editing) return;
  ui.rich.hidden = true;
  ui.rich.replaceChildren();
  editing.view.el.classList.remove('editing');
  if (editing.fresh) editing.view.el.remove();
  ui.shelf.append(ui.blockEdit);
  editing = null;
}
// Puts the field's text in its place. What follows must start on a line of its own.
function writeBlock() {
  const { pre, lead, post, abc, empty, fresh } = editing, value = ui.editor.value;
  if (!value) { doc.text = fresh ? editing.was : pre + post; return; }
  const join = abc ? (empty ? '\n' : '') : !post ? '' : fresh ? '\n'.repeat(Math.max(0, 2 - value.match(/\n*$/)[0].length)) : value.endsWith('\n') ? '' : '\n';
  doc.text = pre + lead + value + join + post;
}
// Back to the preview, with the text kept. Returns the block that was edited.
function finishEdit({ focus = true } = {}) {
  if (!editing) return null;
  const { was, pre, lead, post } = editing;
  shelve();
  if (doc.text !== was) keepUndo(was);
  render();
  assistant.refresh();
  const view = viewAt(Math.min(pre.length + lead.length, Math.max(0, doc.text.length - post.length - 1)));
  if (focus && view) {
    view.gutter.firstChild.focus({ preventScroll: true });
    view.el.scrollIntoView({ block: 'nearest' });
  }
  return view;
}
// As tall as its text, so that the page scrolls and not the field. Music keeps to half a screen: the score is below it.
function fitEditor() {
  const { editor } = ui, top = scrollY;
  if (editor.hidden) return;
  editor.style.height = 'auto';
  editor.style.height = `${editor.scrollHeight + editor.offsetHeight - editor.clientHeight}px`;
  if (scrollY !== top) scrollTo(0, top);
}
addEventListener('resize', () => { if (editing) fitEditor(); });
let countTimer = null;
function typed() {
  if (!editing) return;
  writeBlock();
  changed();
  fitEditor();
  clearTimeout(countTimer);
  countTimer = setTimeout(showCounts, 200);
  const { slot } = editing;
  if (!slot) return;
  clearTimeout(slot.timer);
  slot.want = ui.editor.value;
  slot.timer = setTimeout(() => drawSlot(slot), SCORE_WAIT);
}
ui.editor.addEventListener('input', typed);

/* ---------- Leaving ---------- */

const mayLeave = () => !doc?.dirty || confirm(t('doc.leave', { name: book ? book.titleOf(doc.source.path) : doc.name }));

function goHome() {
  if (!mayLeave()) return;
  clearDocument();
  clearTimeout(draftTimer);
  dropDraft();
  doc = null;
  leaveBook();
  for (const e of [ui.work, ui.workbar, ui.saveBtn, ui.saveAsBtn]) e.hidden = true;
  delete document.body.dataset.mode;
  ui.home.hidden = false;
  showName();
  drawRecent();
  assistant.refresh();
}
ui.homeBtn.onclick = goHome;

addEventListener('beforeunload', (e) => { if (doc?.dirty && !leaving) e.preventDefault(); });

/* ---------- Opening ---------- */

async function openSample(id) {
  const name = `${id}.md`;
  const r = await fetch(`samples/${name}`, { cache: 'no-cache' }).catch(() => null);
  if (!r?.ok) throw new Error(t('samples.failed'));
  const text = await r.text();
  closeDialogs();
  show({ name, text, source: { type: 'sample', id } });
  remember({ key: `sample:${id}`, type: 'sample', id, name });
}

function newDocument() {
  show({ name: `${t('doc.untitled')}.md`, source: { type: 'new' }, text: t('doc.template') }, { edit: true });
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

async function openFromCloud(provider, id, folder) {
  const f = await provider.open(id);
  if (f.text.includes('\0')) throw new Error(t('open.notText', { name: f.name }));
  closeDialogs();
  show({ name: f.name, text: f.text, source: { type: provider.id, id: f.id, rev: f.rev, folder: f.folder || folder } });
  remember({ key: `${provider.id}:${f.id}`, type: provider.id, id: f.id, name: f.name, folder: f.folder || folder });
}

async function openRecent(r) {
  if (r.type === 'url') { // asks about unsaved changes itself, once the link has answered
    notice(t('open.opening', { name: r.name }));
    await openFromLink(r.id);
    return notice('');
  }
  if (!mayLeave()) return;
  if (r.type === 'book') {
    notice(t('open.opening', { name: r.name }));
    await enterBook(await findBook(r.book));
    return notice('');
  }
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
  await openFromCloud(cloudById(r.type), r.id, r.folder);
  notice('');
}

// Recent entries as rows with a button to forget each; `again` redraws the list.
function recentRows(list, run, again) {
  return list.map((r) => {
    const drop = make('button', { type: 'button', className: 'quiet', textContent: '✕', onclick: () => { forget(r.key); again(); } });
    drop.setAttribute('aria-label', t('home.forget', { name: r.name }));
    return make('li', {}, fileButton(r.name, entryPlace(r), run(r)), drop);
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
  const isFolder = e.dataTransfer.items?.[0]?.webkitGetAsEntry?.()?.isDirectory;
  guard(async () => {
    if (!file || !mayLeave()) return;
    closeDialogs();
    const handle = await Promise.resolve(asking).catch(() => null);
    if (handle?.kind === 'directory') return startBook(await deviceFolder(handle), handle.name);
    if (isFolder) throw new Error(t('open.folder'));
    await (handle ? openHandle(handle) : openPlainFile(file));
  })();
});

/* ---------- Saving ---------- */

const output = () => doc.eol === '\r\n' ? doc.text.replace(/\n/g, '\r\n') : doc.text;

// Text typed while a save is on its way must still count as unsaved.
function saved(current, text, message, link) {
  if (doc === current) {
    if (current.text === text) {
      current.dirty = false;
      clearTimeout(draftTimer);
      dropDraft();
    } else changed(); // the draft now belongs to the saved file
    showName();
    if (!editing) nameBlocks(); // a file of one's own has no link to copy
  }
  notice(message, { link });
}

async function save() {
  const current = doc, text = doc.text, { source } = doc;
  if (current.failed) return;
  if (source.type === 'book') return saveChapter();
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
  const provider = cloudById(source.type);
  if (!provider) return chooseWhere('save');
  if (provider === github && !github.canSave) return askForToken();
  notice(t('save.savingTo', { place: provider.name }));
  let done;
  try {
    done = await provider.save(source.id, output(), source.rev);
  } catch (e) {
    if (!(e instanceof Conflict)) throw e;
    if (provider === github) return offerNewName(e);
    notice('');
    if (!confirm(t('save.replace', { problem: e.message }))) return notice(t('save.kept'), { kind: 'error' });
    done = await provider.save(source.id, output(), null);
  }
  source.rev = done.rev;
  saved(current, text, t('save.savedTo', { place: provider.name }), done.link);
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
  remember({ key, type: 'file', name: handle.name });
  if (current.source.type === 'book') return notice(t('book.copySaved', { name: handle.name }));
  current.source = { type: 'file', key };
  current.name = handle.name;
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
  savedAs(current, text, provider, f);
}
// A document moves to where it was saved; a chapter stays in its book, and the new file is a copy.
function savedAs(current, text, provider, f) {
  closeDialogs();
  remember({ key: `${provider.id}:${f.id}`, type: provider.id, id: f.id, name: f.name });
  if (current.source.type === 'book') return notice(t('book.copySaved', { name: f.name }), { link: f.link });
  current.source = { type: provider.id, id: f.id, rev: f.rev };
  current.name = f.name;
  saved(current, text, t('save.savedTo', { place: provider.name }), f.link);
}

/* Saving to GitHub */

// dir is the folder inside the repository, '' for its root
async function saveToGitHub(repo, branch, dir, name) {
  const current = doc, text = doc.text;
  const id = fileId(repo, branch, [dir, name.replace(/[\\/]/g, '-')].filter(Boolean).join('/'));
  ui.filesStatus.textContent = t('save.savingTo', { place: github.name });
  const there = current.source.id === id ? current.source.rev : await github.revision(id);
  if (there && current.source.id !== id && !confirm(t('github.exists', { name }))) { ui.filesStatus.textContent = ''; return; }
  savedAs(current, text, github, await github.save(id, output(), there));
}
function askForToken() {
  notice(t('github.saveNeedsToken'), { kind: 'error', action: t('bar.settings'), run: () => { notice(''); openSettings(); } });
}
// Someone else changed the file. Nothing is overwritten; the text can go beside it.
function offerNewName(e) {
  notice(e.message, { kind: 'error', action: t('github.newName'), run: () => {
    notice('');
    const from = doc.source.type === 'book' ? splitId(`${doc.source.book.id}/${doc.source.path}`.replace(':/', ':')) : splitId(doc.source.id);
    const dir = from.path.split('/').slice(0, -1).join('/');
    chooseWhere('save');
    ui.saveName.value = doc.name.replace(/(\.[^.]*)?$/, '-2$1');
    browseGitHub(dir, from);
    ui.saveName.focus();
  } });
}

ui.saveBtn.onclick = guard(save);
ui.saveAsBtn.onclick = () => chooseWhere('save');
addEventListener('keydown', (e) => {
  if (!doc || e.defaultPrevented) return;
  if (book && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'PageUp' || e.key === 'PageDown') && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    return turnPage(e.key === 'PageUp' ? -1 : 1);
  }
  if (isShortcut(e, 's')) {
    e.preventDefault();
    if (!document.querySelector('dialog[open]')) guard(save)();
  } else if (!doc.failed && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    if (editing) return finishEdit();
    const view = views.find((v) => v.el.contains(document.activeElement));
    if (view) startEdit(view);
  }
});

/* ---------- The Open / Save dialog ---------- */

let step = null; // runs something for the dialog: its errors belong there while it is open
function chooseWhere(mode) {
  const saving = mode === 'save', books = mode === 'book';
  listing++; // whatever an earlier dialog was waiting for is no longer wanted
  ui.files.dataset.mode = mode;
  ui.filesTitle.textContent = t(saving ? 'files.saveTo' : books ? 'book.openFrom' : 'files.openFrom');
  ui.nameRow.hidden = !saving;
  ui.urlForm.hidden = mode !== 'open';
  sayUrl('');
  drawLinks();
  if (saving) ui.saveName.value = doc.name;
  ui.filesStatus.textContent = books ? t('book.what') : '';
  ui.folderActs.hidden = true;
  ui.fileList.replaceChildren();
  step = (fn) => async () => {
    try { await fn(); } catch (e) {
      if (e?.name === 'AbortError') return;
      if (e instanceof NeedsSignIn || !ui.files.open) return report(e);
      ui.filesStatus.textContent = e.message;
    }
  };
  const place = (textContent, run) => make('button', { type: 'button', textContent, onclick: step(run) });
  // A place that is not set up yet leads to Settings.
  const cloud = (p, run, label = p.name) => place(p.connected ? label : t('files.setUp', { place: p.name }), () => {
    if (!p.connected) { ui.files.close(); return openSettings(p.id); }
    return run();
  });
  const [google, dropbox] = [providerById('google'), providerById('dropbox')];
  const mandolin = place('', () => mayLeave() && openMandolinBook());
  mandolin.hidden = true; // until its own title is read
  if (books) library().then((all) => { mandolin.textContent = all.find((b) => b.id === 'mandolin').title; mandolin.hidden = false; });
  ui.places.replaceChildren(...(books ? [
    place(t('book.deviceFolder'), () => mayLeave() && openDeviceBook()),
    cloud(google, pickDriveBook),
    cloud(dropbox, () => browseDropbox('')),
    cloud(github, () => browseGitHub()),
    place(t('book.example'), () => mayLeave() && openExampleBook()),
    mandolin,
  ] : [
    place(t('place.file'), () => saving ? saveToDevice(fileName()) : mayLeave() && openFromDevice()),
    ...providers.flatMap((p) => [cloud(p, () => saving ? saveToCloud(p, fileName()) : listCloud(p)),
      ...(!saving && p.pick && p.connected ? [place(p.pickLabel, () => pickFromCloud(p))] : [])]),
    cloud(github, () => browseGitHub()),
    ...(saving ? [] : [place(t('home.book'), () => chooseWhere('book')), place(t('home.samples'), () => { ui.files.close(); openSamples(); })]),
  ]));
  if (!ui.files.open) ui.files.showModal();
}
function fileName() {
  const n = ui.saveName.value.trim() || t('doc.untitled');
  return /\.[A-Za-z0-9]+$/.test(n) ? n : `${n}.md`;
}

// Shows one folder of a cloud, with the way up, its folders and, when opening, its files.
// acts are buttons for the folder itself.
async function browse({ place, heading, dir, list, go, openFile, acts = [], note }) {
  const turn = ++listing;
  const hadFocus = ui.fileList.contains(document.activeElement);
  ui.fileList.replaceChildren();
  ui.folderActs.hidden = true;
  ui.filesStatus.textContent = t('files.looking', { place });
  let all, problem;
  try { all = await list(dir); } catch (e) {
    if (!(e instanceof Missing)) throw e;
    all = []; // a folder that is not there yet can still be saved to
    problem = e.message;
  }
  if (turn !== listing) return;
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const folders = all.filter((f) => f.folder).sort(byName);
  const files = openFile ? all.filter((f) => !f.folder && isMarkdown(f.name)).sort(byName) : [];
  const inside = (name) => [dir, name].filter(Boolean).join('/');
  const row = (label, detail, run) => make('li', {}, fileButton(label, detail, step(run)));
  ui.filesStatus.textContent = [t('files.heading', { place: [heading, dir].filter(Boolean).join('/') }), problem, !problem && !folders.length && !files.length && openFile && t('files.emptyFolder'), note].filter(Boolean).join(' ');
  ui.folderActs.replaceChildren(...acts.map(({ label, run, primary }) => make('button', { type: 'button', textContent: label, className: primary ? 'primary' : '', onclick: step(run) })));
  ui.folderActs.hidden = !acts.length;
  ui.fileList.replaceChildren(
    ...(dir ? [row(t('files.up'), '↑', () => go(dir.split('/').slice(0, -1).join('/')))] : []),
    ...folders.map((f) => row(f.name, t('files.folder'), () => go(inside(f.name)))),
    ...files.map((f) => row(f.name, '', () => openFile(inside(f.name)))));
  if (hadFocus) ui.fileList.querySelector('button')?.focus();
}

// Opening, saving and choosing a book in the repository from Settings, or another one.
function browseGitHub(dir = github.settings.folder || '', { repo, branch } = github.settings) {
  const mode = ui.files.dataset.mode, saving = mode === 'save';
  if (saving && !github.canSave) {
    listing++;
    ui.fileList.replaceChildren();
    ui.filesStatus.textContent = t('github.saveNeedsToken');
    ui.folderActs.replaceChildren(make('button', { type: 'button', textContent: t('bar.settings'), onclick: () => { ui.files.close(); openSettings('github'); } }));
    ui.folderActs.hidden = false;
    return;
  }
  return browse({ place: github.name, heading: `${repo}`, dir,
    list: (d) => github.folder(repo, branch, d),
    go: (d) => browseGitHub(d, { repo, branch }),
    openFile: mode === 'open' ? async (path) => { if (mayLeave()) await openFromCloud(github, fileId(repo, branch, path)); } : null,
    note: github.canSave ? '' : t('github.readOnly'),
    acts: saving ? [{ label: t('github.saveHere'), primary: true, run: () => saveToGitHub(repo, branch, dir, fileName()) }]
      : [{ label: t('book.openThis'), primary: mode === 'book', run: () => openCloudBook({ type: 'github', id: fileId(repo, branch, dir) }, dir.split('/').pop() || repo.split('/')[1]) }],
  });
}
function browseDropbox(dir) {
  const box = providerById('dropbox');
  return browse({ place: box.name, heading: box.name, dir, list: (d) => box.folder(d), go: browseDropbox,
    acts: [{ label: t('book.openThis'), primary: true, run: () => openCloudBook({ type: 'dropbox', id: dir }, dir.split('/').pop() || box.name) }] });
}

let listing = 0;
async function listCloud(provider) {
  const turn = ++listing;
  ui.folderActs.hidden = true;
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
  await openFromCloud(provider, file.id, file.folder);
  notice('');
}

ui.openBtn.onclick = () => chooseWhere('open');
ui.home.addEventListener('click', guard(async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'open') return providers.some((p) => p.connected) ? chooseWhere('open') : openFromDevice();
  if (act === 'book') return chooseWhere('book');
  if (act === 'url') { chooseWhere('open'); return ui.url.focus(); }
  if (act === 'samples') return openSamples();
  if (act === 'new') return newDocument();
}));

/* ---------- Open from URL ---------- */

function sayUrl(text, kind = 'info') {
  ui.urlStatus.hidden = !text;
  ui.urlStatus.textContent = text;
  ui.urlStatus.dataset.kind = kind;
  announce(text, kind);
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
  announce(text, 'error');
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
  if (category === 'books') {
    drawLibrary();
    return;
  }
  ui.sampleList.replaceChildren(...samples.filter((s) => s.category === category).map(({ id, key }) => make('li', {},
    make('button', { type: 'button', className: 'piece', onclick: async () => {
      if (!mayLeave()) return;
      try { await openSample(id); } catch (e) { saySamples(e.message); }
    } },
    make('strong', { textContent: t(`s.${id}.title`) }), ' ',
    make('small', { textContent: `${t(`s.${id}.by`)} · ${t(`key.${key}`)}` }), ' ',
    make('span', { textContent: t(`s.${id}.note`) })))));
}
// The library's books, each with the title and language its own index gives. Read once; a failure is not remembered.
let shelf = null;
async function library() {
  const found = await (shelf ||= Promise.all(books.map(async ({ id, dir }) => {
    try {
      const b = await Book.open(await openFolder({ type: 'sample', id: dir }), 'index.md', id);
      return { id, dir, title: b.title, language: b.meta.language };
    } catch { return { id, dir, title: id, failed: true }; }
  })));
  if (found.some((b) => b.failed)) shelf = null;
  return found;
}
// The title stays as it is in the book; the name of the language is the interface's.
async function drawLibrary() {
  ui.sampleList.replaceChildren();
  ui.samplePanel.setAttribute('aria-busy', 'true');
  const found = await library();
  ui.samplePanel.removeAttribute('aria-busy');
  if (category !== 'books') return;
  ui.sampleList.replaceChildren(...found.map(({ dir, title, language: code }) => make('li', {},
    make('button', { type: 'button', className: 'piece book', onclick: async () => {
      if (!mayLeave()) return;
      try { await startBook(await openFolder({ type: 'sample', id: dir }), 'Notation'); } catch (e) { saySamples(e.message); }
    } },
    make('strong', { textContent: title, lang: languageCode(code) }), ' ',
    make('small', { textContent: languageName(code) })))));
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

/* ---------- Books ---------- */

// Opens a book again from what was kept of it. Only a click may ask for permission.
async function findBook(desc, ask = true) {
  const { index, bookName, ...folder } = desc;
  return Book.open(await openFolder(folder, ask), index, bookName);
}

async function openDeviceBook() {
  if (!window.showDirectoryPicker) {
    ui.folderPicker.value = '';
    return ui.folderPicker.click();
  }
  const handle = await showDirectoryPicker({ id: 'notation-book' });
  return startBook(await deviceFolder(handle), handle.name);
}
ui.folderPicker.onchange = guard(async () => {
  const files = [...ui.folderPicker.files];
  if (!files.length) return;
  const folder = pickedFolder(files);
  await startBook(folder, folder.name);
});
async function openCloudBook(desc, name) {
  if (mayLeave()) await startBook(await openFolder(desc), name);
}
const openExampleBook = async () => startBook(await openFolder({ type: 'sample', id: 'samples/book/' }), 'Notation');
const openMandolinBook = async () => startBook(await openFolder({ type: 'sample', id: 'samples/mandolin/' }), 'Notation');

// Google shows the app only files that were picked, so after the folder come its files.
async function pickDriveBook() {
  const drive = providerById('google');
  const turn = ++listing;
  ui.filesStatus.textContent = t('files.picker', { place: drive.name });
  const picked = await drive.pickFolder(() => turn === listing && ui.files.open && (ui.files.close(), true));
  if (!picked) return;
  const folder = await openFolder({ type: 'google', id: picked.id });
  const start = async () => { if (mayLeave()) { notice(''); await startBook(folder, picked.name); } };
  if ((await folder.list('')).some((f) => isMarkdown(f.name))) return start();
  notice(t('book.drivePick', { name: picked.name }), { action: t('book.chooseFiles'), run: guard(async () => {
    const files = await drive.pickFiles(picked.id, () => true);
    if (!files.length) return;
    folder.addPicked(files);
    await start();
  }) });
}

// Finds the index, asking when it is not clear which file that is.
async function startBook(folder, name, { path, ...where } = {}) {
  const { name: index, names } = await findIndex(folder);
  const begin = async (file) => {
    const opened = await Book.open(folder, file, name);
    closeDialogs();
    await enterBook(opened, path, where);
  };
  if (index) return begin(index);
  if (!names.length) throw new Error(t('book.noMarkdown', { name }));
  chooseWhere('book');
  ui.filesStatus.textContent = t('book.whichIndex');
  ui.fileList.replaceChildren(...names.map((n) => make('li', {}, fileButton(n, '', step(() => begin(n))))));
  ui.fileList.querySelector('button').focus();
}

async function enterBook(opened, path = opened.index, where) {
  book = opened;
  hideHits();
  ui.bookSearch.value = '';
  sidebar = narrow.matches ? false : choice('contents', true);
  remembered(opened);
  await openChapter(path, { entering: true, ...where });
}
function remembered(b) {
  openBooks.set(b.key, b);
  if (b.desc) remember({ key: b.key, type: 'book', name: b.title, book: b.desc });
}
// The browser's history can lead back into a book that was left.
const openBooks = new Map();
function leaveBook() {
  if (!book && !history.state?.book) return cleanAddress();
  book = null;
  drawBook();
  ui.doc.lang = '';
  history.replaceState({ n: placed }, '', address());
}

// Shows a chapter; a chapter that cannot be read shows why, in its place.
let turning = 0;
async function openChapter(path, { anchor = '', hit = null, entering = false, history: how = 'push', asked = false } = {}) {
  const here = doc?.source.type === 'book' && doc.source.path === path && !entering && !doc.failed;
  if (here) {
    if (narrow.matches) setSidebar(false);
    return arrive({ anchor, hit });
  }
  if (!asked && !entering && !mayLeave()) return;
  const turn = ++turning, from = book;
  let chapter, failed;
  try { chapter = await from.chapter(path); } catch (e) { failed = e; }
  if (turn !== turning || book !== from) return;
  if (!entering) notice(''); // it was about the last chapter
  if (narrow.matches) sidebar = false;
  const name = path.split('/').pop();
  show({ name, text: chapter?.text ?? '', failed, source: { type: 'book', book: from.desc, path, rev: chapter?.rev } });
  if (how !== 'none') placeInHistory(how);
  arrive({ anchor, hit });
}
function arrive({ anchor, hit }) {
  if (hit || anchor) finishEdit({ focus: false });
  if (hit) showHit(hit);
  else if (anchor) landOn(anchor);
}
function turnPage(by) {
  const to = book.neighbour(doc.source.path, by);
  if (to) return guard(openChapter)(to);
}
ui.prevBtn.onclick = () => turnPage(-1);
ui.nextBtn.onclick = () => turnPage(1);

// Chapter text that cannot be shown: the reason, and what can be done about it.
function showFailure() {
  const e = doc.failed, { path } = doc.source;
  const again = () => guard(openChapter)(path, { history: 'none' });
  const acts = [make('button', { type: 'button', textContent: t('score.again'), onclick: again })];
  if (e instanceof NeedsSignIn) acts.unshift(make('button', { type: 'button', className: 'primary', textContent: t('app.signInAgain'), onclick: guard(() => connect(e.provider)) }));
  if (book?.folder.addPicked && e instanceof Missing) {
    acts.unshift(make('button', { type: 'button', className: 'primary', textContent: t('book.chooseFiles'), onclick: guard(async () => {
      const files = await providerById('google').pickFiles(book.folder.desc.id, () => true);
      if (!files.length) return;
      book.folder.addPicked(files);
      remembered(book);
      await again();
    }) }));
  }
  const box = make('div', { className: 'failed', lang: language() },
    make('h1', { textContent: t('book.failed', { name: book?.titleOf(path) || doc.name }) }),
    make('p', { textContent: e.message || t('app.wrong') }), make('p', { className: 'hint', textContent: t('book.restWorks') }), make('p', { className: 'home-actions' }, ...acts));
  ui.doc.replaceChildren(box);
}

/* The sidebar */

let sidebar = true;
function setSidebar(open) {
  sidebar = open;
  if (!narrow.matches) keepChoice('contents', open);
  drawSidebar();
}
function drawSidebar() {
  ui.contents.hidden = !book || !sidebar;
  document.body.toggleAttribute('data-sidebar', Boolean(book && sidebar));
  ui.contentsBtn.setAttribute('aria-expanded', String(Boolean(sidebar)));
}
ui.contentsBtn.onclick = () => { setSidebar(!sidebar); if (sidebar && narrow.matches) ui.bookSearch.focus(); };
ui.contents.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  e.preventDefault(); // a search field would also empty itself
  if (ui.bookSearch.value) { ui.bookSearch.value = ''; hideHits(); ui.bookSearch.focus(); }
  else { if (narrow.matches) setSidebar(false); ui.contentsBtn.focus(); }
});

// What a book's front matter says of its language: a code fit for `lang`, and its name in the interface's language.
function languageCode(code) { return /^[a-z]{2,3}(-[a-z\d]+)*$/i.test(code || '') ? code : ''; }
function languageName(code) {
  try { if (languageCode(code)) return new Intl.DisplayNames(language(), { type: 'language' }).of(code); } catch { /* as written */ }
  return code || '';
}

function drawBook() {
  ui.workbar.hidden = ui.bookBar.hidden = ui.pager.hidden = !book;
  drawSidebar();
  if (!book || !doc) return;
  const here = doc.source.path;
  const { author, language: code } = book.meta;
  const known = languageCode(code), tongue = languageName(code);
  ui.doc.lang = ui.toc.lang = ui.bookTitle.lang = ui.hits.lang = known;
  ui.bookTitle.textContent = book.title;
  ui.bookBy.textContent = [author, tongue].filter(Boolean).join(' · ');
  ui.bookBy.hidden = !ui.bookBy.textContent;
  let marked = false;
  const link = (path, title, anchor) => {
    const b = make('button', { type: 'button', textContent: title, onclick: () => guard(openChapter)(path, { anchor }) });
    if (path === here && !marked) { b.setAttribute('aria-current', 'page'); marked = true; } // the first of several links to it
    return b;
  };
  const list = (entries) => make('ol', {}, ...entries.map((e) => make('li', {}, e.path ? link(e.path, e.title, e.anchor) : make('span', { textContent: e.title }), ...(e.children.length ? [list(e.children)] : []))));
  const first = make('li', {}, link(book.index, book.title));
  const tree = list(book.contents);
  tree.prepend(first);
  const top = ui.contents.scrollTop, focused = ui.toc.contains(document.activeElement);
  ui.toc.replaceChildren(tree);
  ui.contents.scrollTop = top;
  const current = ui.toc.querySelector('[aria-current]');
  if (focused) current?.focus({ preventScroll: true });
  if (current && !ui.contents.hidden) {
    const a = current.getBoundingClientRect(), b = ui.contents.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) ui.contents.scrollTop += a.top - b.top - b.height / 3;
  }
  const [prev, next] = [-1, 1].map((by) => book.neighbour(here, by));
  ui.prevBtn.disabled = !prev;
  ui.nextBtn.disabled = !next;
  const turn = (path, id, by) => {
    const b = make('button', { type: 'button', className: by < 0 ? 'prev' : 'next', onclick: () => turnPage(by) },
      make('small', { textContent: t(id) }), ' ', make('span', { textContent: book.titleOf(path), lang: known }));
    return b;
  };
  ui.pager.replaceChildren(...(prev ? [turn(prev, 'book.prev', -1)] : []), ...(next ? [turn(next, 'book.next', 1)] : []));
}

/* Links and pictures inside a chapter */

const bookLinks = new WeakMap(); // <a> -> where it leads
function adoptLinks(fragment) {
  const from = doc.source.path;
  for (const a of fragment.querySelectorAll('a[href]')) {
    const to = resolveLink(from, a.getAttribute('href'));
    if (!to || to.kind === 'anchor') continue;
    bookLinks.set(a, to);
    a.removeAttribute('target');
    a.title ||= to.path || '';
    a.href = '#'; // the address in the text means nothing to the browser
  }
  for (const img of fragment.querySelectorAll('img[src]')) {
    const to = resolveLink(from, img.getAttribute('src'));
    if (!to || !to.path) continue;
    img.removeAttribute('src');
    img.dataset.path = to.path; // so that a changed address counts as a change
    picture(book, to.path).then((url) => { img.src = url; }, () => { img.alt ||= to.path; img.src = 'data:,'; });
  }
}
function picture(from, path) {
  from.pictures ||= new Map();
  if (!from.pictures.has(path)) {
    const url = from.folder.blob(path).then((b) => URL.createObjectURL(b.type || !/\.svg$/i.test(path) ? b : b.slice(0, b.size, 'image/svg+xml')));
    url.catch(() => from.pictures.delete(path));
    from.pictures.set(path, url);
  }
  return from.pictures.get(path);
}

function followLink(to) {
  if (to.kind === 'chapter') return guard(openChapter)(to.path, { anchor: to.anchor });
  if (to.kind === 'outside') return notice(t('book.outside'), { kind: 'error' });
  const page = book.folder.page?.(to.path);
  if (page) return window.open(page, '_blank', 'noopener,noreferrer');
  const tab = window.open('', '_blank'); // now, while the click still allows it
  if (tab) tab.opener = null;
  book.folder.blob(to.path).then((b) => showFile(b, to.path, tab)).catch((e) => { tab?.close(); report(e); });
}
// A single file opened from Drive becomes a book with its folder once a link in it is followed:
// that finds the other files, and brings Back and the contents.
const inDrive = () => !book && doc?.source.type === 'google';
function adoptDriveLinks(fragment) {
  for (const a of fragment.querySelectorAll('a[href]')) {
    const to = resolveLink(doc.name, a.getAttribute('href'));
    if (to?.kind !== 'chapter') continue;
    bookLinks.set(a, to);
    a.removeAttribute('target');
    a.title ||= to.path;
    a.href = '#';
  }
}
let joining = false;
async function followFromDrive(to) {
  if (joining) return;
  joining = true;
  try {
    const current = doc, { id, folder } = doc.source;
    const opened = await Book.open(await openFolder({ type: 'google', id: folder || '', file: { id, name: doc.name } }), doc.name, doc.name);
    if (doc !== current || book) return; // something else was opened meanwhile
    doc.source = { type: 'book', book: opened.desc, path: doc.name, rev: doc.source.rev };
    book = opened;
    sidebar = narrow.matches ? false : choice('contents', true);
    remembered(book);
    showName();
    drawBook();
    placeInHistory('push');
    render();
  } finally { joining = false; }
  followLink(to);
}

// A file from someone's folder opens with this site's address, so only kinds that
// cannot run scripts are shown; the rest are downloaded.
const SHOWN = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', pdf: 'application/pdf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
  txt: 'text/plain;charset=utf-8', abc: 'text/plain;charset=utf-8', csv: 'text/plain;charset=utf-8' };
function showFile(blob, path, tab) {
  const name = path.split('/').pop(), type = SHOWN[name.split('.').pop().toLowerCase()];
  const url = URL.createObjectURL(new Blob([blob], { type: type || 'application/octet-stream' }));
  setTimeout(() => URL.revokeObjectURL(url), 600000);
  if (type && tab) { tab.location = url; return; }
  tab?.close();
  const a = make('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  notice(t('book.downloaded', { name }));
}

/* Saving a chapter */

async function saveChapter() {
  const current = doc, text = doc.text, { source } = doc;
  if (!book) {
    if (!source.book) return chooseWhere('save');
    await rejoinBook(source.book, true);
    if (!book) return;
  }
  const { folder } = book, from = book;
  if (folder.readOnly) return chooseWhere('save');
  if (source.book.type === 'github' && !github.canSave) return askForToken();
  const place = placeName(source.book);
  notice(t('save.savingTo', { place }));
  let done;
  try {
    done = await folder.write(source.path, output(), source.rev);
  } catch (e) {
    if (!(e instanceof Conflict)) throw e;
    from.chapters.delete(source.path); // the next visit reads what is there now
    if (source.book.type === 'github') return offerNewName(e);
    notice('');
    if (!confirm(t('save.replace', { problem: e.message }))) return notice(t('save.kept'), { kind: 'error' });
    done = await folder.write(source.path, output(), null);
  }
  source.rev = done.rev;
  from.chapters.set(source.path, { ...done, text });
  if (source.path === from.index) { // its links may have changed
    from.update();
    remembered(from);
    if (book === from) drawBook();
  }
  saved(current, text, t('save.savedTo', { place }), done.link);
}

/* Links to share: ?book=<id in samples.js>, with &file=<chapter>, or ?sample=<id>, or ?url=<encoded address of a file>; then #<place> */

const withoutSlash = (s) => s?.trim().replace(/\/+$/, '');
// What the address asks for. A slash at the end, from pasting, is not part of it.
function sharedLink() {
  const asked = new URLSearchParams(location.search);
  let anchor = location.hash.slice(1);
  try { anchor = decodeURIComponent(anchor); } catch { /* use as written */ }
  const entry = books.find((b) => b.id === withoutSlash(asked.get('book')));
  const sample = samples.find((s) => s.id === withoutSlash(asked.get('sample')))?.id;
  const url = asked.get('url')?.trim().replace(/(\.(md|markdown|mdown|txt))\/+$/i, '$1');
  if (entry) {
    const to = resolveLink('', withoutSlash(asked.get('file')) || '');
    return { dir: entry.dir, path: to?.kind === 'chapter' ? to.path : undefined, anchor };
  }
  return sample ? { sample, anchor } : url ? { url, anchor } : null;
}
// Is this link's document the one that is open?
function isShown(link) {
  if (link?.sample) return doc?.source.type === 'sample' && doc.source.id === link.sample;
  if (!link?.url || doc?.source.type !== 'url') return false;
  try { return parseLink(link.url).href === doc.source.id; } catch { return false; }
}
async function openShared({ dir, path, sample, url, anchor }) {
  if (dir) return mayLeave() && startBook(await openFolder({ type: 'sample', id: dir }), 'Notation', { path, anchor });
  if (sample) { if (!mayLeave()) return; await openSample(sample); } else {
    notice(t('url.reading', { host: parseLink(url).host }));
    await openFromLink(url);
    notice('');
  }
  if (isShown({ sample, url })) arrive({ anchor });
}
// Where anyone can open what is open now, as a URL, or null: a book or a sample of the library, or a followed link.
// What is on someone's device or in their cloud has no such place.
function publicAddress() {
  const { type, id, path, book: desc } = doc?.source || {}, url = new URL(location.pathname, location.origin);
  const entry = type === 'book' && desc?.type === 'sample' && books.find((b) => b.dir === desc.id);
  if (entry) { url.searchParams.set('book', entry.id); url.searchParams.set('file', path); }
  else if (type === 'sample' && samples.some((s) => s.id === id)) url.searchParams.set('sample', id);
  else if (type === 'url') url.searchParams.set('url', id);
  else return null;
  return url;
}
// The address for what is open now: a book of the library by its id, with the chapter, or the link that was followed here.
function address() {
  const url = new URL(location.href), asked = url.searchParams;
  const desc = book?.desc, id = desc?.type === 'sample' && books.find((b) => b.dir === desc.id)?.id;
  for (const key of ['url', 'sample']) if (asked.has(key) && (book || !isShown(sharedLink()))) asked.delete(key);
  if (id) asked.set('book', id); else asked.delete('book');
  if (id && doc?.source.path && doc.source.path !== book.index) asked.set('file', doc.source.path); else asked.delete('file');
  if (!/[#&]state=/.test(url.hash)) url.hash = ''; // it was for arriving; a sign-in on its way back is left alone
  return url.href;
}
function cleanAddress() {
  const now = address();
  if (now !== location.href) history.replaceState(history.state, '', now);
}

/* Back and forward */

// Every chapter is a place in the browser's history: { n, book, path }, n counting up.
let placed = history.state?.n || 0;
function placeInHistory(how) {
  if (how === 'push') placed++;
  history.scrollRestoration = 'manual';
  history[how === 'push' ? 'pushState' : 'replaceState']({ n: placed, book: book.key, path: doc.source.path, desc: book.desc }, '', address());
}
let settle = null; // set while the page puts the history back itself
addEventListener('popstate', guard(async (e) => {
  if (settle) { const done = settle; settle = null; return done(); }
  // A link to another place in what is open already, pasted into the address bar.
  const same = !e.state && doc && location.hash && sharedLink();
  if (same && (same.dir ? book?.desc?.id === same.dir && doc.source.path === (same.path || book.index) : isShown(same))) {
    placed++;
    if (book) placeInHistory('replace'); else history.replaceState({ n: placed }, '', address());
    return arrive(same);
  }
  const to = e.state, n = to?.n || 0;
  if (!to?.book) {
    if (!book) { placed = n; return cleanAddress(); }
    if (!mayLeave()) return stay(n);
    placed = n;
    doc.dirty = false; // just asked
    return goHome();
  }
  if (!mayLeave()) return stay(n);
  placed = n;
  closeDialogs();
  await returnToBook(to);
}));
const stay = (n) => new Promise((yes) => { settle = yes; history.go(placed - n); });
async function returnToBook({ book: key, path, desc }, ask = true) {
  const known = book?.key === key ? book : openBooks.get(key);
  const opened = known || (desc && await findBook(desc, ask));
  if (!opened) { if (book) goHome(); return; }
  if (opened === book) return openChapter(path, { history: 'none', asked: true });
  return enterBook(opened, path, { history: 'none' });
}

// A chapter that was put aside, for a reload or a sign-in, finds its book again.
async function rejoinBook(desc, ask = false) {
  if (!desc || book || doc?.source.type !== 'book') return;
  try {
    const found = await findBook(desc, ask);
    if (book || doc?.source.type !== 'book') return;
    book = found;
  } catch (e) {
    if (ask) throw e;
    return askForBook(desc);
  }
  sidebar = narrow.matches ? false : choice('contents', true);
  remembered(book);
  showName();
  drawBook();
  placeInHistory('push');
  render();
}
function askForBook(desc) {
  notice(t('book.restored', { name: doc.name }), { action: t('book.reopen'), run: guard(async () => { notice(''); await rejoinBook(desc, true); }) });
}

/* Search */

const FEW = 200;
let searching = 0, searchTimer = null;
function hideHits() {
  clearTimeout(searchTimer);
  searching++;
  ui.hits.hidden = ui.searchStatus.hidden = true;
  ui.hits.replaceChildren();
  ui.toc.hidden = false;
}
ui.bookSearch.addEventListener('input', () => {
  clearTimeout(searchTimer);
  if (ui.bookSearch.value.trim().length < 2) return hideHits();
  searchTimer = setTimeout(guard(searchBook), 300);
});
ui.bookSearch.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && ui.bookSearch.value.trim().length > 1) { e.preventDefault(); clearTimeout(searchTimer); guard(searchBook)(); }
});
async function searchBook() {
  const turn = ++searching, from = book;
  ui.toc.hidden = true;
  ui.hits.hidden = ui.searchStatus.hidden = false;
  ui.hits.replaceChildren();
  ui.searchStatus.textContent = t('book.searching');
  const unsaved = doc.failed ? null : { path: doc.source.path, text: doc.text };
  await from.search(ui.bookSearch.value, unsaved, ({ hits, failed, done, all }) => {
    if (turn !== searching || book !== from) return false;
    const over = done === all;
    ui.searchStatus.textContent = [
      over ? hits.length ? t('book.found', { hits: number(hits.length), chapters: number(new Set(hits.map((h) => h.path)).size) }) : t('book.nothing') : t('book.searched', { done: number(done), all: number(all) }),
      over && hits.length > FEW && t('book.firstOnly', { few: number(FEW) }),
      over && failed.length && t('book.unread', { names: failed.map((p) => from.titleOf(p)).join(', ') })].filter(Boolean).join(' ');
    // Redrawn only at the end once someone is moving through the list.
    if (over || !ui.hits.contains(document.activeElement)) ui.hits.replaceChildren(...hits.slice(0, FEW).map(hitRow));
    return true;
  });
}
function hitRow(hit) {
  const before = hit.text.slice(0, hit.start).trimStart();
  const cut = before.length > 40 ? `…${before.slice(-36)}` : before;
  const after = hit.text.slice(hit.start + hit.length).trimEnd();
  return make('li', {}, make('button', { type: 'button', onclick: () => guard(openChapter)(hit.path, { hit }) },
    make('strong', { textContent: book.titleOf(hit.path) }), ' ',
    make('span', {}, cut, make('mark', { textContent: hit.text.slice(hit.start, hit.start + hit.length) }), after.length > 90 ? `${after.slice(0, 86)}…` : after)));
}

// Brings a hit on screen.
function showHit(hit) {
  const spot = spotOf(hit);
  if (!spot) return;
  spot.element.tabIndex = -1;
  spot.element.focus({ preventScroll: true });
  spot.element.scrollIntoView({ block: 'center' });
  if (spot.range) { const s = getSelection(); s.removeAllRanges(); s.addRange(spot.range); }
}
// Where a line of the source ended up in the rendered chapter.
function spotOf(hit) {
  const lines = doc.text.split('\n');
  const fence = findAbcFences(doc.text).findIndex((f) => hit.line >= f.first - 1 && hit.line <= f.end);
  if (fence >= 0) { const slot = slots.find((s) => s.fence === fence); return slot && { element: slot.el }; }
  const squeeze = (s) => s.replace(/\s+/g, ' ').trim();
  const said = (line) => { const d = document.createElement('div'); d.append(window.DOMPurify.sanitize(markdown.parse(line.replace(/^(\s|>)+/, '').replaceAll('|', ' ')), { RETURN_DOM_FRAGMENT: true })); return squeeze(d.textContent); };
  const wanted = said(lines[hit.line]), word = squeeze(hit.text.slice(hit.start, hit.start + hit.length)).toLowerCase();
  const blocks = [...ui.doc.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, td, th, tr, pre, dt, dd, summary')].filter((e) => !e.closest('.score'));
  const inner = (list) => list.filter((e) => !list.some((o) => o !== e && e.contains(o)));
  // The same words can stand in several lines: take the one with the same number.
  const same = lines.slice(0, hit.line).filter((l) => l === lines[hit.line]).length;
  const exact = wanted ? inner(blocks.filter((e) => squeeze(e.textContent).includes(wanted))) : [];
  const loose = exact.length ? exact : inner(blocks.filter((e) => squeeze(e.textContent).toLowerCase().includes(word)));
  const element = loose[Math.min(same, loose.length - 1)];
  if (!element) return null;
  const nth = lines[hit.line].slice(0, hit.start).toLowerCase().split(word).length - 1;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT), places = [];
  for (let n; (n = walker.nextNode()); ) {
    for (let at = -1; (at = n.nodeValue.toLowerCase().indexOf(word, at + 1)) >= 0; ) places.push([n, at]);
  }
  const found = places[Math.min(nth, places.length - 1)];
  if (!found) return { element };
  const range = document.createRange();
  range.setStart(found[0], found[1]);
  range.setEnd(found[0], Math.min(found[0].nodeValue.length, found[1] + word.length));
  return { element, range };
}

/* ---------- Settings ---------- */

function openSettings(place) {
  drawSettings();
  if (!ui.settings.open) ui.settings.showModal();
  if (place === 'github') ui.githubBox.querySelector('input').focus();
}
ui.settingsBtn.onclick = () => openSettings();
ui.redirect.value = redirectUri;
ui.copyBtn.onclick = async () => {
  try { await navigator.clipboard.writeText(redirectUri); } catch { ui.redirect.select(); document.execCommand('copy'); }
  ui.copyBtn.textContent = t('set.copied');
  setTimeout(() => { ui.copyBtn.textContent = t('set.copy'); }, 1500);
};

ui.soundSet.onchange = (e) => { keepChoice('sound', e.target.value); changeSounds(); };

function drawSettings() {
  for (const input of ui.soundSet.querySelectorAll('input')) input.checked = input.value === soundSet();
  drawGitHubSettings();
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

function drawGitHubSettings() {
  const now = github.settings;
  const field = (id, value, props = {}) => {
    const input = make('input', { type: 'text', value: value || '', autocomplete: 'off', spellcheck: false, autocapitalize: 'off', ...props });
    return [input, make('label', { className: 'field' }, `${t(`github.${id}`)} `, input)];
  };
  const [token, tokenField] = field('token', now.token, { type: 'password', autocomplete: 'new-password', placeholder: 'github_pat_…' });
  const [repo, repoField] = field('repo', now.repo, { placeholder: t('github.repoExample') });
  const [branch, branchField] = field('branch', now.branch || 'main');
  const [folder, folderField] = field('folder', now.folder, { placeholder: t('github.folderExample') });
  const status = make('p', { className: 'account' });
  status.setAttribute('role', 'status');
  const go = make('button', { type: 'submit', className: 'primary', textContent: t('set.connect') });
  go.setAttribute('aria-label', `${t('set.connect')}: ${github.name}`);
  const forgetBtn = make('button', { type: 'button', textContent: t('github.forget') });
  const refresh = (extra = '') => {
    const s = github.settings;
    status.dataset.kind = 'info';
    status.textContent = [!s.repo ? t('set.notConnected') : s.token ? t('github.connectedTo', s) : t('github.publicOnly', s), extra].filter(Boolean).join(' ');
    forgetBtn.hidden = !s.token;
  };
  forgetBtn.onclick = () => { github.forget(); token.value = ''; refresh(); token.focus(); };
  refresh();
  const steps = make('ol');
  steps.innerHTML = [1, 2, 3, 4, 5].map((n) => `<li>${t(`github.step${n}`)}</li>`).join(''); // fixed text from i18n.js
  for (const a of steps.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  const form = make('form', { className: 'provider', onsubmit: async (e) => {
    e.preventDefault();
    go.disabled = true;
    status.textContent = t('github.checking');
    try {
      const { folderFound } = await github.connect({ token: token.value, repo: repo.value, branch: branch.value, folder: folder.value });
      for (const [input, key] of [[repo, 'repo'], [branch, 'branch'], [folder, 'folder']]) input.value = github.settings[key];
      refresh(folderFound ? '' : t('github.newFolder', { folder: github.settings.folder }));
    } catch (err) {
      status.dataset.kind = 'error';
      status.textContent = err.message;
    }
    go.disabled = false;
  } }, make('h3', { textContent: github.name }), make('p', { className: 'hint', textContent: t('github.note') }),
  repoField, branchField, folderField, tokenField,
  make('div', { className: 'connect' }, status, forgetBtn, go),
  make('details', {}, make('summary', { textContent: t('github.howTo') }), steps));
  ui.githubBox.replaceChildren(form);
}

// Signing in leaves this page, so the open document is put aside and restored.
async function connect(provider) {
  if (doc) {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ ...doc, failed: Boolean(doc.failed) })); } catch {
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
new ResizeObserver(() => document.documentElement.style.setProperty('--bar', getComputedStyle(bar).position === 'sticky' ? `${bar.offsetHeight}px` : '0px')).observe(bar);
$('skip').onclick = (e) => {
  e.preventDefault();
  const to = !doc ? ui.home : ui.doc;
  if (to === ui.home) to.tabIndex = -1;
  to.focus();
};

/* ---------- Assistant ---------- */

// “At the cursor” is where the caret is in the block being edited; without one it means at the end.
const assistant = setUpAssistant({
  doc() {
    if (!doc || doc.failed) return null;
    const at = editing?.rich?.caretEnd(richArea.caret()); // in rich text: after the paragraph with the caret
    const { selectionStart: from, selectionEnd: to } = at === undefined ? ui.editor : { selectionStart: at, selectionEnd: at }, end = doc.text.length, base = editing ? editing.pre.length + editing.lead.length : 0;
    return { text: doc.text, from: editing ? base + from : end, to: editing ? base + to : end };
  },
  put(from, to, text) {
    const base = editing ? editing.pre.length + editing.lead.length : 0;
    if (editing && from >= base && to <= base + ui.editor.value.length) { if (editing.rich) setView(false); return commands.replace(from - base, to - base, text); }
    finishEdit({ focus: false });
    change(doc.text.slice(0, from) + text + doc.text.slice(to), from);
  },
  open(text) {
    if (!mayLeave()) return false;
    const title = text.match(/^#\s+(.+)$/m)?.[1].replace(/[\\/:*?"<>|#`]/g, '').trim().slice(0, 60);
    show({ name: `${title || t('doc.untitled')}.md`, source: { type: 'new' }, text });
    changed();
    return true;
  },
  render: showMarkdown,
});
// Markdown outside the document, with its music drawn but not playable.
function showMarkdown(text, box) {
  const fragment = parse(text, { apart: true });
  for (const e of fragment.querySelectorAll('[id]')) e.removeAttribute('id'); // they may be in the document too
  for (const a of fragment.querySelectorAll('a[href]:not([target])')) a.removeAttribute('href');
  for (const img of fragment.querySelectorAll('img')) img.replaceWith(img.alt); // an answer may not make the page call anyone
  const places = [...fragment.querySelectorAll('div[data-abc]')].filter((e) => e.dataset.abc.startsWith(`${nonce}-`)), texts = [...fenceTexts];
  box.replaceChildren(fragment);
  places.forEach((place, i) => {
    for (const abc of splitTunes(texts[i])) {
      const staff = make('div', { className: 'staff' });
      place.append(staff);
      try { window.ABCJS.renderAbc(staff, abc, { responsive: 'resize', foregroundColor: 'currentColor', afterParsing: showPartNames, staffwidth: 420, paddingleft: 0, paddingright: 0, wrap: { minSpacing: 1.5, maxSpacing: 2.6, preferredMeasuresPerLine: 3 } }); } catch { staff.replaceWith(make('pre', { textContent: abc })); }
    }
  });
}

/* ---------- Language ---------- */

ui.language.append(...Object.entries(languages).map(([code, name]) => make('option', { value: code, textContent: name, lang: code })));
ui.language.value = language();
ui.language.onchange = () => setLanguage(ui.language.value);
onLanguage(() => {
  notice(''); // whatever it said is in the other language
  showName();
  showCounts();
  drawBook();
  if (doc?.failed) showFailure();
  drawRecent();
  for (const s of slots) for (const c of s.cards) c?.relabel();
  nameBlocks();
  sayWhy();
  for (const e of ui.doc.querySelectorAll('.score.bad')) { e.lang = language(); e.firstElementChild.textContent = t('doc.badBlock'); }
});
translate();

/* ---------- Start ---------- */

async function start() {
  drawRecent();
  const back = /[?&#]state=/.test(location.search + location.hash);
  // After a reload the chapter or document that was open comes first, and the link only if it asks for another.
  const link = back || history.state?.book ? null : sharedLink();
  const aside = sessionStorage.getItem(DRAFT);
  sessionStorage.removeItem(DRAFT);
  const left = await claimDraft({ others: !link }); // work left in another tab waits for a visit without a link
  const draft = aside ? JSON.parse(aside) : left && { ...left, dirty: true };
  // A chapter that could not be read has no text to put back: it is opened again once signed in.
  const retry = draft?.failed ? draft.source : null;
  if (draft && !retry && !doc) {
    const { dirty, eol, warned, ...kept } = draft;
    const from = kept.source.type === 'book' ? kept.source.book : null;
    // Straight away if it can be had without asking, otherwise when the person presses the button.
    if (from && !back) book = await findBook(from, false).catch(() => null);
    show(kept);
    doc.eol = eol;
    if (dirty) { changed(); keepDraftNow(); }
    if (book) { remembered(book); placeInHistory('replace'); }
    if (from && !book && !back) askForBook(from);
    else if (!aside) notice(t('doc.restored', { name: doc.name }));
  } else if (!doc && history.state?.book && !back) {
    await returnToBook(history.state, false).catch(() => history.replaceState(null, '', address()));
  }
  if (link && !isShown(link)) return openShared(link);
  if (link?.anchor) arrive(link);
  if (!back) return;
  const provider = await finishSignIn().finally(() => rejoinBook(doc?.source.book));
  if (retry?.book && !doc) await enterBook(await findBook(retry.book, false), retry.path);
  if (provider) notice(t('set.connectedTo', { place: provider.name }));
}
guard(start)();
