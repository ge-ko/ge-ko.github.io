// Cloud storage behind one small interface. To add a provider, write a class
// with the same methods and add it to `providers` at the bottom.
//
//   id, name, idLabel, note    who it is, and what it calls its client ID; their words are in i18n.js
//   steps()                    registration steps, as an array of HTML strings
//   configKey                  its built-in client ID's name in config.js
//   clientId / setClientId(v)  the pasted ID (in localStorage), else the built-in one
//   connected, account         account is { name, email } or null
//   connect()                  leaves the page for the provider's sign-in
//   finish(params)             called on return, with the redirect's parameters
//   disconnect()
//   list()                     -> [{ id, name, modified }]
//   open(id)                   -> { id, name, text, rev }
//   create(name, text)         -> { id, name, rev }
//   save(id, text, rev)        -> { id, name, rev }; throws Conflict if rev is stale
//
// A provider with its own file picker, for files that list() cannot see, also has:
//   pickLabel, listLabel       its button, and what list() shows
//   pick(ready)                -> { id, name }, or null if nothing was chosen; ready()
//                              is called just before the picker shows, false stops it
//   needsApiKey, apiKey / setApiKey(v)   for people who paste their own client ID
//
// GitHub works differently (a token and a repository) and is in github.js. What a
// book needs from each place, a folder to read and write, is in folders.js.
//
// Everything runs in this page. No client secret is used anywhere.
import { language, t } from './i18n.js';

const PREFIX = 'notation.';
export const MARKDOWN = /\.(md|markdown|mdown|txt)$/i;

export const redirectUri = new URL('.', location.href).href.split(/[?#]/)[0];

export class NeedsSignIn extends Error {
  constructor(provider, message) { super(message); this.provider = provider; }
}
export class Conflict extends Error {}
export class Missing extends Error {}

export const load = (k) => { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } };
export const store = (k, v) => v == null ? localStorage.removeItem(PREFIX + k) : localStorage.setItem(PREFIX + k, JSON.stringify(v));

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function call(name, url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw new Error(t(navigator.onLine === false ? 'cloud.offline' : 'cloud.unreachable', { place: name }));
  }
}

class Provider {
  get name() { return t(`${this.id}.name`); }
  get idLabel() { return t(`${this.id}.id`); }
  get note() { return t(`${this.id}.note`); }
  get builtInId() {
    const v = window.NOTATION_CONFIG?.[this.configKey];
    return typeof v === 'string' ? v.trim() : '';
  }
  get pastedId() { return load(`client.${this.id}`) || ''; }
  get clientId() { return this.pastedId || this.builtInId; }
  get usesBuiltIn() { return !this.pastedId && Boolean(this.builtInId); }
  // An empty value, or the built-in ID itself, means "use the built-in one".
  setClientId(v) {
    const before = this.clientId;
    const id = v.trim();
    store(`client.${this.id}`, id && id !== this.builtInId ? id : null);
    if (this.clientId !== before) this.token = null; // tokens belong to the old app
  }
  get token() { return load(`token.${this.id}`); }
  set token(v) { store(`token.${this.id}`, v); }
  get connected() { return Boolean(this.token); }
  get account() { return this.token?.account || null; }

  // Remembers what is needed on return, then leaves the page.
  leave(authUrl, params, extra = {}) {
    const state = random(16);
    sessionStorage.setItem(`${PREFIX}oauth`, JSON.stringify({ provider: this.id, state, ...extra }));
    location.assign(`${authUrl}?${new URLSearchParams({ client_id: this.clientId, redirect_uri: redirectUri, state, ...params })}`);
  }
  requireClientId() {
    if (!this.clientId) throw new Error(t('cloud.pasteFirst', { id: this.idLabel, place: this.name }));
  }
}

/* ---------- Google Drive ---------- */

