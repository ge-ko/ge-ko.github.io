// Rich text and back: what a rich text area holds, as a small tree, and that tree as Markdown.
// Only what has one plain form in Markdown is allowed in; richReason() says what is not, and why.

/* ---------- May this block be edited as rich text? ---------- */

const KINDS = new Set(['space', 'paragraph', 'text', 'heading', 'strong', 'em', 'del', 'codespan', 'link', 'list', 'list_item', 'blockquote', 'hr', 'br', 'escape']);
const WHY = { table: 'table', image: 'image', html: 'html', tag: 'html', code: 'code', def: 'reference', checkbox: 'tasks' };
function* walk(tokens = []) {
  for (const k of tokens) { yield k; yield* walk(k.tokens); yield* walk(k.items); }
}
// 'table', 'image', 'html', 'code', 'note', 'reference', 'tasks', 'front', 'other', or null for yes.
// `labels`: the names of the document's link definitions, which this block may use without holding them.
export function richReason(text, tokens, labels = []) {
  if (/^---[ \t]*\n/.test(text) && /\n(---|\.\.\.)[ \t]*(\n|$)/.test(text.slice(3)) && tokens[0]?.type === 'hr') return 'front';
  for (const k of walk(tokens)) {
    if (k.task) return 'tasks';
    if (!KINDS.has(k.type)) return WHY[k.type] || 'other';
  }
  if (/\[\^[^\]\s]+\]/.test(text)) return 'note';
  const used = [...text.matchAll(/\[([^\[\]]+)\]/g)].map((m) => plainLabel(m[1])), known = new Set(labels.map(plainLabel));
  return used.some((l) => known.has(l)) ? 'reference' : null;
}
const plainLabel = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/* ---------- The page's elements as a tree ---------- */

// Blocks: { t: 'p' | 'h' | 'ul' | 'ol' | 'quote' | 'hr', runs, n, start, loose, items, blocks, raw }; raw is the
// source of a block that nobody touched. Runs: { x: text, b, i, s, c, a, title } or { br: true }.
const BLOCK = 'P,DIV,H1,H2,H3,H4,H5,H6,UL,OL,LI,BLOCKQUOTE,HR,PRE,TABLE';
const isBlock = (n) => n.nodeType === 1 && n.matches(BLOCK);
const holdsBlocks = (n) => n.nodeType === 1 && Boolean(n.querySelector(BLOCK));

// `known`: element -> { html, raw }, as it was when the text was opened. `href` gives an address as it was written.
export function readTree(root, { known = new Map(), href = (s) => s, nbsp = () => false } = {}) {
  const raw = (e) => { const k = known.get(e); return k && k.html === e.outerHTML ? k.raw : undefined; };
  const gap = (e) => { const k = known.get(e); return k?.prev && k.prev === e.previousElementSibling ? k.gap : undefined; };
  function inline(node, marks, out) {
    if (node.nodeType === 3) { const x = node.nodeValue.replace(/[\u200b\ufeff]/g, ''); if (x) out.push({ ...marks, x }); return; }
    if (node.nodeType !== 1) return;
    const { tagName } = node, next = { ...marks };
    if (tagName === 'BR') { out.push({ br: true }); return; }
    if (tagName === 'B' || tagName === 'STRONG') next.b = true;
    if (tagName === 'I' || tagName === 'EM') next.i = true;
    if (tagName === 'S' || tagName === 'STRIKE' || tagName === 'DEL') next.s = true;
    if (tagName === 'CODE') next.c = true;
    if (tagName === 'A' && node.getAttribute('href')) { next.a = href(node.getAttribute('href')); next.title = node.getAttribute('title') || ''; }
    for (const n of node.childNodes) inline(n, next, out);
  }
  const runsOf = (nodes) => { const out = []; for (const n of nodes) inline(n, {}, out); return tidy(out, nbsp); };
  function blocks(parent) {
    const out = [];
    let loose = [];
    const flush = () => { const runs = runsOf(loose); loose = []; if (runs.length) out.push({ t: 'p', runs, bare: true }); };
    for (const n of parent.childNodes) {
      if (!isBlock(n)) { if (holdsBlocks(n)) { flush(); out.push(...blocks(n)); } else loose.push(n); continue; }
      flush();
      const { tagName } = n, had = out.length;
      if (tagName === 'HR') out.push({ t: 'hr', raw: raw(n) });
      else if (tagName === 'UL' || tagName === 'OL') out.push(list(n));
      else if (tagName === 'BLOCKQUOTE') { const inner = blocks(n); if (inner.length) out.push({ t: 'quote', blocks: inner, raw: raw(n) }); }
      else if (tagName === 'LI' || holdsBlocks(n)) out.push(...blocks(n));
      else {
        const runs = runsOf([n]);
        if (runs.length) out.push(/^H[1-6]$/.test(tagName) ? { t: 'h', n: Number(tagName[1]), runs, raw: raw(n) } : { t: 'p', runs, raw: raw(n) });
      }
      if (out.length === had + 1 && known.has(n)) out[had].gap = gap(n);
    }
    flush();
    return out;
  }
  function list(el) {
    const items = [];
    let loose = false;
    for (const n of el.childNodes) {
      if (n.nodeType === 1 && (n.tagName === 'UL' || n.tagName === 'OL')) { // what browsers make of an indented item
        const inner = list(n);
        if (items.length) { const last = items.at(-1); last.blocks.push(inner); last.raw = undefined; } else items.push(...inner.items);
      } else if (n.nodeType === 1) {
        const inner = blocks(n.tagName === 'LI' ? n : { childNodes: [n] });
        if (inner.length) items.push({ blocks: inner, raw: raw(n) });
        if (inner.filter((b) => b.t === 'p').length > 1) loose = true;
      } else if (n.nodeValue.trim()) items.push({ blocks: [{ t: 'p', runs: runsOf([n]), bare: true }] });
    }
    if (items.length && [...el.children].every((li) => li.firstElementChild?.tagName === 'P')) loose = true;
    return { t: el.tagName === 'OL' ? 'ol' : 'ul', start: el.start ?? 1, loose, items, raw: raw(el) };
  }
  return blocks(root).filter((b) => !b.items || b.items.length);
}

