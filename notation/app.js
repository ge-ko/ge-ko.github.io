import { findAbcFences, replaceFence, splitTunes } from './abc.js';
import { ScoreCard } from './score.js';
import { providers, providerById, finishSignIn, redirectUri, NeedsSignIn, Conflict } from './providers.js';
import { recents, remember, forget, getFile, putFile, keyForHandle } from './store.js';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(['homeBtn', 'docName', 'openBtn', 'editBtn', 'saveBtn', 'saveAsBtn', 'settingsBtn', 'notice', 'noticeAct',
  'noticeClose', 'home', 'recent', 'editor', 'doc', 'drop', 'picker', 'files', 'filesTitle', 'nameRow', 'saveName', 'places', 'filesStatus',
  'fileList', 'settings', 'redirect', 'copyBtn', 'providers'].map((id) => [id, $(id)]));
const DRAFT = 'notation.draft';

// { name, text, eol, dirty, source: { type, id, rev, key } }
// type: file (with a handle) | copy (kept in this browser) | google | dropbox | sample | new
let doc = null;
let cards = [];
let leaving = false;

const PLACES = { file: 'This device', copy: 'Copy kept in this browser', sample: 'Sample' };
const placeName = (type) => PLACES[type] || providerById(type)?.name || type;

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
    notice(e.message, { kind: 'error', action: 'Sign in again', run: () => connect(e.provider) });
    return;
  }
  notice(e?.message || 'Something went wrong.', { kind: 'error' });
}
const guard = (fn) => (...args) => Promise.resolve().then(() => fn(...args)).catch(report);
function closeDialogs() { for (const d of [ui.files, ui.settings]) if (d.open) d.close(); }

/* ---------- Markdown ---------- */

