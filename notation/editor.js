// The text field: what the toolbar and the keyboard do to the text.
// Every change goes through insert(), so the browser's own undo keeps working.
import { t } from './i18n.js';

const INDENT = '  ';
const onMac = /Mac|iP(hone|ad|od)/.test(navigator.platform);

// Cmd on a Mac, Ctrl elsewhere. With a Cyrillic layout `key` is not a Latin
// letter, so the key's position counts then.
export function isShortcut(e, letter) {
  if (!(onMac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return false;
  return e.key.toLowerCase() === letter || (!/^[a-z]$/i.test(e.key) && e.code === `Key${letter.toUpperCase()}`);
}

export function counts(text, blocks) {
  return { lines: text.split('\n').length, words: (text.match(/\S*[\p{L}\p{N}]\S*/gu) || []).length, blocks };
}

// `markdown` says whether the text is Markdown now; in ABC the letters' shortcuts do nothing.
export function setUpEditor(area, { leave, markdown }) {
  // Replaces a stretch of the text and selects part of the result.
  function insert(from, to, text, selectFrom = from + text.length, selectTo = selectFrom) {
    const wanted = area.value.slice(0, from) + text + area.value.slice(to);
    area.focus({ preventScroll: true });
    area.setSelectionRange(from, to);
    if (wanted !== area.value) {
      try { document.execCommand(text ? 'insertText' : 'delete', false, text); } catch { /* below */ }
      if (area.value !== wanted) {
        area.value = wanted;
        area.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    area.setSelectionRange(selectFrom, selectTo);
  }
  const selection = () => [area.selectionStart, area.selectionEnd];

  // The whole lines that the selection touches.
  function lineRange() {
    const [from, to] = selection(), text = area.value;
    const last = to > from && text[to - 1] === '\n' ? to - 1 : to;
    const end = text.indexOf('\n', last);
    return [text.lastIndexOf('\n', from - 1) + 1, end < 0 ? text.length : end];
  }
  function changeLines(change) {
    const [from, to] = lineRange(), [start, stop] = selection();
    const old = area.value.slice(from, to), text = change(old.split('\n')).join('\n');
    if (start !== stop && old.includes('\n')) return insert(from, to, text, from, from + text.length);
    const moved = (at) => Math.max(from, at + text.length - old.length);
    insert(from, to, text, moved(start), moved(stop));
  }
  function togglePrefix(prefix, has) {
    changeLines((lines) => {
      const full = lines.filter((l) => l.trim());
      if (full.length && full.every((l) => has.test(l))) return lines.map((l) => l.replace(has, '$1'));
      return lines.map((l) => l.trim() || lines.length === 1 ? prefix + l : l);
    });
  }

  function wrap(mark) {
    let [from, to] = selection();
    const text = area.value;
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    if (from === to) {
      const word = t('ed.textHere');
      return insert(from, to, mark + word + mark, from + mark.length, from + mark.length + word.length);
    }
    const n = mark.length;
    const marked = (stars) => n === 2 ? stars >= 2 : stars % 2 === 1; // * is italic, ** bold, *** both
    const picked = text.slice(from, to);
    const around = [text.slice(0, from).match(/\**$/)[0].length, text.slice(to).match(/^\**/)[0].length];
    if (around.every(marked)) return insert(from - n, to + n, picked, from - n, to - n);
    const inside = [picked.match(/^\**/)[0].length, picked.match(/\**$/)[0].length];
    if (picked.length > 2 * n && inside.every(marked)) return insert(from, to, picked.slice(n, -n), from, to - 2 * n);
    insert(from, to, mark + picked + mark, from + n, to + n);
  }

  // Puts a block on lines of its own, with a blank line on either side.
  function block(make) {
    const [from, to] = lineRange(), text = area.value;
    const picked = selection()[0] === selection()[1] ? '' : text.slice(from, to);
    const at = picked || !text.slice(from, to).trim() ? from : to; // after the line with the caret
    const before = text.slice(0, at);
    const lead = !before.trim() ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const after = text.slice(to);
    const tail = !after ? '\n' : /^\n\s*(\n|$)/.test(after) ? '' : '\n';
    const { body, select, length } = make(picked);
    const start = at + lead.length + select;
    insert(at, to, lead + body + tail, start, start + length);
  }

  const commands = {
    bold: () => wrap('**'),
    italic: () => wrap('*'),
    heading: () => changeLines((lines) => {
      const level = (lines[0].match(/^(#{1,6})\s/)?.[1].length ?? 0) + 1;
      return lines.map((l) => (level > 3 ? '' : `${'#'.repeat(level)} `) + l.replace(/^#{1,6}\s+/, ''));
    }),
    list: () => togglePrefix('- ', /^(\s*)[-*+]\s+/),
    quote: () => togglePrefix('> ', /^(\s*)>\s?/),
    link() {
      const [from, to] = selection(), picked = area.value.slice(from, to);
      if (/^https?:\/\/\S+$/.test(picked)) {
        const word = t('ed.textHere');
        return insert(from, to, `[${word}](${picked})`, from + 1, from + 1 + word.length);
      }
      const word = picked || t('ed.textHere'), url = 'https://';
      const at = from + word.length + 3;
      insert(from, to, `[${word}](${url})`, picked ? at : from + 1, picked ? at + url.length : from + 1 + word.length);
    },
    code: () => block((picked) => {
      const mark = '`'.repeat(Math.max(3, ...(picked.match(/`+/g) || []).map((m) => m.length + 1)));
      return { body: `${mark}\n${picked}\n${mark}`, select: mark.length + 1, length: picked.length };
    }),
    abc: () => block((picked) => {
      const title = t('ed.tune'), head = '```abc\nX:1\nT:';
      const body = `${head}${title}\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\nC D E F | G2 G2 |]\n\`\`\``;
      return { body: picked ? `${picked}\n\n${body}` : body, select: (picked ? picked.length + 2 : 0) + head.length, length: title.length };
    }),
    indent() {
      const [from, to] = selection(), [start, end] = lineRange();
      const inList = /^\s*([-*+]|\d+[.)])\s/.test(area.value.slice(start, end));
      if (!area.value.slice(from, to).includes('\n') && !inList) return insert(from, to, INDENT);
      changeLines((lines) => lines.map((l) => l ? INDENT + l : l));
    },
    outdent: () => changeLines((lines) => lines.map((l) => l.replace(/^( {1,2}|\t)/, ''))),
  };

  area.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    let run = null;
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) run = e.shiftKey ? commands.outdent : commands.indent;
    else if (e.key === 'Escape') run = leave;
    else if (!markdown()) return;
    else if (isShortcut(e, 'b')) run = commands.bold;
    else if (isShortcut(e, 'i')) run = commands.italic;
    else if (isShortcut(e, 'k')) run = commands.link;
    if (!run) return;
    e.preventDefault();
    run();
  });
  return { ...commands, replace: insert };
}

// Puts new text in the field, touching only the part that differs, so that the
// caret and the scroll position stay where they are.
export function setText(area, text) {
  const old = area.value;
  if (old === text) return;
  let from = 0, end = 0;
  const most = Math.min(old.length, text.length);
  while (from < most && old[from] === text[from]) from++;
  while (end < most - from && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  area.setRangeText(text.slice(from, text.length - end), from, old.length - end, 'preserve');
}
