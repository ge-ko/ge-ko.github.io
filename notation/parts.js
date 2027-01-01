// Names of voices and parts, for show. A name comes from the score, where it stays as
// its author wrote it; here a common one is given in the language of the interface.
// The names are the `part.…` texts in i18n.js: the English text is what is recognised.
import { dictionaries, t } from './i18n.js';

const tidy = (name) => name.replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const known = new Map(Object.entries(dictionaries.en).filter(([id]) => id.startsWith('part.')).map(([id, name]) => [tidy(name), id]));

// The whole name must be a known one; a number may follow, as in “Violin 2”.
export function partId(name) {
  const whole = known.get(tidy(name));
  if (whole) return { id: whole, number: '' };
  const m = tidy(name).match(/^(.+?) (\d{1,2}|i{1,3}|iv)$/);
  return m && known.has(m[1]) ? { id: known.get(m[1]), number: ` ${m[2].toUpperCase()}` } : null;
}
export function partName(name) {
  const part = name && partId(name);
  if (!part) return name;
  const text = t(part.id);
  // In the same language the author's own spelling stands.
  return text === dictionaries.en[part.id] ? name : text + part.number;
}

// An option for abcjs: the names it draws beside the staves, changed after it has read the
// ABC and before it draws. So the text, and every position in it, stays what it was.
export function showPartNames(tune) {
  for (const line of tune.lines) for (const staff of line.staff || []) {
    if (Array.isArray(staff.title)) staff.title = staff.title.map((name) => typeof name === 'string' ? partName(name) : name);
  }
}