const { Marked } = window.marked;
let fenceCount = 0;
let slugs = new Set();
const markdown = new Marked({
  gfm: true,
  renderer: {
    code({ text, lang }) {
      if (/^abc(\s|$)/i.test(lang || '')) return `<div data-abc="${fenceCount++}"></div>`;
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

function render() {
  for (const c of cards) c.destroy();
  cards = [];
  fenceCount = 0;
  slugs = new Set();
  const fragment = window.DOMPurify.sanitize(markdown.parse(doc.text), {
    RETURN_DOM_FRAGMENT: true, SANITIZE_NAMED_PROPS: true,
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'dialog'], FORBID_ATTR: ['style'],
  });
  for (const a of fragment.querySelectorAll('a[href]')) {
    if (!a.getAttribute('href').startsWith('#')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  }
  for (const t of fragment.querySelectorAll('table')) {
    const box = make('div', { className: 'table' });
    t.replaceWith(box);
    box.append(t);
  }
  const slots = [...fragment.querySelectorAll('div[data-abc]')];
  ui.doc.replaceChildren(fragment);

  const fences = findAbcFences(doc.text);
  slots.forEach((slot, n) => {
    const fence = fences[n];
    if (!fence) return;
    const tunes = splitTunes(fence.content);
    tunes.forEach((abc, i) => {
      const holder = make('div');
      slot.append(holder);
      try {
        const card = new ScoreCard(abc, {
          onChange(next) {
            tunes[i] = next;
            doc.text = replaceFence(doc.text, n, tunes.join(''));
            markDirty();
          },
        });
        cards.push(card);
        holder.replaceWith(card.el);
        card.draw(); // now that it has a width
      } catch (e) {
        console.warn('ABC block could not be drawn', e);
        holder.replaceWith(make('div', { className: 'score' },
          make('p', { className: 'status', textContent: 'This ABC block could not be drawn. Its text is below.' }), make('pre', { textContent: abc })));
      }
    });
  });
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
  doc = { dirty: false, eol, ...next, text: next.text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n') };
  ui.home.hidden = true;
  for (const b of [ui.editBtn, ui.saveBtn, ui.saveAsBtn]) b.hidden = false;
  setEditing(edit);
  showName();
  scrollTo(0, 0);
}

function showName() {
  ui.docName.textContent = doc ? `${doc.dirty ? '• ' : ''}${doc.name}` : '';
  ui.docName.title = doc ? `${doc.name} (${placeName(doc.source.type)})${doc.dirty ? ', not saved' : ''}` : '';
  document.title = doc ? `${doc.name} – Notation` : 'Notation';
}
function markDirty() { doc.dirty = true; showName(); }

function setEditing(on) {
  ui.editBtn.setAttribute('aria-pressed', String(on));
  ui.editBtn.textContent = on ? 'Done' : 'Edit';
  ui.editor.hidden = !on;
  ui.doc.hidden = on;
  if (on) {
    for (const c of cards) c.pause();
    ui.editor.value = doc.text;
  } else render();
}
ui.editBtn.onclick = () => setEditing(ui.editor.hidden);
ui.editor.oninput = () => { doc.text = ui.editor.value; if (!doc.dirty) markDirty(); };

const mayLeave = () => !doc?.dirty || confirm(`“${doc.name}” has changes that are not saved. Leave it anyway?`);

function goHome() {
  if (!mayLeave()) return;
  for (const c of cards) c.destroy();
  cards = [];
  doc = null;
  ui.doc.replaceChildren();
  ui.doc.hidden = ui.editor.hidden = true;
  for (const b of [ui.editBtn, ui.saveBtn, ui.saveAsBtn]) b.hidden = true;
  ui.home.hidden = false;
  showName();
  drawRecent();
}
ui.homeBtn.onclick = goHome;

addEventListener('beforeunload', (e) => { if (doc?.dirty && !leaving) e.preventDefault(); });

/* ---------- Opening ---------- */

async function openSample() {
  const r = await fetch('sample.md').catch(() => null);
  if (!r?.ok) throw new Error('The sample could not be loaded. Check the connection.');
  show({ name: 'sample.md', text: await r.text(), source: { type: 'sample' } });
  remember({ key: 'sample', type: 'sample', name: 'sample.md' });
}

function newDocument() {
  show({ name: 'untitled.md', source: { type: 'new' },
    text: '# Untitled\n\n```abc\nX:1\nT:A scale\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\nC D E F | G A B c |]\n```\n' }, { edit: true });
}

async function readText(file) {
  if (file.size > 5e6) throw new Error(`“${file.name}” is larger than 5 MB, so it was not opened.`);
  const text = await file.text();
  if (text.includes('\0')) throw new Error(`“${file.name}” is not a text file.`);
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
  if (f.text.includes('\0')) throw new Error(`“${f.name}” is not a text file.`);
  closeDialogs();
  show({ name: f.name, text: f.text, source: { type: provider.id, id: f.id, rev: f.rev } });
  remember({ key: `${provider.id}:${f.id}`, type: provider.id, id: f.id, name: f.name });
}

async function openRecent(r) {
  if (!mayLeave()) return;
  if (r.type === 'sample') return openSample();
  if (r.type === 'file') {
    const kept = await getFile(r.key);
    if (!kept?.handle) throw new Error(`This browser no longer has access to “${r.name}”. Open it again with Open.`);
    if (await kept.handle.requestPermission({ mode: 'read' }) !== 'granted') throw new Error(`Permission to read “${r.name}” was not given.`);
    return openHandle(kept.handle, r.key).catch((e) => {
      throw e.name === 'NotFoundError' ? new Error(`“${r.name}” has been moved or deleted.`) : e;
    });
  }
  if (r.type === 'copy') {
    const kept = await getFile(r.key);
    if (kept?.text === undefined) throw new Error(`The copy of “${r.name}” is gone from this browser.`);
    show({ name: r.name, text: kept.text, source: { type: 'copy', key: r.key } });
    return remember(r);
  }
  notice(`Opening “${r.name}”…`);
  await openFromCloud(providerById(r.type), r.id);
  notice('');
}

function drawRecent() {
  const list = recents();
  ui.recent.replaceChildren(...(list.length ? list.map((r) => {
    const drop = make('button', { type: 'button', className: 'quiet', textContent: '✕', onclick: () => { forget(r.key); drawRecent(); } });
    drop.setAttribute('aria-label', `Remove ${r.name} from the list`);
    return make('li', {}, fileButton(r.name, placeName(r.type), guard(() => openRecent(r))), drop);
  }) : [make('li', { className: 'hint', textContent: 'Documents you open will be listed here.' })]));
}
function fileButton(name, detail, onclick) {
  return make('button', { type: 'button', className: 'file', onclick }, make('span', { textContent: name }), make('small', { textContent: detail }));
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
    if (handle?.kind === 'directory') throw new Error('That is a folder. Drop a single Markdown file.');
    await (handle ? openHandle(handle) : openPlainFile(file));
  })();
});

/* ---------- Saving ---------- */

const output = () => doc.eol === '\r\n' ? doc.text.replace(/\n/g, '\r\n') : doc.text;

// Text typed while a save is on its way must still count as unsaved.
function saved(current, text, message) {
  if (doc === current) {
    if (current.text === text) current.dirty = false;
    showName();
  }
  notice(message);
}

async function save() {
  const current = doc, text = doc.text, { source } = doc;
  if (source.type === 'file') {
    const kept = await getFile(source.key);
    if (kept?.handle) {
      if (await kept.handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Permission to write the file was not given. Use “Save to…” for a copy.');
      await writeHandle(kept.handle);
      return saved(current, text, `Saved “${current.name}”.`);
    }
  }
  if (source.type === 'copy') {
    await putFile(source.key, { text });
    return download();
  }
  const provider = providerById(source.type);
  if (!provider) return chooseWhere('save');
  notice(`Saving to ${provider.name}…`);
  let done;
  try {
    done = await provider.save(source.id, output(), source.rev);
  } catch (e) {
    if (!(e instanceof Conflict)) throw e;
    notice('');
    if (!confirm(`${e.message} Replace it with your version?`)) return notice('Not saved. Use “Save to…” to keep your version under another name.', { kind: 'error' });
    done = await provider.save(source.id, output(), null);
  }
  source.rev = done.rev;
  saved(current, text, `Saved to ${provider.name}.`);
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
  saved(doc, doc.text, 'This browser cannot write back to the file, so a copy was downloaded.');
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
  saved(current, text, `Saved “${handle.name}”.`);
}

async function saveToCloud(provider, name) {
  const current = doc, text = doc.text;
  ui.filesStatus.textContent = `Saving to ${provider.name}…`;
  let f;
  try {
    f = await provider.create(name, output());
  } catch (e) {
    if (e instanceof Conflict) throw new Error(`${provider.name} already has a file called “${name}”. Choose another name.`);
    throw e;
  }
  closeDialogs();
  current.source = { type: provider.id, id: f.id, rev: f.rev };
  current.name = f.name;
  remember({ key: `${provider.id}:${f.id}`, type: provider.id, id: f.id, name: f.name });
  saved(current, text, `Saved to ${provider.name}.`);
}

ui.saveBtn.onclick = guard(save);
ui.saveAsBtn.onclick = () => chooseWhere('save');
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's' || !doc) return;
  e.preventDefault();
  guard(save)();
});

