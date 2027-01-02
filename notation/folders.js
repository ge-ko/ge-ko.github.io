// A folder of files, wherever it is, behind one small interface. Books use it.
//
//   desc                       plain data that openFolder() can find it with again, or null
//   readOnly                   true when write() is not there
//   list(dir)                  -> [{ name, folder }]; paths are relative to this folder, '' is itself
//   read(path)                 -> { text, rev, link }; throws Missing when there is no such file
//   write(path, text, rev)     -> { rev, link }; throws Conflict when rev is stale, null overwrites
//   blob(path)                 -> a Blob, for pictures and other files
//   page(path)                 optional: where a file can be looked at on the web
import { t } from './i18n.js';
import { Conflict, MARKDOWN, Missing, providerById } from './providers.js';
import { fileId, github, splitId } from './github.js';
import { getFile, keyForHandle, putFile } from './store.js';

const LIMIT = 5e6;
const nameOf = (path) => path.split('/').pop();
const under = (base, path) => [base, path].filter(Boolean).join('/');

async function textOf(blob, name) {
  if (blob.size > LIMIT) throw new Error(t('open.tooBig', { name }));
  return checkText(await blob.text(), name);
}
function checkText(text, name) {
  if (text.includes('\0')) throw new Error(t('open.notText', { name }));
  return text;
}

