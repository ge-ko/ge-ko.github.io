// Cloud storage behind one small interface. To add a provider, write a class
// with the same methods and add it to `providers` at the bottom.
//
//   id, name, idLabel          who it is, and what it calls its client ID
//   steps(redirectUri)         registration steps, as an array of HTML strings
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
// Everything runs in this page. No client secret is used anywhere.

const PREFIX = 'notation.';
const MARKDOWN = /\.(md|markdown|mdown|txt)$/i;

export const redirectUri = new URL('.', location.href).href.split(/[?#]/)[0];

export class NeedsSignIn extends Error {
  constructor(provider, message) { super(message); this.provider = provider; }
}
export class Conflict extends Error {}

const load = (k) => { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } };
const store = (k, v) => v == null ? localStorage.removeItem(PREFIX + k) : localStorage.setItem(PREFIX + k, JSON.stringify(v));

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function call(name, url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw new Error(navigator.onLine === false ? `This device is offline, so ${name} cannot be reached.` : `Could not reach ${name}. Check the connection and try again.`);
  }
}

class Provider {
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
    if (!this.clientId) throw new Error(`Paste the ${this.idLabel} for ${this.name} first.`);
  }
}

/* ---------- Google Drive ---------- */

// Google's picker library, fetched the first time someone asks to pick a file.
// A failed load is forgotten, so the next try starts again.
let pickerLibrary = null;
function loadPicker() {
  pickerLibrary ??= new Promise((yes, no) => {
    const fail = () => no(new Error(navigator.onLine === false ? 'This device is offline, so Google’s file picker cannot be loaded.'
      : 'Google’s file picker could not be loaded. Check the connection, or whether a content blocker stops apis.google.com, and try again.'));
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
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

class GoogleDrive extends Provider {
  id = 'google';
  name = 'Google Drive';
  idLabel = 'Client ID';
  configKey = 'googleClientId';
  placeholder = '1234567890-abc123.apps.googleusercontent.com';
  note = 'Google signs you in for about an hour at a time, then asks you to tap “Sign in again”. You can open any file in your Drive by picking it with “Choose any file in Drive…”. A file you pick becomes visible to this app, like the files it created; it cannot see the rest of your Drive.';
  listLabel = 'Files this app saved or opened in Google Drive';
  pickLabel = 'Choose any file in Drive…';

  // The picker's API key and app ID (the project number, which also starts every
  // client ID) must come from the same project as the client ID in use.
  get needsApiKey() { return Boolean(this.pastedId); }
  get apiKey() { return (this.pastedId ? load('apikey.google') : window.NOTATION_CONFIG?.googleApiKey) || ''; }
  setApiKey(v) { store('apikey.google', v.trim() || null); }
  get appId() { return (!this.pastedId && window.NOTATION_CONFIG?.googleAppId) || this.clientId.match(/^\d+/)?.[0] || ''; }

  steps() {
    return [
      'Open <a href="https://console.cloud.google.com/projectcreate">Google Cloud Console</a> and create a project (any name).',
      'Open <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com">Google Drive API</a> for that project and press <b>Enable</b>.',
      'Do the same for the <a href="https://console.cloud.google.com/apis/library/picker.googleapis.com">Google Picker API</a>, which lets you choose any file in your Drive.',
      'Open <a href="https://console.cloud.google.com/auth/overview">Google Auth Platform</a>, press <b>Get started</b>, fill in an app name and your email, and choose <b>External</b>.',
      'Under <b>Data Access</b>, add the scope <code>https://www.googleapis.com/auth/drive.file</code>.',
      'Under <b>Audience</b>, either add your own Google address as a test user, or press <b>Publish app</b>.',
      'Under <b>Clients</b>, press <b>Create client</b> and choose the type <b>Web application</b>.',
      'Under <b>Authorized redirect URIs</b>, add the redirect URI shown above, exactly, with the final slash.',
      'Press <b>Create</b>, copy the <b>Client ID</b> and paste it here. Leave the client secret where it is: this app never needs it.',
      `Open <a href="https://console.cloud.google.com/apis/credentials">Credentials</a> in the same project, press <b>Create credentials</b> and choose <b>API key</b>. Under <b>Application restrictions</b> choose <b>Websites</b> and add both <code>${location.origin}/*</code> and <code>https://docs.google.com/*</code>. Under <b>API restrictions</b> allow the <b>Google Picker API</b> and the <b>Google Drive API</b>. Paste the key into <b>API key</b>, which appears here once you use your own Client ID.`,
    ];
  }

  async connect() {
    this.requireClientId();
    const hint = this.account?.email;
    this.leave('https://accounts.google.com/o/oauth2/v2/auth', {
      response_type: 'token', scope: DRIVE_SCOPE, include_granted_scopes: 'false',
      ...(hint ? { login_hint: hint } : { prompt: 'select_account' }),
    });
  }

  async finish(params) {
    const access = params.get('access_token');
    if (!access) throw new Error('Google did not return an access token.');
    if (!(params.get('scope') || '').split(' ').includes(DRIVE_SCOPE)) throw new Error('Google Drive access was not granted, so nothing was connected.');
    this.token = { access, expires: Date.now() + Number(params.get('expires_in') || 3600) * 1000 };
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

  signInAgain() { return new NeedsSignIn(this, 'The Google sign-in has run out (it lasts about an hour). Your text is safe here.'); }
  freshAccess() {
    const token = this.token;
    if (!token) throw new NeedsSignIn(this, 'Google Drive is not connected.');
    if (Date.now() > token.expires - 30000) throw this.signInAgain();
    return token.access;
  }
  async request(url, options = {}) {
    const access = this.freshAccess();
    const r = await call(this.name, url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${access}` } });
    if (r.status === 401) throw this.signInAgain();
    if (!r.ok) {
      const body = await r.json().catch(() => null);
      if (r.status === 404) throw new Error('Google Drive has no such file, or this app may not see it.');
      throw new Error(`Google Drive answered: ${body?.error?.message || r.status}`);
    }
    return r;
  }
  async json(url, options) { return (await this.request(url, options)).json(); }

  async list() {
    const files = [];
    let pageToken = '';
    do {
      const q = new URLSearchParams({ q: "trashed = false and mimeType != 'application/vnd.google-apps.folder'",
        orderBy: 'modifiedTime desc', pageSize: 200, fields: 'nextPageToken,files(id,name,modifiedTime)', ...(pageToken && { pageToken }) });
      const page = await this.json(`https://www.googleapis.com/drive/v3/files?${q}`);
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files.filter((f) => MARKDOWN.test(f.name)).map((f) => ({ id: f.id, name: f.name, modified: f.modifiedTime }));
  }

  // Picking a file is what lets this app see it, under the same drive.file scope.
  async pick(ready) {
    this.freshAccess(); // before anything is fetched from Google
    if (!this.apiKey) {
      throw new Error(this.pastedId ? 'You use your own Google client ID, so choosing any file also needs an API key from your own Google Cloud project. Paste it in Settings, under Google Drive.'
        : 'Google’s file picker is not set up: config.js has no googleApiKey.');
    }
    const picker = await loadPicker();
    const access = this.freshAccess();
    if (!ready()) return null;
    const file = await this.showPicker(picker, access);
    if (!file) return null;
    // Checked here and not with a filter, because Drive is inconsistent about
    // the type of uploaded Markdown.
    if (/^application\/vnd\.google-apps\./.test(file.mimeType)) {
      throw new Error(`“${file.name}” is a Google Docs, Sheets or similar file, which this app cannot read. In Google Docs, use File → Download → Markdown, then open that file.`);
    }
    if (!MARKDOWN.test(file.name)) throw new Error(`“${file.name}” was not opened: this app reads only .md, .markdown and .txt files.`);
    if (Number(file.sizeBytes) > 5e6) throw new Error(`“${file.name}” is larger than 5 MB, so it was not opened.`);
    return { id: file.id, name: file.name };
  }
  showPicker(picker, access) {
    // The API key is tied to this site, which Google can check only if the page
    // says where it is. The rest of the time the page sends no referrer.
    const referrer = document.querySelector('meta[name=referrer]');
    const usual = referrer.content;
    let dialog;
    return new Promise((yes, no) => {
      const view = new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true).setMode(picker.DocsViewMode.LIST);
      referrer.content = 'strict-origin';
      dialog = new picker.PickerBuilder()
        .addView(view)
        .setOAuthToken(access)
        .setDeveloperKey(this.apiKey)
        .setAppId(this.appId)
        .setTitle('Choose a Markdown or text file')
        .setSize(Math.min(innerWidth - 24, 1051), Math.min(innerHeight - 24, 650))
        .setCallback((data) => {
          if (data.action === picker.Action.PICKED) yes(data.docs[0]);
          else if (data.action === picker.Action.CANCEL) yes(null);
          else if (data.action === picker.Action.ERROR) no(new Error('Google’s file picker reported an error. Try again in a moment.'));
        })
        .build();
      dialog.setVisible(true);
    }).finally(() => {
      referrer.content = usual;
      dialog?.setVisible(false);
      dialog?.dispose();
    });
  }

  meta(id) { return this.json(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,headRevisionId,capabilities/canEdit`); }

  async open(id) {
    const meta = await this.meta(id);
    const r = await this.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
    return { id, name: meta.name, rev: meta.headRevisionId, text: await r.text() };
  }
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
    if (now.capabilities?.canEdit === false) throw new Error(`You may read “${now.name}” in Google Drive but not change it. Use “Save to…” to keep your version as a new file.`);
    if (rev && now.headRevisionId !== rev) throw new Conflict('This file was changed in Google Drive after you opened it.');
    const type = now.mimeType || 'text/markdown';
    const f = await this.json(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,name,headRevisionId`,
      { method: 'PATCH', headers: { 'Content-Type': /^text\/[^;]+$/.test(type) ? `${type}; charset=UTF-8` : type }, body: text });
    return { id: f.id, name: f.name, rev: f.headRevisionId };
  }
}

/* ---------- Dropbox ---------- */

class Dropbox extends Provider {
  id = 'dropbox';
  name = 'Dropbox';
  idLabel = 'App key';
  configKey = 'dropboxAppKey';
  placeholder = 'abc123def456ghi';
  note = 'You stay signed in until you disconnect. This app sees only its own folder, Apps / (your app’s name).';

  steps() {
    return [
      'Open the <a href="https://www.dropbox.com/developers/apps/create">Dropbox App Console</a> and choose <b>Scoped access</b>.',
      'Choose <b>App folder</b>, give the app a name, and press <b>Create app</b>.',
      'On the <b>Permissions</b> tab tick <code>files.metadata.read</code>, <code>files.content.read</code> and <code>files.content.write</code>, then press <b>Submit</b>. Do this before connecting.',
      'On the <b>Settings</b> tab, under <b>OAuth 2 → Redirect URIs</b>, add the redirect URI shown above, exactly, with the final slash.',
      'On the same tab, leave <b>Allow public clients (Implicit Grant &amp; PKCE)</b> on <b>Allow</b>.',
      'Copy the <b>App key</b> and paste it here. Leave the app secret where it is: this app never needs it.',
    ];
  }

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
    const t = await this.tokenRequest({ grant_type: 'authorization_code', code: params.get('code'), code_verifier: verifier, redirect_uri: redirectUri });
    this.token = { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000,
      account: { name: `account ${t.account_id || t.uid || ''}`.trim(), email: '' } };
    try { // the name needs account_info.read, which Dropbox may leave out of the token
      const me = await (await this.request('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST' })).json();
      this.token = { ...this.token, account: { name: me.name.display_name, email: me.email } };
    } catch { /* keep the account ID */ }
  }

  async tokenRequest(fields) {
    const r = await call(this.name, 'https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: this.clientId, ...fields }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(`Dropbox refused the sign-in: ${body.error_description || body.error || r.status}`);
      e.code = body.error;
      throw e;
    }
    return body;
  }

  refresh() {
    this.refreshing ??= (async () => {
      const token = this.token;
      try {
        const t = await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refresh });
        this.token = { ...token, access: t.access_token, expires: Date.now() + t.expires_in * 1000 };
      } catch (e) {
        if (e.code !== 'invalid_grant') throw e;
        throw new NeedsSignIn(this, 'Dropbox no longer accepts this sign-in. Your text is safe here.');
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
    if (!this.token) throw new NeedsSignIn(this, 'Dropbox is not connected.');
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
      if (/conflict/.test(summary)) throw new Conflict('Dropbox already has a different version of this file.');
      if (/not_found/.test(summary)) throw new Error('Dropbox has no such file any more.');
      if (/missing_scope/.test(summary)) throw new Error('This Dropbox app lacks a permission. Tick the three permissions listed in Settings, then disconnect and connect again.');
      throw new Error(`Dropbox answered: ${summary.slice(0, 200)}`);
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
  if (!saved || saved.state !== params.get('state')) throw new Error('That sign-in did not start in this tab, so it was ignored. Try Connect again.');
  const provider = providerById(saved.provider);
  if (params.has('error')) {
    throw new Error(params.get('error') === 'access_denied' ? `${provider.name} was not connected: access was declined.`
      : `${provider.name} was not connected: ${params.get('error_description') || params.get('error')}`);
  }
  await provider.finish(params, saved);
  return provider;
}