const sameMarks = (a, b) => !a.br && !b.br && ['b', 'i', 's', 'c'].every((k) => Boolean(a[k]) === Boolean(b[k])) && a.a === b.a && (a.title || '') === (b.title || '');
// Joins neighbours, drops space at the ends, and turns the hard spaces that browsers put in while typing into plain ones.
function tidy(runs, nbsp) {
  const all = runs.map((r) => r.br ? '\n' : r.x).join('');
  let at = 0;
  const out = [];
  for (const r of runs) {
    if (r.br) { at++; if (out.length) out.push({ ...r }); continue; }
    const x = [...r.x.matchAll(/[^]/g)].map(({ 0: c, index }) => c === '\u00a0' && !nbsp(all[at + index - 1], all[at + index + 1]) ? ' ' : c).join('');
    at += r.x.length;
    const last = out.at(-1);
    if (last && sameMarks(last, r)) last.x += x; else out.push({ ...r, x });
  }
  const blank = (r) => r && (r.br || (!r.c && !/[^ \t\n]/.test(r.x)));
  while (blank(out[0])) out.shift();
  while (blank(out.at(-1))) out.pop();
  if (out.length && !out[0].c) out[0].x = out[0].x.replace(/^[ \t\n]+/, '');
  if (out.length && !out.at(-1).c) out.at(-1).x = out.at(-1).x.replace(/[ \t\n]+$/, '');
  return out;
}

/* ---------- Comparing two trees ---------- */

const PUNCT = /[\p{P}\p{S}]/u;
const ownAddress = (r, x) => r.a && (r.a === x || r.a.replace(/^(https?:\/\/|mailto:)/, '') === x);
// What a reader sees: spaces carry no formatting and count once. `lax` lets punctuation at the edge of bold go plain.
function plain(blocks, lax) {
  const line = (runs) => {
    const out = [];
    for (const r of runs) {
      if (r.br) { out.push('\n'); continue; }
      const link = r.a && !ownAddress(r, r.x) ? `${r.a} ${r.title || ''}` : '';
      for (const c of r.x) {
        const space = !r.c && /[ \t\n]/.test(c), bare = space || (lax && PUNCT.test(c));
        if (space && (out.at(-1) === ' ' || out.at(-1) === '\n')) continue;
        out.push(space ? ' ' : `${c}${!bare && r.b ? 'b' : ''}${!bare && r.i ? 'i' : ''}${!bare && r.s ? 's' : ''}${r.c ? 'c' : ''}${link}`);
      }
    }
    return out.map((c, i) => c === ' ' && out[i + 1] === '\n' ? '' : c).filter(Boolean);
  };
  return blocks.map((b) => b.runs ? [b.t, b.n || 0, line(b.runs)] : b.items ? [b.t, b.t === 'ol' ? b.start : 0, b.items.map((i) => plain(i.blocks, lax))] : b.blocks ? [b.t, plain(b.blocks, lax)] : [b.t]);
}
export const sameTree = (a, b, lax = false) => JSON.stringify(plain(a, lax)) === JSON.stringify(plain(b, lax));