// Google's picker library, fetched the first time someone asks to pick a file.
// A failed load is forgotten, so the next try starts again.
let pickerLibrary = null;
function loadPicker() {
  pickerLibrary ??= new Promise((yes, no) => {
    const fail = () => no(new Error(t(navigator.onLine === false ? 'google.pickerOffline' : 'google.pickerBlocked')));
    setTimeout(fail, 20000); // does nothing once the picker is there
    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.onerror = () => { script.remove(); fail(); };
    script.onload = () => {
      if (!window.gapi?.load) return fail();
      window.gapi.load('picker', { callback: () => window.google?.picker ? yes(window.google.picker) : fail(), onerror: fail });
    };
    document.head.append(script);
  }).catch((e) => { pickerLibrary = null; throw e; });
  return pickerLibrary;
}

// Google's token endpoint refuses a code + PKCE exchange from a "Web application"
// client unless it carries the client secret, which a page cannot hold. So this
// uses Google's own flow for pages without a server: the access token comes back
// in the redirect's fragment. It lasts about an hour and there is no refresh token.
// https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow
// drive.readonly lets a book's links find the other files of its folder by name. drive.file is what
// saving uses: it covers the files the app made and those picked in Google's own window.
const DRIVE_READ = 'https://www.googleapis.com/auth/drive.readonly';
const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';

class GoogleDrive extends Provider {
  id = 'google';
  configKey = 'googleClientId';
  placeholder = '1234567890-abc123.apps.googleusercontent.com';
  get listLabel() { return t(this.token?.reads ? 'google.listAll' : 'google.list'); }
  get pickLabel() { return t('google.pick'); }

  // The picker's API key and app ID (the project number, which also starts every
  // client ID) must come from the same project as the client ID in use.
  get needsApiKey() { return Boolean(this.pastedId); }
  get apiKey() { return (this.pastedId ? load('apikey.google') : window.NOTATION_CONFIG?.googleApiKey) || ''; }
  setApiKey(v) { store('apikey.google', v.trim() || null); }
  get appId() { return (!this.pastedId && window.NOTATION_CONFIG?.googleAppId) || this.clientId.match(/^\d+/)?.[0] || ''; }

  steps() { return Array.from({ length: 10 }, (_, i) => t(`google.step${i + 1}`, { origin: location.origin })); }

  async connect() {
    this.requireClientId();
    const hint = this.account?.email;
    this.leave('https://accounts.google.com/o/oauth2/v2/auth', {
      response_type: 'token', scope: `${DRIVE_READ} ${DRIVE_FILE}`, include_granted_scopes: 'false',
      ...(hint ? { login_hint: hint } : { prompt: 'select_account' }),
    });
  }

  async finish(params) {
    const access = params.get('access_token');
    if (!access) throw new Error(t('google.noToken'));
    const granted = (params.get('scope') || '').split(' ');
    if (!granted.includes(DRIVE_FILE)) throw new Error(t('google.notGranted'));
    // Someone may refuse the reading on Google's page. Then only picked files are there, as before.
    this.token = { access, reads: granted.includes(DRIVE_READ), expires: Date.now() + Number(params.get('expires_in') || 3600) * 1000 };
    try {
      const { user } = await this.json('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)');
      this.token = { ...this.token, account: { name: user.displayName, email: user.emailAddress } };
    } catch (e) {
      this.token = null; // an unusable token is not a connection
      throw e;
    }
  }