/* ---------- The Open / Save dialog ---------- */

function chooseWhere(mode) {
  const saving = mode === 'save';
  listing++; // whatever an earlier dialog was waiting for is no longer wanted
  ui.filesTitle.textContent = saving ? 'Save to' : 'Open from';
  ui.nameRow.hidden = !saving;
  if (saving) ui.saveName.value = doc.name;
  ui.filesStatus.textContent = '';
  ui.fileList.replaceChildren();
  const name = () => {
    const n = ui.saveName.value.trim() || 'untitled';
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
    make('button', { type: 'button', textContent: 'This device', onclick: step(() => {
      if (saving) return saveToDevice(name());
      if (mayLeave()) return openFromDevice();
    }) }),
    ...providers.flatMap((p) => [make('button', { type: 'button', textContent: p.connected ? p.name : `${p.name} (set up)`,
      onclick: step(() => {
        if (!p.connected) { ui.files.close(); return openSettings(); }
        return saving ? saveToCloud(p, name()) : listCloud(p, step);
      }) }),
    ...(!saving && p.pick && p.connected ? [make('button', { type: 'button', textContent: p.pickLabel, onclick: step(() => pickFromCloud(p)) })] : [])]));
  if (!ui.files.open) ui.files.showModal();
}

let listing = 0;
async function listCloud(provider, step) {
  const turn = ++listing;
  ui.fileList.replaceChildren();
  ui.filesStatus.textContent = `Looking in ${provider.name}…`;
  const files = await provider.list();
  if (turn !== listing) return;
  ui.filesStatus.textContent = files.length ? `${provider.listLabel || provider.name}:`
    : `No Markdown files in ${provider.name} yet. This list has only the app’s own files; ${provider.pick ? `use “${provider.pickLabel}” to open another, or ` : 'use '}“Save to…” to put one there.`;
  ui.fileList.replaceChildren(...files.map((f) => make('li', {},
    fileButton(f.name, new Date(f.modified).toLocaleString(), step(async () => { if (mayLeave()) await openFromCloud(provider, f.id); })))));
}

