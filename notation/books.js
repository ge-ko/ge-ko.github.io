// A book: a folder of Markdown files and an index file whose links are its contents.
// Nothing here touches the page; app.js shows it.
import { MARKDOWN } from './providers.js';

const { lexer } = window.marked;

/* ---------- Links ---------- */

// Where a link in the chapter `from` leads: { kind: 'anchor' | 'chapter' | 'file', path, anchor },
// { kind: 'outside' } when it climbs out of the book's folder, or null for the web.
export function resolveLink(from, href) {
  href = href.trim();
  if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return null;
  const [, raw, , hash = ''] = href.match(/^([^?#]*)(\?[^#]*)?(?:#(.*))?$/s);
  const anchor = decode(hash);
  if (!raw) return { kind: 'anchor', path: from, anchor };
  const parts = raw.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of decode(raw).split('/')) {
    if (!part || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (!parts.length) return { kind: 'outside' };
    else parts.pop();
  }
  const path = parts.join('/');
  return { kind: MARKDOWN.test(path) && !/\.txt$/i.test(path) ? 'chapter' : 'file', path, anchor };
}
function decode(s) { try { return decodeURIComponent(s); } catch { return s; } }

/* ---------- Front matter ---------- */

// The `---` block at the very top: { meta, body, length }, length being what was cut off.
export function splitFrontMatter(text) {
  const m = text.match(/^---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/);
  // `---` can also be a ruled line; front matter has only fields, comments and indented or blank lines.
  if (!m || !(m[1] || '').split('\n').every((l) => /^(\s|#|$|- |[\w-]+\s*:)/.test(l))) return { meta: {}, body: text, length: 0 };
  const meta = {};
  for (const line of (m[1] || '').split('\n')) {
    const f = line.match(/^([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!f) continue;
    const quoted = f[2].match(/^(["'])(.*)\1$/);
    meta[f[1].toLowerCase()] = quoted ? quoted[2] : f[2].replace(/\s+#.*$/, '');
  }
  return { meta, body: text.slice(m[0].length), length: m[0].length };
}

/* ---------- Contents ---------- */

const plain = (tokens = []) => tokens.map((t) => t.type === 'image' || t.type === 'html' ? '' : t.type === 'br' ? ' ' : t.tokens ? plain(t.tokens) : unescape(t.text ?? '')).join('');
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[n]);

function* links(tokens = []) {
  for (const token of tokens) {
    if (token.type === 'link') yield token;
    else if (token.type !== 'list') yield* links(token.tokens);
    if (token.type === 'table') for (const row of [token.header, ...token.rows]) for (const cell of row) yield* links(cell.tokens);
  }
}

// The index's links to other Markdown files, as a tree of { title, path, anchor, children }.
// Nested lists nest; a list item without such a link but with some inside stays as a heading.
export function readContents(index, text) {
  const entry = (link) => {
    const to = resolveLink(index, link.href);
    return to?.kind === 'chapter' && to.path !== index ? { title: plain(link.tokens).trim() || to.path, path: to.path, anchor: to.anchor, children: [] } : null;
  };
  const walk = (tokens) => {
    const out = [];
    for (const token of tokens) {
      if (token.type === 'list') {
        for (const item of token.items) {
          const own = [...links(item.tokens)].map(entry).filter(Boolean);
          const inner = walk(item.tokens.filter((t) => t.type === 'list'));
          if (own.length) { own.at(-1).children = inner; out.push(...own); }
          else if (inner.length) out.push({ title: plain(item.tokens.filter((t) => t.type !== 'list')).trim(), children: inner });
        }
      } else if (token.type === 'blockquote') out.push(...walk(token.tokens));
      else out.push(...[...links([token])].map(entry).filter(Boolean));
    }
    return out;
  };
  return walk(lexer(text));
}

export function firstHeading(text) {
  const h = lexer(text).find((t) => t.type === 'heading');
  return h ? plain(h.tokens).trim() : '';
}

/* ---------- The book ---------- */

const normal = (text) => text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
let serial = 0;

export class Book {
  // `folder` is one of folders.js
  constructor(folder, index, name) {
    Object.assign(this, { folder, index, name, serial: ++serial });
    this.chapters = new Map(); // path -> { text, rev, link }, as last read or saved
    this.reading = new Map();
  }
  static async open(folder, index, name) {
    const book = new Book(folder, index, name);
    await book.chapter(index);
    book.update();
    return book;
  }
  // What it takes to open it again, or null.
  get desc() { return this.folder.desc && { ...this.folder.desc, index: this.index, bookName: this.name }; }
  get key() { const d = this.folder.desc; return d ? `book:${d.type}:${d.id || d.file?.id}:${this.index}` : `book:${this.serial}`; }

  // Reads the title and contents again from the index.
  update() {
    const { meta, body } = splitFrontMatter(normal(this.chapters.get(this.index).text));
    this.meta = meta;
    this.title = meta.title || firstHeading(body) || this.name;
    this.contents = readContents(this.index, body);
    this.order = [this.index];
    this.titles = new Map([[this.index, this.title]]);
    const walk = (list) => {
      for (const e of list) {
        if (e.path && !this.titles.has(e.path)) { this.titles.set(e.path, e.title); this.order.push(e.path); }
        walk(e.children);
      }
    };
    walk(this.contents);
  }
  titleOf(path) { return this.titles.get(path) || path; }
  neighbour(path, step) {
    const at = this.order.indexOf(path);
    return at < 0 ? undefined : this.order[at + step];
  }

  // Each chapter is read once, when it is first wanted. A failure is not remembered.
  async chapter(path) {
    if (this.chapters.has(path)) return this.chapters.get(path);
    if (!this.reading.has(path)) {
      this.reading.set(path, this.folder.read(path).then((c) => { this.chapters.set(path, c); return c; }).finally(() => this.reading.delete(path)));
    }
    return this.reading.get(path);
  }

  // Goes through every chapter in order. onProgress({ hits, failed, done, all }) is called as
  // they come in; returning false stops. `unsaved` is the open chapter's own text, if it has changed.
  // A hit is { path, line, at, length, text, start }: `at` counts into the whole text, `start` into the line.
  async search(words, unsaved, onProgress) {
    const wanted = new RegExp(words.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'giu');
    const all = this.order.length, found = new Map(), failed = [];
    const queue = [...this.order];
    let going = true;
    const tell = () => {
      const hits = this.order.flatMap((p) => found.get(p) || []);
      going = onProgress({ hits, failed, done: found.size + failed.length, all }) !== false && going;
    };
    const worker = async () => {
      for (let path; going && (path = queue.shift()); ) {
        try {
          const text = unsaved?.path === path ? unsaved.text : normal((await this.chapter(path)).text);
          found.set(path, this.hitsIn(path, text, wanted));
        } catch { failed.push(path); }
        if (going) tell();
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }
  hitsIn(path, text, wanted) {
    const hits = [];
    let at = splitFrontMatter(text).length;
    let line = text.slice(0, at).split('\n').length - 1;
    for (const row of text.slice(at).split('\n')) {
      for (const m of row.matchAll(wanted)) hits.push({ path, line, at: at + m.index, length: m[0].length, text: row, start: m.index });
      at += row.length + 1;
      line++;
    }
    return hits;
  }
}
