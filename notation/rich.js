// The rich text area: its palette, its keys, and what may be pasted into it. Every change goes through
// execCommand, so that the browser's own undo works. richtext.js turns the area into Markdown.
import { isShortcut } from './editor.js';
import { t } from './i18n.js';

const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,div';
const clean = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// ui: { area, palette, linkForm, linkUrl, linkDrop }. `changed` runs after every edit, `leave` on Escape.
export function setUpRichArea({ area, palette, linkForm, linkUrl, linkDrop }, { changed, leave, bar }) {
  let range = null; // where the caret was last, for the time that a button or the address has the focus
  const inside = (n) => n && area.contains(n);
  const here = () => { const s = getSelection(); return s.rangeCount && inside(s.anchorNode) && inside(s.focusNode) ? s.getRangeAt(0) : null; };
  const around = (selector, r = here() || range) => { const n = r?.startContainer, el = (n?.nodeType === 1 ? n.childNodes[r.startOffset] || n : n), e = (el?.nodeType === 1 ? el : el?.parentElement)?.closest?.(selector) || n?.parentElement?.closest(selector); return e && e !== area && inside(e) ? e : null; };
  const select = (r) => { const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
  const contents = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r; };
  function wake() {
    if (here() && document.activeElement === area) return;
    const at = range && inside(range.startContainer) ? range.cloneRange() : null;
    area.focus({ preventScroll: true });
    if (at) select(at);
  }
  // Headings are bold already, which execCommand takes for <b>: for its eyes they are not.
  function run(name, value) {
    area.classList.add('even');
    try { document.execCommand('styleWithCSS', false, false); document.execCommand(name, false, value); } finally { area.classList.remove('even'); }
  }
  // A step can take several commands; undo then takes them back together. area.innerHTML before and after each.
  let steps = [], done = 0; // how many of them stand
  function step(work) {
    const before = area.innerHTML;
    work();
    if (area.innerHTML !== before) { steps = [...steps.slice(0, done), [before, area.innerHTML]]; done = steps.length; }
  }
  function back(redo) {
    const one = steps[redo ? done : done - 1], name = redo ? 'redo' : 'undo';
    const ours = one?.[redo ? 0 : 1] === area.innerHTML, goal = one?.[redo ? 1 : 0];
    document.execCommand(name);
    if (!ours) return;
    done += redo ? 1 : -1;
    for (let n = 0; n < 20 && area.innerHTML !== goal; n++) document.execCommand(name);
  }
  const has = (name) => { area.classList.add('even'); try { return document.queryCommandState(name); } finally { area.classList.remove('even'); } };
  const heading = (n) => () => run('formatBlock', around(`h${n}`) ? 'p' : `h${n}`);

  /* ---------- Lists, quotations and rules ---------- */

  // Browsers join paragraphs when they make or undo these, so the result is worked out here and put in as a whole.
  // Blocks of text, in order; changing what they stand in does not change which there are.
  const leaves = (root) => [...root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')].filter((e) => !(e.tagName === 'LI' && /^(P|H[1-6])$/.test(e.firstElementChild?.tagName) && e.firstElementChild === e.firstChild));
  const leafAt = (all, node, offset) => { const r = document.createRange(); r.setStart(node, offset); return all.findLastIndex((e) => e.contains(node) || r.comparePoint(e, 0) < 0); };
  const spotIn = (all, node, offset) => {
    const n = Math.max(0, leafAt(all, node, offset)), r = contents(all[n]);
    if (all[n].contains(node)) r.setEnd(node, offset);
    return [n, r.toString().length];
  };
  function toSpot(all, [n, chars]) {
    const walk = document.createTreeWalker(all[n], NodeFilter.SHOW_TEXT);
    let node, last = [all[n], 0];
    while ((node = walk.nextNode())) { if (chars <= node.length) return [node, chars]; chars -= node.length; last = [node, node.length]; }
    return last;
  }
  const deep = (n, end) => { while (n.nodeType === 1 && n.firstChild) n = end ? n.lastChild : n.firstChild; return n; };
  // `change` gets the top-level blocks from the first that the selection touches to the last, as a copy in one
  // element, and the blocks of text that are selected; what it leaves there takes their place. `grow` may widen the reach.
  function rebuild(change, { grow, caret } = {}) {
    for (const n of [...area.childNodes]) if (n.nodeType === 3 || !/^(P|H[1-6]|UL|OL|BLOCKQUOTE|HR|DIV)$/.test(n.tagName)) { select(contents(area)); run('formatBlock', 'p'); getSelection().collapseToEnd(); break; }
    const r = here(), all = leaves(area);
    if (!r || !all.length) return;
    const start = spotIn(all, r.startContainer, r.startOffset), end = spotIn(all, r.endContainer, r.endOffset);
    if (end[0] > start[0] && !end[1]) { end[0]--; end[1] = all[end[0]].textContent.length; } // up to, but not in, the next one
    const top = (e) => { while (e.parentNode !== area) e = e.parentNode; return e; };
    let first = top(all[start[0]]), last = top(all[end[0]]);
    if (grow?.(first.previousElementSibling, first)) first = first.previousElementSibling;
    if (grow?.(last.nextElementSibling, last)) last = last.nextElementSibling;
    const tops = [...area.children], from = tops.indexOf(first), to = tops.indexOf(last), box = document.createElement('div');
    box.append(...tops.slice(from, to + 1).map((e) => e.cloneNode(true)));
    const skip = all.indexOf(leaves(box).length ? all.find((e) => first.contains(e)) : all[0]);
    change(box, leaves(box).slice(start[0] - skip, end[0] - skip + 1));
    const before = area.innerHTML, want = tops.slice(0, from).map((e) => e.outerHTML).join('') + box.innerHTML + tops.slice(to + 1).map((e) => e.outerHTML).join('');
    const a = deep(first), z = deep(last, true), whole = document.createRange();
    if (a.nodeType === 3) whole.setStart(a, 0); else whole.setStartBefore(a);
    if (z.nodeType === 3) whole.setEnd(z, z.length); else whole.setEndAfter(z);
    select(whole);
    if (first.tagName !== 'P' || last.tagName !== 'P') { // down to one plain paragraph, which can be replaced cleanly
      run('insertText', 'x');
      for (let n = 0; n < 9; n++) {
        const held = around('ul,ol,blockquote');
        if (!held) break;
        run(held.tagName === 'BLOCKQUOTE' ? 'outdent' : held.tagName === 'UL' ? 'insertUnorderedList' : 'insertOrderedList');
      }
      run('formatBlock', 'p');
      const p = around('p');
      if (p) select(contents(p));
    }
    run('insertHTML', box.innerHTML);
    if (area.innerHTML !== want) { // never half done
      for (let n = 0; n < 20 && area.innerHTML !== before; n++) document.execCommand('undo');
      return;
    }
    const now = leaves(area), at = caret ? caret(now, start) : null, s = getSelection();
    s.setBaseAndExtent(...toSpot(now, at || start), ...toSpot(now, at || end));
  }
  const retag = (e, tag) => { const n = document.createElement(tag); n.append(...e.childNodes); e.replaceWith(n); return n; };
  function list(tag) {
    const own = around('ul,ol'), name = tag.toUpperCase();
    if (own?.tagName === name && own.parentElement.closest('li')) return run('outdent'); // one level up
    rebuild((box, picked) => {
      if (own && own.tagName !== name) { for (const l of new Set(picked.map((e) => e.closest('ul,ol')).filter(Boolean))) retag(l, tag); return; }
      if (own) {
        for (const e of picked) {
          const li = e.closest('li'), l = li?.parentElement;
          if (!l || l.parentElement.closest('li')) continue;
          const rest = l.cloneNode(false), after = [...l.children].slice([...l.children].indexOf(li) + 1);
          rest.removeAttribute('start');
          const out = [], text = [];
          for (const n of [...li.childNodes]) if (n.nodeType === 1 && /^(P|H[1-6]|UL|OL|BLOCKQUOTE)$/.test(n.tagName)) out.push(n); else text.push(n);
          if (text.length) { const p = document.createElement('p'); p.append(...text); out.unshift(p); }
          l.after(...out);
          li.remove();
          if (after.length) { rest.append(...after); out.at(-1).after(rest); }
          if (!l.children.length) l.remove();
        }
        return;
      }
      for (const e of picked) {
        if (e.closest('li')) continue;
        const near = e.previousElementSibling, l = near?.tagName === name ? near : document.createElement(tag), li = document.createElement('li');
        if (near !== l) e.before(l);
        li.append(...e.childNodes);
        l.append(li);
        e.remove();
        if (l.nextElementSibling?.tagName === name) { l.append(...l.nextElementSibling.children); l.nextElementSibling.remove(); }
      }
    }, { grow: (e, edge) => !own && e?.tagName === name && edge.tagName !== name && edge.tagName !== 'BLOCKQUOTE' });
  }
  function quote() {
    const on = !around('blockquote');
    rebuild((box, picked) => {
      if (on) { const q = document.createElement('blockquote'); q.append(...box.childNodes); box.append(q); return; }
      for (const q of new Set(picked.map((e) => e.closest('blockquote')).filter(Boolean))) q.replaceWith(...q.childNodes);
    });
  }
  function rule() {
    getSelection().collapseToEnd();
    rebuild((box) => { const p = document.createElement('p'); p.append(document.createElement('br')); box.append(document.createElement('hr'), p); },
      { caret: (now) => [now.findIndex((e) => e.previousElementSibling?.tagName === 'HR' && !e.textContent), 0] });
  }

  function word() {
    const s = getSelection();
    if (!s.isCollapsed) return true;
    const r = s.getRangeAt(0), node = r.startContainer;
    if (node.nodeType !== 3) return false;
    const before = node.data.slice(0, r.startOffset).match(/[\p{L}\p{N}_]*$/u)[0].length, after = node.data.slice(r.startOffset).match(/^[\p{L}\p{N}_]*/u)[0].length;
    if (!before && !after) return false;
    const w = document.createRange();
    w.setStart(node, r.startOffset - before);
    w.setEnd(node, r.startOffset + after);
    select(w);
    return true;
  }
  const commands = {
    bold: () => run('bold'),
    italic: () => run('italic'),
    strike: () => run('strikeThrough'),
    code() {
      const old = around('code');
      if (old) { select(contents(old)); return run('removeFormat'); }
      const picked = word();
      const r = getSelection().getRangeAt(0), block = around(BLOCKS, r);
      if (picked && block && !block.contains(r.endContainer)) r.setEndAfter(block.lastChild); // code stays within one paragraph
      const text = picked ? r.toString().replace(/\s+/g, ' ') : t('ed.textHere');
      run('insertHTML', `<code>${clean(text)}</code>`);
      const made = around('code');
      if (made && !picked) select(contents(made));
    },
    link() {
      const a = around('a[href]');
      if (a) select(contents(a)); else word();
      range = here()?.cloneRange() || range;
      linkForm.hidden = false;
      linkDrop.hidden = !a;
      linkUrl.value = a?.getAttribute('href') || '';
      linkUrl.focus();
      linkUrl.select();
    },
    h1: heading(1), h2: heading(2), h3: heading(3),
    ul: () => list('ul'),
    ol: () => list('ol'),
    quote, hr: rule,
    clear() {
      const s = getSelection();
      if (s.isCollapsed) { const block = around(BLOCKS); if (block) select(contents(block)); }
      run('removeFormat');
      run('unlink');
    },
  };
  const states = {
    bold: () => has('bold'), italic: () => has('italic'), strike: () => has('strikeThrough'), code: () => around('code'), link: () => around('a[href]'),
    h1: () => around('h1'), h2: () => around('h2'), h3: () => around('h3'), ul: () => around('ul,ol')?.tagName === 'UL', ol: () => around('ul,ol')?.tagName === 'OL', quote: () => around('blockquote'),
  };
  function showState() {
    for (const b of palette.querySelectorAll('button')) { const state = states[b.dataset.rich]; if (state) b.setAttribute('aria-pressed', String(Boolean(state()))); }
  }
  function act(name) {
    wake();
    step(commands[name]);
    if (name !== 'link') linkForm.hidden = true;
    showState();
  }

  /* ---------- Links ---------- */

  function closeLink() { linkForm.hidden = true; wake(); }
  linkForm.onsubmit = (e) => {
    e.preventDefault();
    let url = linkUrl.value.trim();
    if (/^(javascript|data|vbscript):/i.test(url)) url = '';
    if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}([/?#:]|$)/i.test(url) && !/\.(md|markdown|txt)([#?]|$)/i.test(url)) url = `https://${url}`;
    closeLink();
    step(() => setLink(url));
    showState();
  };
  function setLink(url) {
    if (!url) return linkDrop.hidden ? null : run('unlink');
    if (getSelection().isCollapsed) run('insertHTML', `<a href="${clean(url)}">${clean(url)}</a>`); else run('createLink', url);
  }
  linkDrop.onclick = () => { closeLink(); run('unlink'); showState(); };
  linkForm.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLink(); } });

  /* ---------- Palette and keys ---------- */

  palette.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // keeps the caret, and the keyboard of a phone
  palette.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) act(b.dataset.rich); });
  area.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const key = ['b', 'i', 'k'].find((k) => isShortcut(e, k));
    if (key) { e.preventDefault(); return act({ b: 'bold', i: 'italic', k: 'link' }[key]); }
    const redo = e.shiftKey && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ';
    if (redo || isShortcut(e, 'z') || isShortcut(e, 'y')) { e.preventDefault(); return back(redo || isShortcut(e, 'y')); }
    if (e.key === 'Escape') { e.preventDefault(); return leave(); }
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && around('li')) { e.preventDefault(); run(e.shiftKey ? 'outdent' : 'indent'); }
  });

  /* ---------- What comes in from outside is plain text ---------- */

  function insertPlain(text) {
    const parts = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split(/\n[ \t]*\n\s*/);
    parts.forEach((part, i) => {
      if (i) run('insertParagraph');
      part.split('\n').forEach((line, n) => { if (n) run('insertLineBreak'); if (line) run('insertText', line); });
    });
  }
  area.addEventListener('paste', (e) => { e.preventDefault(); step(() => insertPlain(e.clipboardData.getData('text/plain'))); });
  area.addEventListener('dragstart', (e) => e.preventDefault());
  area.addEventListener('drop', (e) => {
    e.preventDefault();
    const text = e.dataTransfer.getData('text/plain'), at = document.caretPositionFromPoint?.(e.clientX, e.clientY), r = at ? document.createRange() : document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (at) r.setStart(at.offsetNode, at.offset);
    if (!text || !r || !inside(r.startContainer)) return;
    area.focus({ preventScroll: true });
    select(r);
    insertPlain(text);
  });
  // Underline, colours and the like from a browser's own menu have no form in Markdown.
  area.addEventListener('beforeinput', (e) => { if (/^format(?!Bold|Italic|StrikeThrough|Remove)/.test(e.inputType)) e.preventDefault(); });

  /* ---------- The caret ---------- */

  // Keeps the caret between the palette and the keyboard of a phone, which covers the page without resizing it.
  function showCaret() {
    const r = area.hidden || document.activeElement !== area ? null : here();
    if (!r) return;
    let box = r.getBoundingClientRect();
    if (!box.height) { const n = r.startContainer; box = (n.nodeType === 1 ? n.childNodes[r.startOffset] || n : n.parentElement).getBoundingClientRect?.() || box; }
    if (!box.height && !box.top) return;
    const view = window.visualViewport, top = view?.offsetTop ?? 0, bottom = top + (view?.height ?? innerHeight);
    const edge = getComputedStyle(bar).position === 'sticky' ? Math.max(top, bar.getBoundingClientRect().bottom) : top;
    const last = Math.min(box.bottom, box.top + 60);
    if (last > bottom - 12) scrollBy(0, last - bottom + 28); else if (box.top < edge + 4) scrollBy(0, box.top - edge - 12);
  }
  window.visualViewport?.addEventListener('resize', showCaret);
  document.addEventListener('selectionchange', () => {
    if (area.hidden) return;
    const r = here();
    if (!r) return;
    range = r.cloneRange();
    showState();
  });
  area.addEventListener('input', () => { changed(); showState(); showCaret(); });
  return {
    opened() {
      steps = [];
      done = 0;
      try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* the browser's own */ }
      linkForm.hidden = true;
      const first = area.querySelector(BLOCKS) || area;
      range = contents(first);
      range.collapse(true);
      area.focus({ preventScroll: true });
      select(range);
      showState();
    },
    caret: () => (here() || range)?.startContainer,
  };
}