async function pickFromCloud(provider) {
  const turn = ++listing;
  ui.fileList.replaceChildren();
  ui.filesStatus.textContent = `Opening the ${provider.name} file picker…`;
  const file = await provider.pick(() => {
    if (turn !== listing || !ui.files.open) return false;
    ui.files.close(); // a modal would cover the picker
    return true;
  });
  if (!file || !mayLeave()) return;
  notice(`Opening “${file.name}”…`);
  await openFromCloud(provider, file.id);
  notice('');
}

ui.openBtn.onclick = () => chooseWhere('open');
ui.home.addEventListener('click', guard(async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'open') return providers.some((p) => p.connected) ? chooseWhere('open') : openFromDevice();
  if (act === 'sample') return openSample();
  if (act === 'new') return newDocument();
}));

for (const d of [ui.files, ui.settings]) {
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
  ui.copyBtn.textContent = 'Copied';
  setTimeout(() => { ui.copyBtn.textContent = 'Copy'; }, 1500);
};

function drawSettings() {
  ui.providers.replaceChildren(...providers.map((p) => {
    const input = make('input', { type: 'text', value: p.clientId, placeholder: p.placeholder, autocomplete: 'off', spellcheck: false });
    const builtIn = make('small', { className: 'built-in', textContent: 'built-in' });
    const key = p.setApiKey && make('input', { type: 'text', value: p.needsApiKey ? p.apiKey : '', autocomplete: 'off', spellcheck: false,
      oninput: () => p.setApiKey(key.value) });
    const keyField = key ? make('div', {}, make('label', { className: 'field' }, 'API key ', key),
      make('p', { className: 'hint', textContent: `You are using your own ${p.idLabel}, so “${p.pickLabel}” also needs an API key from your own project. The last step below says how to get one. Everything else works without it.` })) : '';
    const status = make('p', { className: 'account' });
    const button = make('button', { type: 'button' });
    const refresh = () => {
      const who = p.account ? [p.account.name, p.account.email && `(${p.account.email})`].filter(Boolean).join(' ') : '';
      status.textContent = p.connected ? `Connected as ${who}` : 'Not connected';
      button.textContent = p.connected ? 'Disconnect' : 'Connect';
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
    steps.innerHTML = p.steps().map((s) => `<li>${s}</li>`).join(''); // fixed text from providers.js
    for (const a of steps.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    const details = make('details', { open: !p.clientId }, make('summary', { textContent: `How to get the ${p.idLabel}` }), steps);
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

/* ---------- Start ---------- */

async function start() {
  drawRecent();
  const back = /[?&#]state=/.test(location.search + location.hash);
  const draft = sessionStorage.getItem(DRAFT);
  sessionStorage.removeItem(DRAFT);
  if (draft) {
    const { dirty, eol, ...kept } = JSON.parse(draft);
    show(kept);
    Object.assign(doc, { dirty, eol });
    showName();
  }
  if (!back) return;
  const provider = await finishSignIn();
  if (provider) notice(`Connected to ${provider.name}.`);
}
guard(start)();
