// A document as a list of blocks: a Markdown section (a heading and its text), an ABC block, the
// next section. Blocks are stretches of the text and nothing else, so the file stays as it is.
// Pure text in here, no DOM.
import { splitFrontMatter } from './books.js';

const isHeading = (k) => k.type === 'heading' && /^ {0,3}#/.test(k.raw);
const isAbc = (k) => k.type === 'code' && /^ {0,3}(`{3}|~{3})/.test(k.raw) && /^abc(\s|$)/i.test(k.lang || '');

// [{ kind: 'md' | 'abc', start, end, tokens, front }] with no gaps and no overlaps; `lexer` is marked's.
// A block starts at every # heading and at every ABC fence; text after a fence is a block too. Fences and
// headings inside a list or a quotation belong to it. `front`: nothing but the front matter.
export function splitBlocks(text, lexer) {
  const head = splitFrontMatter(text).length, tokens = [...lexer(text.slice(head))];
  const whole = tokens.reduce((n, k) => n + k.raw.length, head) === text.length;
  if (!whole) return [{ kind: 'md', start: 0, end: text.length, tokens, front: false }];
  const blocks = [];
  let now = head ? { kind: 'md', start: 0, tokens: [], front: true } : null, at = head;
  if (now) blocks.push(now);
  for (const k of tokens) {
    const abc = isAbc(k), space = k.type === 'space';
    if (!space && (abc || isHeading(k) || !now || now.kind === 'abc')) blocks.push(now = { kind: abc ? 'abc' : 'md', start: blocks.length ? at : 0, tokens: [], front: false });
    if (now) { now.tokens.push(k); if (!space) now.front = false; }
    at += k.raw.length;
  }
  if (!blocks.length) blocks.push({ kind: 'md', start: 0, tokens, front: false });
  blocks.forEach((b, i) => { b.end = blocks[i + 1]?.start ?? text.length; });
  return blocks;
}

// Where the music itself is in an ABC block: { from, to }, and `empty` when its text would have to bring its
// own line break. null when the fence is indented, so that the lines are not the music as they stand.
export function musicIn(text, { start, end }) {
  const raw = text.slice(start, end), open = raw.match(/^\n*(`{3,}|~{3,})[^\n]*(\n|$)/);
  if (!open) return null;
  const from = open[0].length, body = raw.slice(from).replace(/\n+$/, ''), last = body.lastIndexOf('\n') + 1;
  const shut = body.slice(last).match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
  const closed = shut && shut[1][0] === open[1][0] && shut[1].length >= open[1].length;
  const to = closed ? from + Math.max(0, last - 1) : from + body.length;
  return { from: start + from, to: start + to, empty: Boolean(closed && !last) };
}

/* ---------- Moving and removing ---------- */

const cut = (s) => { const body = s.trimEnd(); return [body, s.slice(body.length)]; };
// What goes between two pieces that were not neighbours: the space that is there, unless they would run together.
function gap(before, space, after) {
  if (!after || !before || /\n[ \t]*\n/.test(space)) return space;
  const apart = /^ {0,3}(#{1,6}(\s|$)|`{3}|~{3})/.test(after) || /(^|\n) {0,3}(`{3,}|~{3,})$/.test(before);
  return apart && space.includes('\n') ? space : '\n\n';
}
// The front matter stays at the top, whatever happens to the block that it is in.
const startOf = (text, b) => { const s = Math.max(b.start, splitFrontMatter(text).length); return s + text.slice(s, b.end).match(/^\s*/)[0].length; };
const fixed = (text, b) => !b || b.front || startOf(text, b) >= b.end;
export const canSwap = (text, blocks, i) => !fixed(text, blocks[i]) && !fixed(text, blocks[i + 1]);

// Block i changes places with the one after it: { text, first, second }, first being where i + 1 is now, second where i is.
export function swapBlocks(text, blocks, i) {
  const a = blocks[i], b = blocks[i + 1], from = startOf(text, a);
  const [upper, mid] = cut(text.slice(from, a.end)), [lower, tail] = cut(text.slice(b.start, b.end)), rest = text.slice(b.end);
  const [top, lead] = cut(text.slice(0, from));
  const before = top + (i ? gap(top, lead, lower) : lead);
  const between = before + lower + gap(lower, mid, upper);
  return { text: between + upper + gap(upper, tail, rest) + rest, first: before.length, second: between.length };
}
export function removeBlock(text, blocks, i) {
  const b = blocks[i], from = startOf(text, b), rest = text.slice(b.end);
  const [top, lead] = cut(text.slice(0, from)), [, tail] = cut(text.slice(from, b.end));
  return rest ? top + (i ? gap(top, lead, rest) : lead) + rest : i ? top + tail : top + lead;
}