// A folder on this device that the browser lets the page read and write.
class DeviceFolder {
  constructor(handle, key) {
    this.handle = handle;
    this.desc = { type: 'folder', id: key, name: handle.name };
  }
  async dir(path) {
    let dir = this.handle;
    for (const part of path.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part);
    return dir;
  }
  async file(path) {
    const at = path.lastIndexOf('/');
    try {
      return await (await this.dir(path.slice(0, Math.max(0, at)))).getFileHandle(path.slice(at + 1));
    } catch (e) {
      if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') throw new Missing(t('book.noFile', { name: path }));
      if (e.name === 'NotAllowedError') throw new Error(t('open.noRead', { name: this.handle.name }));
      throw e;
    }
  }
  async list(path) {
    const all = [];
    for await (const [name, h] of (await this.dir(path)).entries()) all.push({ name, folder: h.kind === 'directory' });
    return all;
  }
  rev(file) { return `${file.lastModified}-${file.size}`; }
  async read(path) {
    const file = await (await this.file(path)).getFile();
    return { text: await textOf(file, nameOf(path)), rev: this.rev(file) };
  }
  async blob(path) { return (await this.file(path)).getFile(); }
  async write(path, text, rev) {
    if (await this.handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error(t('save.noWrite'));
    const handle = await this.file(path);
    if (rev && this.rev(await handle.getFile()) !== rev) throw new Conflict(t('save.changedOnDevice'));
    const w = await handle.createWritable();
    await w.write(text);
    await w.close();
    return { rev: this.rev(await handle.getFile()) };
  }
}

// The same from browsers without that: the files as they were when picked, to read only.
class PickedFolder {
  desc = null;
  readOnly = true;
  constructor(files) {
    this.files = new Map(files.map((f) => [f.webkitRelativePath.split('/').slice(1).join('/'), f]));
    this.name = files[0].webkitRelativePath.split('/')[0];
  }
  async list(path) {
    const start = path ? `${path}/` : '', all = new Map();
    for (const p of this.files.keys()) {
      if (!p.startsWith(start)) continue;
      const [name, ...rest] = p.slice(start.length).split('/');
      all.set(name, { name, folder: rest.length > 0 });
    }
    return [...all.values()];
  }
  async blob(path) {
    const file = this.files.get(path);
    if (!file) throw new Missing(t('book.noFile', { name: path }));
    return file;
  }
  async read(path) { return { text: await textOf(await this.blob(path), nameOf(path)) }; }
}

// desc.id is `owner/name:branch:folder`
class GitHubFolder {
  constructor(desc) {
    this.desc = desc;
    Object.assign(this, splitId(desc.id));
  }
  id(path) { return fileId(this.repo, this.branch, under(this.path, path)); }
  list(dir) { return github.folder(this.repo, this.branch, under(this.path, dir)); }
  async read(path) {
    const f = await github.open(this.id(path));
    return { text: checkText(f.text, f.name), rev: f.rev, link: f.link };
  }
  write(path, text, rev) { return github.save(this.id(path), text, rev); }
  blob(path) { return github.blob(this.id(path)); }
  page(path) { return github.pageOf(this.id(path)); }
}

// desc.id is a path in the app's Dropbox folder
class DropboxFolder {
  constructor(desc) {
    this.desc = desc;
    this.box = providerById('dropbox');
  }
  list(dir) { return this.box.folder(under(this.desc.id, dir)); }
  async read(path) {
    const f = await this.box.open(`/${under(this.desc.id, path)}`);
    return { text: checkText(f.text, f.name), rev: f.rev };
  }
  write(path, text, rev) { return this.box.save(`/${under(this.desc.id, path)}`, text, rev); }
  blob(path) { return this.box.blob(`/${under(this.desc.id, path)}`); }
}

// desc.id is a folder's ID, and desc.picked the files chosen for this book. Picking
// a folder does not let the app see into it: under the drive.file scope only files
// that were picked themselves, or that the app made, are there. A book that began with
// one opened file has that file as desc.file, and no desc.id if Drive did not say where it is.
class DriveFolder {
  constructor(desc) {
    this.desc = desc;
    this.desc.picked ||= [];
    this.drive = providerById('google');
    this.found = new Map(); // path -> ID
  }
  async child(parent, name, folder) {
    const quoted = name.replace(/[\\']/g, '\\$&');
    const files = await this.drive.find(`'${parent}' in parents and name = '${quoted}' and mimeType ${folder ? '=' : '!='} 'application/vnd.google-apps.folder'`);
    return files[0]?.id;
  }
  async find(path) {
    if (this.found.has(path)) return this.found.get(path);
    const parts = path.split('/'), name = parts.pop();
    let at = this.desc.id;
    if (!parts.length && name === this.desc.file?.name) return this.desc.file.id; // another may have its name
    for (const part of parts) at &&= await this.child(at, part, true);
    // A subfolder itself may be out of sight though the file in it was picked.
    const picked = this.desc.picked.filter((f) => f.name === name);
    const id = (at && await this.child(at, name, false)) || (picked.length === 1 && picked[0].id);
    if (!id) throw new Missing(t('book.notPicked', { name }));
    this.found.set(path, id);
    return id;
  }
  async list(path) {
    if (path) return [];
    const files = this.desc.id ? await this.drive.find(`'${this.desc.id}' in parents`) : [];
    const names = new Set([...files.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder'), ...this.desc.picked].map((f) => f.name));
    return [...names].map((name) => ({ name, folder: false }));
  }
  addPicked(files) {
    const ids = new Set(files.map((f) => f.id));
    this.desc.picked = [...this.desc.picked.filter((f) => !ids.has(f.id)), ...files];
  }
  async read(path) {
    const f = await this.drive.open(await this.find(path));
    return { text: checkText(f.text, f.name), rev: f.rev };
  }
  async write(path, text, rev) { return this.drive.save(await this.find(path), text, rev); }
  async blob(path) { return this.drive.blob(await this.find(path)); }
}

// A book that comes with the app. desc.id is its folder's address.
class SampleFolder {
  readOnly = true;
  constructor(desc) { this.desc = desc; }
  async list() { return [{ name: 'index.md', folder: false }]; }
  async get(path) {
    // Asked for afresh: a browser may otherwise show a chapter as it was ten minutes ago.
    const r = await fetch(this.desc.id + path.split('/').map(encodeURIComponent).join('/'), { cache: 'no-cache' }).catch(() => null);
    if (!r) throw new Error(t('samples.failed'));
    if (!r.ok) throw new Missing(t('book.noFile', { name: path }));
    return r;
  }
  async read(path) { return { text: await (await this.get(path)).text() }; }
  async blob(path) { return (await this.get(path)).blob(); }
}

export async function deviceFolder(handle) {
  const key = await keyForHandle(handle, 'folder');
  await putFile(key, { handle });
  return new DeviceFolder(handle, key);
}
export const pickedFolder = (files) => new PickedFolder(files);

// Finds a folder again from its desc. Only a click may ask for permission (`ask`).
export async function openFolder(desc, ask = true) {
  if (desc.type === 'github') return new GitHubFolder(desc);
  if (desc.type === 'dropbox') return new DropboxFolder(desc);
  if (desc.type === 'google') return new DriveFolder(desc);
  if (desc.type === 'sample') return new SampleFolder(desc);
  const kept = await getFile(desc.id);
  if (!kept?.handle) throw new Error(t('open.lostAccess', { name: desc.name }));
  const granted = ask ? await kept.handle.requestPermission({ mode: 'read' }) : await kept.handle.queryPermission({ mode: 'read' });
  if (granted !== 'granted') throw new Error(t('open.noRead', { name: desc.name }));
  return new DeviceFolder(kept.handle, desc.id);
}

const INDEX = ['index', '_index', 'summary', 'contents', 'toc', 'readme'];
// The file that lists the chapters: { name } when it is clear, else { names } to choose from.
export async function findIndex(folder) {
  const names = (await folder.list('')).filter((f) => !f.folder && MARKDOWN.test(f.name)).map((f) => f.name);
  for (const want of INDEX) {
    const name = names.find((n) => n.toLowerCase().replace(MARKDOWN, '') === want);
    if (name) return { name };
  }
  return names.length === 1 ? { name: names[0] } : { names: names.sort((a, b) => a.localeCompare(b)) };
}