  async disconnect() {
    const access = this.token?.access;
    this.token = null;
    // The revoke endpoint has no CORS headers; the request still counts.
    if (access) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ token: access }) }).catch(() => {});
  }

  signInAgain() { return new NeedsSignIn(this, t('google.expired')); }
  freshAccess() {
    const token = this.token;
    if (!token) throw new NeedsSignIn(this, t('cloud.notConnected', { place: this.name }));
    if (token.reads === undefined) throw new NeedsSignIn(this, t('google.widened')); // from before the app asked to read
    if (Date.now() > token.expires - 30000) throw this.signInAgain();
    return token.access;
  }
  async request(url, options = {}) {
    const access = this.freshAccess();
    const r = await call(this.name, url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${access}` } });
    if (r.status === 401) throw this.signInAgain();
    if (!r.ok) {
      const body = await r.json().catch(() => null);
      if (r.status === 403 && /NotAuthorized|insufficient/i.test(body?.error?.errors?.[0]?.reason)) throw new Error(t('google.mayNotSave'));
      if (r.status === 404) throw new Missing(t('google.noFile'));
      throw new Error(t('cloud.answered', { place: this.name, problem: body?.error?.message || r.status }));
    }
    return r;
  }
  async json(url, options) { return (await this.request(url, options)).json(); }

  // What this app may see that matches a Drive query, newest first.
  async find(query, most = Infinity) {
    const files = [];
    let pageToken = '';
    do {
      const q = new URLSearchParams({ q: `trashed = false and ${query}`,
        orderBy: 'modifiedTime desc', pageSize: 200, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime)', ...(pageToken && { pageToken }) });
      const page = await this.json(`https://www.googleapis.com/drive/v3/files?${q}`);
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken && files.length < most);
    return files;
  }
  async list() {
    // Drive is inconsistent about the type of Markdown, but it is never a picture or a Google document.
    const files = await this.find("(mimeType contains 'text/' or mimeType = 'application/octet-stream')", 600);
    return files.filter((f) => MARKDOWN.test(f.name)).map((f) => ({ id: f.id, name: f.name, modified: f.modifiedTime }));
  }

  // Picking a file is what lets this app see it, under the same drive.file scope.
  async pick(ready) {
    const docs = await this.choose(ready, (picker) => ({ title: t('google.pickTitle'),
      view: new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true).setMode(picker.DocsViewMode.LIST) }));
    const file = docs?.[0];
    if (!file) return null;
    // Checked here and not with a filter, because Drive is inconsistent about
    // the type of uploaded Markdown.
    if (/^application\/vnd\.google-apps\./.test(file.mimeType)) {
      throw new Error(t('google.isDoc', { name: file.name }));
    }
    if (!MARKDOWN.test(file.name)) throw new Error(t('google.wrongType', { name: file.name }));
    if (Number(file.sizeBytes) > 5e6) throw new Error(t('open.tooBig', { name: file.name }));
    return { id: file.id, name: file.name, folder: file.parentId };
  }
  // A folder, for a book. Google does not count this as picking the files in it.
  async pickFolder(ready) {
    const docs = await this.choose(ready, (picker) => ({ title: t('google.pickFolderTitle'),
      view: new picker.DocsView(picker.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMode(picker.DocsViewMode.LIST) }));
    return docs ? { id: docs[0].id, name: docs[0].name } : null;
  }
  // The files in that folder, or anywhere if it is not known, several at once. Resolves to the Markdown ones.
  async pickFiles(folder, ready) {
    const docs = await this.choose(ready, (picker) => ({ title: t('google.pickFilesTitle'), several: true,
      view: (folder ? new picker.DocsView(picker.ViewId.DOCS).setParent(folder) : new picker.DocsView(picker.ViewId.DOCS)).setIncludeFolders(true).setMode(picker.DocsViewMode.LIST) }));
    return (docs || []).filter((f) => MARKDOWN.test(f.name)).map((f) => ({ id: f.id, name: f.name }));
  }
  async choose(ready, options) {
    this.freshAccess(); // before anything is fetched from Google
    if (!this.apiKey) throw new Error(t(this.pastedId ? 'google.ownKey' : 'google.noKey'));
    const picker = await loadPicker();
    const access = this.freshAccess();
    if (!ready()) return null;
    return this.showPicker(picker, access, options(picker));
  }
  showPicker(picker, access, { view, title, several }) {
    // The API key is tied to this site, which Google can check only if the page
    // says where it is. The rest of the time the page sends no referrer.
    const referrer = document.querySelector('meta[name=referrer]');
    const usual = referrer.content;
    let dialog;
    return new Promise((yes, no) => {
      referrer.content = 'strict-origin';
      const builder = new picker.PickerBuilder();
      if (several) builder.enableFeature(picker.Feature.MULTISELECT_ENABLED);
      dialog = builder
        .addView(view)
        .setOAuthToken(access)
        .setDeveloperKey(this.apiKey)
        .setAppId(this.appId)
        .setTitle(title)
        .setLocale(language())
        .setSize(Math.min(innerWidth - 24, 1051), Math.min(innerHeight - 24, 650))
        .setCallback((data) => {
          if (data.action === picker.Action.PICKED) yes(data.docs);
          else if (data.action === picker.Action.CANCEL) yes(null);
          else if (data.action === picker.Action.ERROR) no(new Error(t('google.pickerError')));
        })
        .build();
      dialog.setVisible(true);
    }).finally(() => {
      referrer.content = usual;
      dialog?.setVisible(false);
      dialog?.dispose();
    });
  }

  meta(id) { return this.json(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,headRevisionId,parents,capabilities/canEdit`); }

  async open(id) {
    const meta = await this.meta(id);
    const r = await this.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
    return { id, name: meta.name, rev: meta.headRevisionId, folder: meta.parents?.[0], text: await r.text() };
  }
  async blob(id) { return (await this.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).blob(); }
  async create(name, text) {
    const boundary = `notation-${random(12)}`;
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, mimeType: 'text/markdown' })}\r\n`
      + `--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--`;
    const f = await this.json('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,headRevisionId',
      { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
    return { id: f.id, name: f.name, rev: f.headRevisionId };
  }
  async save(id, text, rev) {
    // The file may be one this app did not create: keep its type, and it may be read-only.
    const now = await this.meta(id);
    if (now.capabilities?.canEdit === false) throw new Error(t('google.readOnly', { name: now.name }));
    if (rev && now.headRevisionId !== rev) throw new Conflict(t('google.changed'));
    const type = now.mimeType || 'text/markdown';
    const f = await this.json(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,name,headRevisionId`,
      { method: 'PATCH', headers: { 'Content-Type': /^text\/[^;]+$/.test(type) ? `${type}; charset=UTF-8` : type }, body: text });
    return { id: f.id, name: f.name, rev: f.headRevisionId };
  }
}

/* ---------- Dropbox ---------- */

class Dropbox extends Provider {
  id = 'dropbox';
  configKey = 'dropboxAppKey';
  placeholder = 'abc123def456ghi';

  steps() { return Array.from({ length: 6 }, (_, i) => t(`dropbox.step${i + 1}`)); }

  async connect() {
    this.requireClientId();
    const verifier = random(48);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    this.leave('https://www.dropbox.com/oauth2/authorize', {
      response_type: 'code', code_challenge: b64url(new Uint8Array(digest)), code_challenge_method: 'S256',
      token_access_type: 'offline', scope: 'files.content.read files.content.write files.metadata.read',
    }, { verifier });
  }

  async finish(params, { verifier }) {
    const got = await this.tokenRequest({ grant_type: 'authorization_code', code: params.get('code'), code_verifier: verifier, redirect_uri: redirectUri });
    this.token = { access: got.access_token, refresh: got.refresh_token, expires: Date.now() + got.expires_in * 1000,
      account: { name: t('dropbox.account', { id: got.account_id || got.uid || '' }).trim(), email: '' } };
    try { // the name needs account_info.read, which Dropbox may leave out of the token
      const me = await (await this.request('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST' })).json();
      this.token = { ...this.token, account: { name: me.name.display_name, email: me.email } };
    } catch { /* keep the account ID */ }
  }

  async tokenRequest(fields) {
    const r = await call(this.name, 'https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: this.clientId, ...fields }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(t('dropbox.refused', { problem: body.error_description || body.error || r.status }));
      e.code = body.error;
      throw e;
    }
    return body;
  }

  refresh() {
    this.refreshing ??= (async () => {
      const token = this.token;
      try {
        const got = await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refresh });
        this.token = { ...token, access: got.access_token, expires: Date.now() + got.expires_in * 1000 };
      } catch (e) {
        if (e.code !== 'invalid_grant') throw e;
        throw new NeedsSignIn(this, t('dropbox.expired'));
      }
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async disconnect() {
    try {
      if (this.token) await this.request('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST' });
    } catch { /* forget it here even if Dropbox cannot be told */ }
    this.token = null;
  }

  async request(url, options = {}, retried = false) {
    if (!this.token) throw new NeedsSignIn(this, t('cloud.notConnected', { place: this.name }));
    if (Date.now() > this.token.expires - 60000) await this.refresh();
    const r = await call(this.name, url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${this.token.access}` } });
    if (r.status === 401 && !retried) {
      const body = await r.clone().json().catch(() => null);
      if (body?.error?.['.tag'] !== 'missing_scope') { await this.refresh(); return this.request(url, options, true); }
    }
    if (!r.ok) {
      const text = await r.text();
      let summary = text;
      try { summary = JSON.parse(text).error_summary || text; } catch { /* plain text */ }
      if (/conflict/.test(summary)) throw new Conflict(t('dropbox.changed'));
      if (/not_found/.test(summary)) throw new Missing(t('dropbox.noFile'));
      if (/missing_scope/.test(summary)) throw new Error(t('dropbox.noScope'));
      throw new Error(t('cloud.answered', { place: this.name, problem: summary.slice(0, 200) }));
    }
    return r;
  }
  async rpc(path, args) {
    return (await this.request(`https://api.dropboxapi.com/2/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })).json();
  }
  // Header values must be ASCII, so anything else in the name is escaped.
  arg(v) { return JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`); }

  async list() {
    let page = await this.rpc('files/list_folder', { path: '', recursive: true });
    const entries = [...page.entries];
    while (page.has_more) {
      page = await this.rpc('files/list_folder/continue', { cursor: page.cursor });
      entries.push(...page.entries);
    }
    return entries.filter((e) => e['.tag'] === 'file' && MARKDOWN.test(e.name))
      .map((e) => ({ id: e.id, name: e.path_display.slice(1), modified: e.server_modified }))
      .sort((a, b) => b.modified.localeCompare(a.modified));
  }
  async open(id) {
    const r = await this.request('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { 'Dropbox-API-Arg': this.arg({ path: id }) } });
    const text = await r.text();
    let meta = null;
    try { meta = JSON.parse(r.headers.get('Dropbox-API-Result')); } catch { /* ask below */ }
    meta ||= await this.rpc('files/get_metadata', { path: id });
    return { id: meta.id, name: meta.name, rev: meta.rev, text };
  }
  async blob(path) {
    return (await this.request('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { 'Dropbox-API-Arg': this.arg({ path }) } })).blob();
  }
  // One folder, not what is under it. '' is the app's own folder.
  async folder(path) {
    let page = await this.rpc('files/list_folder', { path: path && `/${path}` });
    const entries = [...page.entries];
    while (page.has_more) {
      page = await this.rpc('files/list_folder/continue', { cursor: page.cursor });
      entries.push(...page.entries);
    }
    return entries.map((e) => ({ name: e.name, folder: e['.tag'] === 'folder' }));
  }
  async upload(path, mode, text) {
    const r = await this.request('https://content.dropboxapi.com/2/files/upload', { method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': this.arg({ path, mode, autorename: false, mute: true }) },
      body: new Blob([text]) });
    const f = await r.json();
    return { id: f.id, name: f.name, rev: f.rev };
  }
  create(name, text) { return this.upload(`/${name.replace(/[\\/]/g, '-')}`, 'add', text); }
  save(id, text, rev) { return this.upload(id, rev ? { '.tag': 'update', update: rev } : 'overwrite', text); }
}

export const providers = [new GoogleDrive(), new Dropbox()];
export const providerById = (id) => providers.find((p) => p.id === id);

// Called once at start-up. If this load is a return from a sign-in, finishes it
// and resolves to the provider; otherwise resolves to null.
export async function finishSignIn() {
  const query = new URLSearchParams(location.search);
  const params = query.has('state') ? query : new URLSearchParams(location.hash.slice(1));
  if (!params.has('state')) return null;
  history.replaceState(null, '', redirectUri); // codes and tokens leave the address bar first
  const saved = JSON.parse(sessionStorage.getItem(`${PREFIX}oauth`) || 'null');
  sessionStorage.removeItem(`${PREFIX}oauth`);
  if (!saved || saved.state !== params.get('state')) throw new Error(t('cloud.otherTab'));
  const provider = providerById(saved.provider);
  if (params.has('error')) {
    throw new Error(params.get('error') === 'access_denied' ? t('cloud.declined', { place: provider.name })
      : t('cloud.failed', { place: provider.name, problem: params.get('error_description') || params.get('error') }));
  }
  await provider.finish(params, saved);
  return provider;
}
