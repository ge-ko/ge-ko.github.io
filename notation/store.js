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

// entry: { key, type, id, name }
export function remember(entry) {
  const list = [entry, ...recents().filter((r) => r.key !== entry.key)];
  for (const old of list.splice(LIMIT)) dropFile(old.key);
  write(list);
}
export function forget(key) {
  write(recents().filter((r) => r.key !== key));
  dropFile(key);
}

// The key under which this very file is already known, if it is.
export async function keyForHandle(handle) {
  for (const r of recents()) {
    if (r.type !== 'file') continue;
    const known = await getFile(r.key);
    try { if (known?.handle && await known.handle.isSameEntry(handle)) return r.key; } catch { /* stale handle */ }
  }
  return `file:${crypto.randomUUID()}`;
}
