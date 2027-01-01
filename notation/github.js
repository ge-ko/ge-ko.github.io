// Documents in a GitHub repository, through the REST "contents" API. Reading a
// public repository needs no token; saving always does. The token is a
// fine-grained one that the person makes, and is kept only in localStorage.
//
// A document's id is `owner/name:branch:path`; neither a repository nor a branch
// name can hold a colon. Its revision is the file's blob SHA, which GitHub works
// out from the content alone: the same SHA means the same text.
import { t } from './i18n.js';
import { Conflict, MARKDOWN, Missing, call, load, store } from './providers.js';

const API = 'https://api.github.com';
const LIMIT = 5e6;
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
export const fileId = (repo, branch, path) => `${repo}:${branch}:${path}`;
export function splitId(id) {
  const [repo, branch, ...rest] = id.split(':');
  return { repo, branch, path: rest.join(':') };
}
export const cleanPath = (path) => path.split('/').map((p) => p.trim()).filter((p) => p && p !== '.').join('/');

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

// The SHA that git gives a file with this text.
async function blobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

class GitHub {
  id = 'github';
  get name() { return t('github.name'); }

  // { token, repo, branch, folder, login }; saved only once GitHub has confirmed it
  get settings() { return load('github') || {}; }
  get connected() { return Boolean(this.settings.repo); }
  get canSave() { return Boolean(this.settings.token); }

  // Checks the settings with GitHub and keeps them. Resolves to { login, repo, folderFound }.
  async connect({ token, repo, branch, folder }) {
    repo = repo.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/(\.git)?\/*$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(t('github.badRepo'));
    token = token.trim();
    if (/[^\x21-\x7e]/.test(token)) throw new Error(t('github.badToken'));
    branch = branch.trim() || 'main';
    folder = cleanPath(folder);
    const login = token ? (await this.json('/user', { token })).login : '';
    const found = await this.json(`/repos/${repo}`, { token }).catch((e) => {
      throw e instanceof Missing ? new Error(t(token ? 'github.noRepo' : 'github.noRepoPublic', { repo })) : e;
    });
    if (token && found.permissions?.push === false) throw new Error(t('github.noPush', { login, repo: found.full_name }));
    await this.json(`/repos/${found.full_name}/branches/${encodeURIComponent(branch)}`, { token }).catch((e) => {
      throw e instanceof Missing ? new Error(t('github.noBranch', { branch, repo: found.full_name })) : e;
    });
    let folderFound = true;
    if (folder) await this.contents(found.full_name, branch, folder, { token }).catch((e) => { if (!(e instanceof Missing)) throw e; folderFound = false; });
    store('github', { token, repo: found.full_name, branch, folder, login });
    return { login, repo: found.full_name, folderFound };
  }
  // The repository stays: reading a public one needs no token.
  forget() {
    const { repo, branch, folder } = this.settings;
    store('github', repo ? { repo, branch, folder } : null);
  }

  async request(path, { token = this.settings.token, accept = 'application/vnd.github+json', ...options } = {}) {
    const r = await call(this.name, path.startsWith('https:') ? path : API + path, { ...options, cache: 'no-store', // GitHub lets browsers keep answers for a minute
      headers: { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: `Bearer ${token}` }) } });
    if (r.ok) return r;
    const message = (await r.json().catch(() => null))?.message || '';
    if (r.status === 401) throw new Error(t('github.refused'));
    if (r.status === 404) throw new Missing(t('github.noFile'));
    if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(message)))) throw new Error(t(token ? 'github.limit' : 'github.limitNoToken'));
    if (r.status === 403) throw new Error(t('github.forbidden'));
    const e = new Error(t('cloud.answered', { place: this.name, problem: message || r.status }));
    e.status = r.status;
    e.detail = message;
    throw e;
  }
  async json(path, options) { return (await this.request(path, options)).json(); }
  contents(repo, branch, path, options) {
    return this.json(`/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`, options);
  }

  // One folder of a repository: [{ name, folder }]
  async folder(repo, branch, path) {
    const list = await this.contents(repo, branch, path);
    if (!Array.isArray(list)) throw new Missing(t('github.notFolder'));
    return list.map((e) => ({ name: e.name, folder: e.type === 'dir' }));
  }

  async open(id) {
    const { repo, branch, path } = splitId(id);
    const f = await this.contents(repo, branch, path);
    if (Array.isArray(f) || f.type !== 'file') throw new Missing(t('github.noFile'));
    if (f.size > LIMIT) throw new Error(t('open.tooBig', { name: f.name }));
    // Over 1 MB the answer leaves the content out.
    const text = f.encoding === 'base64' ? fromBase64(f.content) : await (await this.raw(id)).text();
    return { id, name: f.name, rev: f.sha, link: f.html_url, text };
  }
  raw(id) {
    const { repo, branch, path } = splitId(id);
    return this.request(`/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`, { accept: 'application/vnd.github.raw+json' });
  }
  async blob(id) { return (await this.raw(id)).blob(); }
  pageOf(id) {
    const { repo, branch, path } = splitId(id);
    return `https://github.com/${repo}/blob/${encodePath(branch)}/${encodePath(path)}`;
  }

  // rev is the SHA the text was based on, or null for a new file. Throws Conflict
  // when the file there is another one than that.
  async save(id, text, rev) {
    if (!this.canSave) throw new Error(t('github.saveNeedsToken'));
    const { repo, branch, path } = splitId(id);
    const put = (sha) => this.json(`/repos/${repo}/contents/${encodePath(path)}`, { method: 'PUT',
      body: JSON.stringify({ message: t(sha ? 'github.commitUpdate' : 'github.commitCreate', { path }), content: toBase64(text), branch, ...(sha && { sha }) }) });
    const done = (c) => ({ id, name: c.name, rev: c.sha, link: c.html_url });
    const clash = (e) => e.status === 409 || (e.status === 422 && /sha/i.test(e.detail));
    try {
      return done((await put(rev)).content);
    } catch (e) {
      if (e instanceof Missing) throw new Error(t('github.cannotWrite', { repo, branch }));
      if (!clash(e)) throw e;
    }
    // Something got in between. Look again: if the file is still the one this text
    // is based on, the branch only moved, and one more try is safe. If it is a
    // different text, trying again would wipe out someone's work.
    const now = await this.open(id).catch((e) => { if (e instanceof Missing) return null; throw e; });
    if (now && now.rev === await blobSha(text)) return now; // it did get there
    if ((now?.rev ?? null) !== (rev ?? null)) throw new Conflict(t('github.changed', { name: path.split('/').pop() }));
    try {
      return done((await put(rev)).content);
    } catch (e) {
      throw clash(e) ? new Conflict(t('github.changed', { name: path.split('/').pop() })) : e;
    }
  }
  // The SHA of the file there now, or null if there is none.
  async revision(id) { return this.open(id).then((f) => f.rev, (e) => { if (e instanceof Missing) return null; throw e; }); }
}
export const github = new GitHub();
export const isMarkdown = (name) => MARKDOWN.test(name);
