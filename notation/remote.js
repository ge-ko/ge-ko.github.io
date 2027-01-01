// Opening a document from a pasted link. The page reads it directly, so the
// site has to allow that (CORS); GitHub's raw files and its gist API do.
import { t } from './i18n.js';

const LIMIT = 5e6;
const WAIT = 20000;

export function parseLink(input) {
  let text = input.trim();
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(text)) text = `https://${text}`;
  let url;
  try { url = new URL(text); } catch { throw new Error(t('url.bad')); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error(t('url.bad'));
  // A page on https may not read http, and nearly every site answers on both.
  if (url.protocol === 'http:' && url.origin !== location.origin) url.protocol = 'https:';
  return url;
}

// An ordinary GitHub page address -> where the file itself is.
export function rawAddress(url) {
  const parts = url.pathname.split('/').filter(Boolean);
  if (/^(www\.)?github\.com$/.test(url.hostname)) {
    const [owner, repo, kind, ...rest] = parts;
    if (['blob', 'raw', 'blame'].includes(kind) && rest.length > 1) return { url: `https://raw.githubusercontent.com/${[owner, repo, ...rest].join('/')}` };
    if (repo && !kind) return { url: `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md` };
  }
  if (url.hostname === 'gist.github.com') {
    const at = parts.findIndex((p) => /^[0-9a-f]{20,}$/i.test(p));
    if (at >= 0) {
      const id = parts[at], owner = at ? parts[0] : null, rest = parts.slice(at + 1);
      if (owner && rest[0] === 'raw') return { url: `https://gist.githubusercontent.com/${parts.join('/')}` };
      const version = /^[0-9a-f]{40}$/i.test(rest[0] || '') ? rest[0] : '';
      return { gist: [id, version].filter(Boolean).join('/'), anchor: url.hash.slice(1),
        url: owner && `https://gist.githubusercontent.com/${[owner, id, 'raw', version].filter(Boolean).join('/')}` };
    }
  }
  return { url: url.href };
}

async function get(address) {
  const { host } = new URL(address);
  if (navigator.onLine === false && host !== location.host) throw new Error(t('url.offline', { host }));
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT);
  const options = { credentials: 'omit', signal: stop.signal };
  try {
    const r = await fetch(address, options).catch(async (e) => {
      if (stop.signal.aborted) throw e;
      // The browser does not say why a read failed. If the same address answers a
      // request whose reply we may not see, the site is there but refuses readers.
      const there = await fetch(address, { ...options, mode: 'no-cors' }).then(() => true, () => false);
      throw new Error(t(there ? 'url.cors' : 'url.unreachable', { host }));
    });
    if (r.status === 404 || r.status === 410) throw new Error(t('url.notFound', { host }));
    if (!r.ok) throw new Error(t('url.status', { host, status: r.status }));
    if (Number(r.headers.get('content-length')) > LIMIT) throw new Error(t('open.tooBig', { name: nameOf(address) }));
    return { host, text: await r.text() };
  } catch (e) {
    throw stop.signal.aborted ? new Error(t('url.slow', { host })) : e;
  } finally {
    clearTimeout(timer);
  }
}

function nameOf(address) {
  const url = new URL(address);
  let last = url.pathname.split('/').filter(Boolean).pop() || url.hostname;
  try { last = decodeURIComponent(last); } catch { /* use as written */ }
  last = last.replace(/[\\/]/g, '-');
  return /\.(md|markdown|mdown|txt)$/i.test(last) ? last : `${last}.md`;
}

// Which file of a gist the link means: the one it points at, else the first Markdown one.
async function fromGist({ gist, anchor, url }) {
  let files;
  try {
    files = Object.values(JSON.parse((await get(`https://api.github.com/gists/${gist}`)).text).files);
  } catch (e) {
    if (!url) throw e; // the gist API allows few requests per hour; the raw address has no limit
    return { ...await get(url), name: `gist-${gist.slice(0, 7)}.md` };
  }
  if (!files.length) throw new Error(t('url.emptyGist'));
  const slug = (name) => `file-${name.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, '-').replace(/^-|-$/g, '')}`;
  const file = files.find((f) => anchor && slug(f.filename) === anchor.toLowerCase())
    || files.find((f) => /\.(md|markdown)$/i.test(f.filename)) || files[0];
  if (!file.truncated && typeof file.content === 'string') return { host: 'gist.github.com', text: file.content, name: file.filename };
  return { ...await get(file.raw_url), name: file.filename };
}

// -> { name, text, url }; url is the link as the person knows it
export async function openLink(input) {
  const link = parseLink(input);
  const raw = rawAddress(link);
  const { host, text, name = nameOf(raw.url) } = raw.gist ? await fromGist(raw) : await get(raw.url);
  if (text.length > LIMIT) throw new Error(t('open.tooBig', { name }));
  if (text.includes('\0')) throw new Error(t('open.notText', { name }));
  if (/^\ufeff?\s*(<!doctype html|<html[\s>])/i.test(text)) throw new Error(t('url.webPage', { host }));
  return { name, text, url: link.href };
}