/* ---------- The tree as Markdown ---------- */

// How this text is written, so that an edit keeps to it.
export function styleOf(text, tokens) {
  const all = [...walk(tokens)], first = (type) => all.find((k) => k.type === type)?.raw || '';
  return {
    b: first('strong')[0] === '_' ? '_' : '*', i: first('em')[0] === '_' ? '_' : '*', bullet: first('list').match(/^\s*([-*+])/)?.[1] || '-',
    after: all.find((k) => k.type === 'list' && k.ordered)?.raw.match(/^\s*\d+([.)])/)?.[1] || '.',
    br: /^ /.test(first('br')) ? '  \n' : '\\\n', angle: first('link')[0] === '<',
  };
}

// `trim`: bold cannot start or end at punctuation that touches a letter outside it (“**Why?**and”), which Chinese
// does all the time; then the punctuation stays outside. `apart`: blank lines between all parts of a list.
export function writeTree(blocks, style, { trim = false, apart = false, labels = new Set() } = {}) {
  const join = (list, tight) => {
    let out = '', bullet = null, was = null;
    list.forEach((b) => {
      bullet = b.items && was?.t === b.t ? !bullet : false; // two lists in a row need different marks
      const text = b.raw !== undefined && !bullet ? b.raw : write(b, bullet);
      if (was) out += tight && b.items && was.runs ? '\n' : b.gap || '\n\n';
      out += text;
      was = b;
    });
    return out;
  };
  const indent = (text, by) => text.replace(/\n(?=[^\n])/g, `\n${by}`);
  function write(b, other) {
    if (b.t === 'hr') return '---';
    if (b.t === 'h') return `${'#'.repeat(b.n)} ${inline(b.runs.map((r) => r.br ? { x: ' ' } : { ...r, x: r.x.replace(/\s*\n\s*/g, ' ') })).replace(/(^|\s)(#+)$/, '$1\\$2')}`;
    if (b.t === 'quote') return join(b.blocks).split('\n').map((l) => l ? `> ${l}` : '>').join('\n');
    if (b.t === 'p') return inline(b.runs);
    const loose = b.loose || apart;
    return b.items.map((item, i) => {
      const mark = b.t === 'ol' ? `${(b.start || (b.start === 0 ? 0 : 1)) + i}${other ? (style.after === '.' ? ')' : '.') : style.after}` : other ? (style.bullet === '*' ? '-' : '*') : style.bullet;
      if (item.raw !== undefined && !other) {
        const old = item.raw.match(/^(\d+)([.)])/);
        if (b.t === 'ul' ? /^[-*+]/.test(item.raw) && item.raw[0] === style.bullet : old && old[0].length === mark.length) return b.t === 'ul' ? item.raw : mark + item.raw.slice(mark.length);
      }
      return `${mark} ${indent(join(item.blocks, !loose), ' '.repeat(mark.length + 1))}`;
    }).join(loose ? '\n\n' : '\n');
  }

  function inline(runs) {
    // One atom for each character, and for each piece of code or line break.
    const atoms = [], tildes = runs.reduce((n, r) => n + (r.br || r.c ? 0 : r.x.split('~').length - 1), 0);
    for (const r of runs) {
      const { b, i, s, a, title } = r;
      if (r.br) atoms.push({ out: style.br, space: true });
      else if (r.c) atoms.push({ b, i, s, a, title, out: code(r.x), code: true });
      else for (const c of r.x.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ')) atoms.push({ b, i, s, a, title, c, space: /\s/.test(c) });
    }
    atoms.forEach((x, n) => { if (x.out === style.br && atoms[n - 1]?.out?.endsWith('\n')) x.out = '\\\n'; });
    const size = atoms.length, spans = [];
    for (let from = 0, to; from < size; from = to) {
      const { a, title = '' } = atoms[from];
      for (to = from + 1; a && to < size && atoms[to].a === a && (atoms[to].title || '') === title;) to++;
      if (a) spans.push({ kind: 'a', from, to, a, title });
    }
    const letter = (x) => x && !x.space && !x.code && !(x.c && PUNCT.test(x.c));
    const hard = (x) => x.code || (x.c && PUNCT.test(x.c));
    for (const kind of ['b', 'i', 's']) {
      for (let from = 0, to; from < size; from = to) {
        for (to = from + 1; atoms[from][kind] && to < size && (atoms[to][kind] || (atoms[to].out?.endsWith('\n') && atoms[to + 1]?.[kind]));) to++;
        if (!atoms[from][kind]) continue;
        let parts = [[from, to]];
        for (const o of spans) parts = parts.flatMap(([f, e]) => o.to <= f || o.from >= e || (o.from >= f && o.to <= e) || (f >= o.from && e <= o.to) ? [[f, e]] : [[f, o.from], [o.from, o.to], [o.to, e]].map(([x, y]) => [Math.max(f, x), Math.min(e, y)]).filter(([x, y]) => x < y));
        for (let [f, e] of parts) {
          const edge = () => { while (f < e && atoms[f].space) f++; while (e > f && atoms[e - 1].space) e--; };
          edge();
          if (trim) {
            while (f < e && hard(atoms[f]) && letter(atoms[f - 1])) { f++; edge(); }
            while (e > f && hard(atoms[e - 1]) && letter(atoms[e])) { e--; edge(); }
          }
          if (f < e) spans.push({ kind, from: f, to: e });
        }
      }
    }
    spans.forEach((s, n) => { s.n = n; });
    const own = (s) => atoms.slice(s.from, s.to).map((x) => x.c ?? '').join('');
    const auto = spans.filter((s) => s.kind === 'a' && !s.title && s.a === own(s) && /^(https?:\/\/|mailto:)[^\s<>]+$/.test(s.a));
    for (const s of auto) { s.auto = true; for (let n = s.from; n < s.to; n++) atoms[n].as = true; }
    const open = (s) => s.auto ? (bareUrl(s, atoms, style) ? '' : '<') : s.kind === 'a' ? '[' : s.kind === 's' ? '~~' : s.kind === 'b' ? style.b.repeat(2) : style.i;
    const shut = (s) => s.auto ? (open(s) ? '>' : '') : s.kind === 'a' ? `](${address(s.a)}${s.title ? ` "${s.title.replace(/["\\]/g, '\\$&')}"` : ''})` : open(s);
    let out = '';
    for (let n = 0; n <= size; n++) {
      for (const s of spans.filter((x) => x.to === n).sort((x, y) => y.from - x.from || y.n - x.n)) out += shut(s);
      if (n === size) break;
      for (const s of spans.filter((x) => x.from === n).sort((x, y) => y.to - x.to || x.n - y.n)) out += open(s);
      const x = atoms[n];
      out += x.out ?? (x.as ? x.c : escape(x, n));
    }
    return out.split('\n').map(lineStart).join('\n');

    function escape({ c, a }, n) {
      const before = atoms[n - 1]?.c, after = atoms[n + 1]?.c, rest = () => atoms.slice(n, n + 40).map((x) => x.c ?? '').join('');
      const word = (x) => x && /[\p{L}\p{N}]/u.test(x);
      if (c === '\\') return !after || /[!-/:-@[-`{-~\n]/.test(after) ? '\\\\' : c;
      if (c === '`') return '\\`';
      if (c === '*') return before && after && /\s/.test(before) && /\s/.test(after) ? c : '\\*';
      if (c === '_') return word(before) && word(after) ? c : '\\_';
      if (c === '~') return tildes > 1 ? '\\~' : c;
      if (c === '<') return after && /[a-z/!?]/i.test(after) ? '\\<' : c;
      if (c === '&') return /^&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i.test(rest()) ? '\\&' : c;
      if (c === '[') return a || /^\[[ xX]\]/.test(rest()) || labels.has(plainLabel(rest().match(/^\[([^\]]*)\]/)?.[1] || '')) ? '\\[' : c;
      if (c === ']') return a || after === '(' || after === '[' || after === ':' ? '\\]' : c;
      if (c === '!') return atoms[n + 1]?.a && !a ? '\\!' : c;
      return c;
    }
  }
  return join(blocks);
}
const bareUrl = (s, atoms, { angle }) => {
  const before = atoms[s.from - 1], after = atoms[s.to];
  return !angle && /^https?:/.test(s.a) && (!before || before.space || before.c === '(') && (!after || after.space || /[).,;:!?]/.test(after.c ?? ''));
};
function code(x) {
  const text = x.replace(/\s*\n\s*/g, ' '), longest = Math.max(0, ...(text.match(/`+/g) || []).map((m) => m.length));
  const mark = '`'.repeat(longest === 1 ? 2 : longest ? longest + 1 : 1), pad = /^`|`$|^ .*[^ ].* $/.test(text) ? ' ' : '';
  return mark + pad + text + pad + mark;
}
const address = (a) => /[\s()<>]/.test(a) || !a ? `<${a.replace(/[<>]/g, '\\$&').replace(/\n/g, '')}>` : a;
// What would start a heading, a list, a quotation or a table at the start of a line.
function lineStart(l) {
  if (/^[-:| ]*-[-:| ]*$/.test(l) || /^=+ *$/.test(l)) return `\\${l}`;
  return l.replace(/^(#{1,6})(?=\s|$)/, '\\$1').replace(/^([-+])(?=\s|$)/, '\\$1').replace(/^>/, '\\>').replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
}

/* ---------- One block, opened as rich text ---------- */

// Fills `root` with the text. `lexer` and `render` are Markdown's: text -> tokens, and text -> a clean fragment.
// { reason } when it must stay source; else { write }, which gives the Markdown for what `root` holds now,
// byte for byte the same wherever nobody edited.
export function openRich(root, text, { lexer, render, labels = [] }) {
  const tokens = lexer(text), reason = richReason(text, tokens, labels);
  if (reason) return { reason };
  const fragment = render(text), real = tokens.filter((k) => k.type !== 'space');
  const links = [...walk(tokens)].filter((k) => k.type === 'link'), hrefs = new Map(links.map((k) => [encoded(k.href), k.href]));
  if (fragment.children.length !== real.length || fragment.querySelectorAll('a[href]').length !== links.length) return { reason: 'other' };
  const style = styleOf(text, tokens), names = new Set(labels.map(plainLabel)), context = new Set();
  const all = fragment.textContent;
  for (const m of all.matchAll(/\u00a0/g)) context.add(`${all[m.index - 1]} ${all[m.index + 1]}`);
  const read = (from, known) => readTree(from, { known, href: (s) => hrefs.get(s) ?? s, nbsp: (a, b) => context.has(`${a} ${b}`) });
  // The first way of writing that reads back as the same thing.
  function best(tree) {
    const other = (c) => c === '*' ? '_' : '*';
    const styles = [style, { ...style, i: other(style.i) }, { ...style, b: '*', i: '*' }, { ...style, b: '*', i: '_' }];
    for (const trim of [false, true]) for (const apart of [false, true]) for (const s of styles) {
      const md = writeTree(tree, s, { trim, apart, labels: names });
      if (sameTree(read(render(md)), tree, trim)) return md;
    }
    return null;
  }
  if (best(read(fragment)) === null) return { reason: 'other' };

  const known = new Map(), lead = text.match(/^\s*/)[0], tail = text.slice(lead.length).match(/\s*$/)[0];
  let prev = null, at = 0;
  // Line breaks between the blocks would count as text when a browser makes a list.
  for (const e of [fragment, ...fragment.querySelectorAll('ul, ol, li, blockquote')]) {
    for (const n of [...e.childNodes]) if (n.nodeType === 3 && !n.nodeValue.trim() && [n.previousSibling, n.nextSibling].every((o) => !o || isBlock(o))) n.remove();
  }
  root.replaceChildren(fragment);
  [...root.children].forEach((el, i) => {
    const body = real[i].raw.trim(), from = text.indexOf(body, at);
    known.set(el, { html: el.outerHTML, raw: body, prev, gap: prev ? text.slice(at, from) : '' });
    at = from + body.length;
    prev = el;
    if (real[i].type === 'list' && real[i].items.length === el.children.length) real[i].items.forEach((item, n) => known.set(el.children[n], { html: el.children[n].outerHTML, raw: item.raw.trim() }));
  });
  if (!root.firstChild) root.innerHTML = '<p><br></p>';
  let last = text;
  return {
    write() {
      const tree = read(root, known);
      if (!tree.length) return last = text.trim() ? '' : text;
      const md = best(tree);
      // Text always comes first: should no way keep all of the formatting, the words are still written.
      return last = lead + (md ?? writeTree(tree, style, { trim: true, apart: true, labels: names })) + tail;
    },
    // Where the top-level piece with the caret ends in what write() gave last.
    caretEnd(node) {
      let el = node;
      while (el && el.parentNode !== root) el = el.parentNode;
      const k = el && known.get(el), found = k ? last.indexOf(k.raw) : -1;
      return found >= 0 ? found + k.raw.length : last.trimEnd().length;
    },
  };
}
const encoded = (href) => { try { return encodeURI(href).replace(/%25/g, '%'); } catch { return href; } };
