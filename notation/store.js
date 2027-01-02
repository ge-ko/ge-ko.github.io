// The Recent list. Names and places are in localStorage; file handles, and
// copies of files that cannot be reopened otherwise, are in IndexedDB.
const KEY = 'notation.recent';
const LIMIT = 12;

let opening = null;
function db() {
  opening ??= new Promise((yes, no) => {
    const r = indexedDB.open('notation', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => yes(r.result);
    r.onerror = () => no(r.error);
  });
  return opening;
}
async function tx(mode, fn) {
  const t = (await db()).transaction('files', mode);
  const req = fn(t.objectStore('files'));
  return new Promise((yes, no) => { t.oncomplete = () => yes(req.result); t.onerror = t.onabort = () => no(t.error); });
}

export const getFile = (id) => tx('readonly', (s) => s.get(id)).catch(() => undefined);
export const putFile = (id, value) => tx('readwrite', (s) => s.put(value, id)).then(() => true, () => false);
const dropFile = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {});

export function recents() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function write(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage is full or off */ } }

// entry: { key, type, id, name }, and for a book what it takes to open it again in `book`
export function remember(entry) {
  const list = [entry, ...recents().filter((r) => r.key !== entry.key)];
  for (const old of list.splice(LIMIT)) dropFile(old.book?.id || old.key);
  write(list);
}
export function forget(key) {
  const list = recents();
  write(list.filter((r) => r.key !== key));
  dropFile(list.find((r) => r.key === key)?.book?.id || key);
}

// The key under which this very file is already known, if it is.
export async function keyForHandle(handle, type = 'file') {
  for (const r of recents()) {
    const key = type === 'file' ? r.key : r.book?.id;
    if (r.type !== (type === 'file' ? 'file' : 'book') || !key) continue;
    const known = await getFile(key);
    try { if (known?.handle && await known.handle.isSameEntry(handle)) return key; } catch { /* stale handle */ }
  }
  return `${type}:${crypto.randomUUID()}`;
}

/* ---------- Drafts ---------- */

// Unsaved text, one draft per tab. A tab holds a lock while it is open, so a new
// tab can tell a draft that was left behind from one that is still in use.
const DRAFT = 'notation.draft.';
const TAB = 'notation.tab';
let tab = null;

function hold(id, wait) {
  if (!navigator.locks) return Promise.resolve(wait > 0);
  return new Promise((yes) => {
    navigator.locks.request(DRAFT + id, wait ? { signal: AbortSignal.timeout(wait) } : { ifAvailable: true },
      (lock) => { yes(Boolean(lock)); return lock ? new Promise(() => {}) : undefined; }).catch(() => yes(false));
  });
}
function readDraft(id) {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT + id));
    return typeof d?.text === 'string' && d.source ? d : null;
  } catch { return null; }
}

// Called once at start-up. Resolves to this tab's draft from before a reload, or
// one from a tab that was closed (unless others is false), or null.
export async function claimDraft({ others = true } = {}) {
  try {
    const mine = sessionStorage.getItem(TAB);
    // After a reload the old page may take a moment to let go. A duplicated tab never gets it.
    if (mine && await hold(mine, 800)) tab = mine;
    else {
      tab = crypto.randomUUID();
      sessionStorage.setItem(TAB, tab);
      await hold(tab, 800);
    }
    const own = readDraft(tab);
    if (own || !others) return own;
    const left = Object.keys(localStorage).filter((k) => k.startsWith(DRAFT)).map((k) => k.slice(DRAFT.length)).filter((id) => id !== tab)
      .map((id) => ({ id, draft: readDraft(id) })).filter((d) => d.draft).sort((a, b) => b.draft.at - a.draft.at);
    for (const { id, draft } of left) {
      if (!await hold(id, 0)) continue;
      localStorage.setItem(DRAFT + tab, JSON.stringify(draft));
      localStorage.removeItem(DRAFT + id);
      return draft;
    }
  } catch { /* storage is off */ }
  return null;
}
// false when it could not be kept
export function keepDraft({ name, text, eol, source }) {
  if (!tab) return true; // still starting
  try { localStorage.setItem(DRAFT + tab, JSON.stringify({ name, text, eol, source, at: Date.now() })); return true; } catch { return false; }
}
export function dropDraft() { try { if (tab) localStorage.removeItem(DRAFT + tab); } catch { /* storage is off */ } }

/* ---------- Choices ---------- */

export function choice(name, fallback) {
  try { return JSON.parse(localStorage.getItem(`notation.${name}`)) ?? fallback; } catch { return fallback; }
}
export function keepChoice(name, value) { try { localStorage.setItem(`notation.${name}`, JSON.stringify(value)); } catch { /* storage is full or off */ } }
